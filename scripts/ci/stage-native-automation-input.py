"""Stage one stock archive after authenticating its selected Actions carrier."""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path, PurePosixPath
from zipfile import ZipFile


def service(endpoint):
    result = subprocess.run(['gh', 'api', endpoint], capture_output=True, check=True, timeout=20)
    return json.loads(result.stdout)


def sha(file):
    digest = hashlib.sha256()
    with file.open('rb') as content:
        for chunk in iter(lambda: content.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def stage():
    asset, directory, supplemental = sys.argv[1:]
    assert re.fullmatch(r"macos-build-info-(arm64|x64)\.json", supplemental)
    destination = Path(directory).resolve()
    env = os.environ
    carrier_id, run_id, job_id = (int(env[key]) for key in ('CARRIER_ID', 'BUILD_RUN', 'BUILD_JOB'))
    endpoint = f"repos/{env['GITHUB_REPOSITORY']}/actions"
    job = service(f'{endpoint}/jobs/{job_id}')
    assert job['run_id'] == run_id and job['run_attempt'] == 1 and job['conclusion'] == 'success'
    assert job['head_sha'] == env['BUILD_HEAD']
    observed = service(f'{endpoint}/artifacts/{carrier_id}')
    owner = observed['workflow_run']
    checksum = env['CARRIER_SHA256']
    assert re.fullmatch('[a-f0-9]{64}', checksum) and observed['digest'] == f'sha256:{checksum}'
    assert observed['id'] == carrier_id and observed['expired'] is False
    assert owner['id'] == run_id and owner['head_sha'] == env['BUILD_HEAD']
    assert owner['repository_id'] == owner['head_repository_id'] == int(env['GITHUB_REPOSITORY_ID'])
    size = observed['size_in_bytes']
    assert 0 < size <= 450 * 1024 ** 2
    destination.mkdir(mode=0o700)
    with tempfile.TemporaryDirectory(prefix='hub-native-automation-') as tmp:
        carrier = Path(tmp) / 'carrier.zip'
        with carrier.open('xb') as output:
            subprocess.run(['gh', 'api', f'{endpoint}/artifacts/{carrier_id}/zip'],
                           stdout=output, stderr=subprocess.DEVNULL, check=True, timeout=180)
        assert carrier.stat().st_size == size and sha(carrier) == checksum
        with ZipFile(carrier) as archive:
            for name in (asset, asset + '.sha256', supplemental):
                found = [entry for entry in archive.infolist() if PurePosixPath(entry.filename).name == name]
                if name == supplemental:
                    found = [entry for entry in found if PurePosixPath(entry.filename).parts[-2:] == ('release', name)]
                assert len(found) == 1, name
                member, = found
                source = PurePosixPath(member.filename)
                assert not (source.is_absolute() or '..' in source.parts or '\\' in member.filename or member.is_dir())
                limit = 256 if name.endswith('.sha256') else 64 * 1024 if name == supplemental else 512 * 1024 ** 2
                assert 0 < member.file_size <= limit
                with archive.open(member) as data, (destination / name).open('xb') as output:
                    shutil.copyfileobj(data, output, 65536)
        info = json.loads((destination / supplemental).read_bytes())
        assert info['platform'] == 'darwin' and info['arch'] == env['HUB_MAC_ARCH']
        assert info['commit'] == env['SOURCE_COMMIT'] and info['asset'] == asset and info['version'] == '0.6.0'
        assert info['sha256'] == env['ARCHIVE_SHA256']
        digest = sha(destination / asset)
        assert digest == env['ARCHIVE_SHA256']
        assert (destination / (asset + '.sha256')).read_bytes() == f'{digest}  {asset}\n'.encode('ascii')
    print(digest)


if __name__ == '__main__':
    stage()
