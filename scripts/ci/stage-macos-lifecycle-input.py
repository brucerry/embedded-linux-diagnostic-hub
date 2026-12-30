"""Select only the carrier uploaded after the frozen native hard-cut observation."""

import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from zipfile import ZipFile


SOURCE = '4b59749e3c3e3dc504ebdf0271349509853bd640'
RUN = 52779632407
WORKFLOW = 'f591ca8e8e9fdda95cf8000edacd5ac001019063'
REPOSITORY_ID = 1405501450
ARTIFACTS = {
    'arm64': (18252853991, 134897659, '23d85f00e637591bdb5d665d5edfe2dff0ebc4942a2874979a47a2943980b79a',
              163364917145, 'c857c0b95e95d2d1d6b56246ee2e92f57ec19aa4efa95f9dddaecbe0be0983db'),
    'x64': (18251569659, 140691151, 'c2ceee2117ca4ccbd54c82f38576d79477486419969caabb061ad8cb96655b35',
            163364916595, '8067449cef35bc1e1ea60c2ff9cb4f1a8ab018d2c2c1ee24dd414a58937dd990'),
}


def gh(route):
    result = subprocess.run(['gh', 'api', route], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            timeout=20, check=True)
    assert len(result.stdout) <= 256 * 1024
    return json.loads(result.stdout)


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    repo = os.environ['GITHUB_REPOSITORY']
    assert repo == 'brucerry/embedded-linux-diagnostic-hub'
    assert os.environ['GITHUB_RUN_ATTEMPT'] == '1'
    assert os.environ['GITHUB_REF'] == 'refs/heads/ci/v060-macos-offline-process-retake-4b59749'
    arch = os.environ['HUB_MAC_ARCH']
    artifact_id, size, carrier_sha, job_id, zip_sha = ARTIFACTS[arch]
    api = f'repos/{repo}/actions'
    job = gh(f'{api}/jobs/{job_id}')
    steps = {entry['name']: entry['conclusion'] for entry in job['steps']}
    assert job['head_sha'] == WORKFLOW and job['run_id'] == RUN and job['run_attempt'] == 1
    for name in ('Bind the exact candidate tree and stock installer script',
                 'Exercise stock atomic Repair, interrupted recovery and launch refusal',
                 'Retain the exact package and helper tested in this observation'):
        assert steps[name] == 'success'
    endpoint = f'{api}/artifacts/{artifact_id}'
    artifact = gh(endpoint)
    assert artifact['id'] == artifact_id and artifact['name'] == f'macos-atomic-repair-inputs-{arch}'
    assert not artifact['expired'] and artifact['size_in_bytes'] == size and artifact['digest'] == f'sha256:{carrier_sha}'
    owner = artifact['workflow_run']
    assert owner['id'] == RUN and owner['head_sha'] == WORKFLOW
    assert owner['repository_id'] == owner['head_repository_id'] == REPOSITORY_ID
    zip_name = f'Diagnostic-Hub-macos-{arch}.zip'
    expected = {zip_name, zip_name + '.sha256', f'macos-build-info-{arch}.json',
                'download-run-macos.sh', 'download-run-macos.sh.sha256'}
    selected = Path.cwd() / 'release'
    selected.mkdir(mode=0o700)
    with tempfile.TemporaryDirectory(prefix='hub-macos-preserved-carrier.', dir=os.environ['RUNNER_TEMP']) as directory:
        carrier = Path(directory) / 'carrier.zip'
        with carrier.open('xb') as output:
            subprocess.run(['gh', 'api', endpoint + '/zip'], stdout=output,
                           stderr=subprocess.DEVNULL, timeout=180, check=True)
        assert carrier.stat().st_size == size and sha(carrier) == carrier_sha
        with ZipFile(carrier) as archive:
            rows = archive.infolist()
            assert sorted(row.filename for row in rows) == sorted(expected)
            for row in rows:
                limit = 256 * 1024 ** 2 if row.filename == zip_name else 64 * 1024
                assert not row.is_dir() and 0 < row.file_size <= limit
                with archive.open(row) as source, (selected / row.filename).open('xb') as target:
                    shutil.copyfileobj(source, target, 65536)
                assert (selected / row.filename).stat().st_size == row.file_size
    assert sha(selected / zip_name) == zip_sha
    info = json.loads((selected / f'macos-build-info-{arch}.json').read_bytes())
    assert info['commit'] == SOURCE
    proof = Path(os.environ['RUNNER_TEMP']) / 'selected-mac-archive.json'
    with proof.open('x', encoding='utf-8') as output:
        json.dump({'runId': RUN, 'runAttempt': 1, 'producerJobId': job_id, 'sourceCommit': SOURCE,
                   'workflowCommit': WORKFLOW, 'artifactId': artifact_id, 'artifactSHA256': carrier_sha,
                   'archive': zip_name, 'archiveSHA256': zip_sha, 'releaseAcceptance': False}, output)


if __name__ == '__main__':
    main()
