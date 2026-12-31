"""Verify a nominated GitHub Actions Mac stage and extract selected bounded inputs."""

import hashlib
import json
import os
import re
import stat
import subprocess
import tempfile
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

BUILD_RUN = 52950368086
BUILD_SHA = 'b497040e2cf4097ff86d4e11357ede166603c034'
BUILD_TREE = 'db758396271c8ade11c1afaf45bebdeae20141e0'
NATIVE_JOBS = {'arm64': 163938257955, 'x64': 163938257614}
CARRIERS = {
    'arm64': (18322404870, 134461059, 'de37c86951b9f7169bedd00be021d53441dc534a779880bde902d10673f8ae8c'),
    'x64': (18325060087, 140264358, 'e79f2f1636e67cc422069152ee531ae05af9886b76a51b983807692fc937f3f0'),
}
PREFIX = 'validation/macos-installer/'


def api(route):
    response = subprocess.run(['gh', 'api', route], check=True, capture_output=True, timeout=20)
    return json.loads(response.stdout)


def sha(file):
    with file.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def copy_member(archive, member, target, maximum):
    assert not member.is_dir() and not stat.S_ISLNK(member.external_attr >> 16)
    assert member.file_size <= maximum
    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with archive.open(member) as source, target.open('xb') as output:
        remaining = member.file_size
        while remaining:
            block = source.read(min(remaining, 65536))
            assert block, 'Truncated archive member'
            output.write(block)
            remaining -= len(block)
        assert not source.read(1), 'Archive member expanded past its declared bounds'


def collect(artifact, asset, release, evidence, size, release_members):
    with tempfile.TemporaryDirectory(prefix='hub-mac-custody-') as temporary:
        carrier = Path(temporary) / 'observed.zip'
        with carrier.open('xb') as output:
            subprocess.run(['gh', 'api', f"{base}/artifacts/{artifact['id']}/zip"],
                           stdout=output, stderr=subprocess.DEVNULL, check=True, timeout=120)
        assert carrier.stat().st_size == size and 'sha256:' + sha(carrier) == artifact['digest']
        with ZipFile(carrier) as archive:
            members = archive.infolist()
            assert 1 < len(members) <= 256
            seen = set()
            for member in members:
                name = member.filename
                assert name not in seen
                seen.add(name)
                if member.is_dir():
                    continue
                assert re.fullmatch(r'[a-zA-Z0-9_.\-/]+', name)
                relative = PurePosixPath(name)
                assert relative.as_posix() == name and not relative.is_absolute() and '..' not in relative.parts
                if name.startswith(PREFIX):
                    copy_member(archive, member, evidence / name.removeprefix(PREFIX), 1024 ** 2)
                else:
                    assert relative.parent.as_posix() == 'release' and relative.name in release_members, name
                    cap = 200 * 1024 ** 2 if relative.name == asset else 64 * 1024
                    copy_member(archive, member, release / relative.name, cap)
    assert set(file.name for file in release.iterdir()) == release_members


arch = os.environ['HUB_MAC_ARCH']
assert arch in NATIVE_JOBS
native_job = NATIVE_JOBS[arch]
repository_id = int(os.environ['GITHUB_REPOSITORY_ID'])
base = 'repos/brucerry/embedded-linux-diagnostic-hub/actions'
assert os.environ['GITHUB_REPOSITORY'] == 'brucerry/embedded-linux-diagnostic-hub'
run = api(f'{base}/runs/{BUILD_RUN}')
assert run['run_attempt'] == 1 and run['head_sha'] == BUILD_SHA and run['conclusion'] == 'success'
assert run['path'] == '.github/workflows/v060-macos-receipt-qualification.yml'
job = api(f'{base}/jobs/{native_job}')
assert job['run_id'] == BUILD_RUN and job['head_sha'] == BUILD_SHA and job['conclusion'] == 'success'
assert job['run_attempt'] == 1
name = f'v060-macos-same-run-observations-{arch}'
artifacts = api(f'{base}/runs/{BUILD_RUN}/artifacts?name={name}')['artifacts']
matches = [row for row in artifacts if row['name'] == name]
assert len(matches) == 1
artifact = matches[0]
owner = artifact['workflow_run']
assert owner['repository_id'] == owner['head_repository_id'] == repository_id
assert owner['head_sha'] == BUILD_SHA and owner['id'] == BUILD_RUN and not artifact['expired']
assert re.fullmatch(r'sha256:[a-f0-9]{64}', artifact['digest'])
size = artifact['size_in_bytes']
assert (artifact['id'], size, artifact['digest'][7:]) == CARRIERS[arch]
asset = f'Diagnostic-Hub-macos-{arch}.zip'
release_members = {asset, asset + '.sha256', f'macos-build-info-{arch}.json',
                   'download-run-macos.sh', 'download-run-macos.sh.sha256'}
release, evidence = Path('shipping-input'), Path('macos-raw-readback')
for folder in (release, evidence):
    folder.mkdir(mode=0o700)
collect(artifact, asset, release, evidence, size, release_members)
archive_sha = sha(release / asset)
assert (release / (asset + '.sha256')).read_bytes() == f'{archive_sha}  {asset}\n'.encode()
binding = {'sourceCommit': BUILD_SHA, 'sourceTree': BUILD_TREE, 'lane': 'darwin-' + arch,
           'version': '0.6.0', 'runId': str(BUILD_RUN), 'runAttempt': '1',
           'originalJobId': native_job, 'carrierId': artifact['id'], 'carrierSHA256': artifact['digest'],
           'archiveSHA256': archive_sha}
(evidence / 'original-stage.json').write_text(json.dumps(binding) + '\n')
print(archive_sha)
