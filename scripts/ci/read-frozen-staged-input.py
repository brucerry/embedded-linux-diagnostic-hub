"""Rehash an existing Actions carrier and its selected package bytes."""

from hashlib import file_digest
import json
import os
import shutil
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
from zipfile import ZipFile


def read_service(route):
    result = subprocess.run(
        ['gh', 'api', route],
        check=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30,
    )
    assert 0 < len(result.stdout) <= 1024 ** 2
    return json.loads(result.stdout)


def check_github(selection, lane, artifact_route):
    api = 'repos/' + selection['repository'] + '/actions'
    run = read_service(f"{api}/runs/{lane['runId']}")
    assert run['id'] == lane['runId'] and run['run_attempt'] == 1
    assert run['event'] == lane['event'] and run['status'] == 'completed'
    assert run['head_sha'] == lane['workflowCommit'] and run['path'] == lane['workflow']
    assert run['repository']['id'] == run['head_repository']['id'] == selection['repositoryId']
    job = read_service(f"{api}/jobs/{lane['jobId']}")
    assert job['id'] == lane['jobId'] and job['run_id'] == run['id']
    assert job['run_attempt'] == 1 and job['head_sha'] == run['head_sha']
    assert job['status'] == 'completed' and job['conclusion'] == lane['jobConclusion']
    steps = {step['name']: step['conclusion'] for step in job['steps']}
    assert all(steps[name] == 'success' for name in lane['requiredSteps'])
    artifact = read_service(artifact_route)
    carrier = lane['carrier']
    assert artifact['id'] == carrier['id'] and artifact['name'] == carrier['name']
    assert artifact['digest'] == 'sha256:' + carrier['sha256']
    assert artifact['size_in_bytes'] == carrier['bytes'] and not artifact['expired']
    workflow = artifact['workflow_run']
    assert workflow['id'] == run['id'] and workflow['head_sha'] == run['head_sha']
    assert workflow['repository_id'] == workflow['head_repository_id'] == selection['repositoryId']


def checksummed_packages(archive, lane):
    package_pins = lane['packages']
    metadata_names = set(lane['metadata'])
    expected = set(package_pins) | {name + '.sha256' for name in package_pins} | metadata_names
    inventory = archive.infolist()
    assert sorted(member.filename for member in inventory) == sorted(expected)
    assets = {}
    metadata = {}
    for member in inventory:
        name = member.filename
        mode = stat.S_IFMT(member.external_attr >> 16)
        assert not member.is_dir() and mode in (0, stat.S_IFREG)
        allowed = 512 * 1024 ** 2 if name in package_pins else 65536
        assert 0 < member.file_size <= allowed
        with archive.open(member) as stream:
            assets[name] = {'bytes': member.file_size, 'sha256': file_digest(stream, 'sha256').hexdigest()}
        if name in metadata_names:
            metadata[name] = json.loads(archive.read(member))
    for name, digest in package_pins.items():
        assert assets[name]['sha256'] == digest
        assert archive.read(name + '.sha256') == f'{digest}  {name}\n'.encode()
    return assets, metadata


def check_build_identity(selection, lane_name, lane, packages, metadata):
    version, commit = selection['version'], selection['commit']
    if lane_name == 'win32-x64':
        build = metadata['build-info.json']
        setup = 'Diagnostic-Hub-Windows-x64-Setup.exe'
        info = metadata[setup + '.info.json']
        assert build['commit'] == info['commit'] == commit
        assert build['version'] == info['version'] == version
        assert info['asset'] == setup
        assert packages[setup] == {key: info[key] for key in ('bytes', 'sha256')}
        assert info['payloadManifestSHA256'] == '885540caa8f0f0f576a21c4658813d7c51ee0e332964946c98d11c0befd6422b'
    elif lane_name == 'linux-x64':
        build = metadata['linux-build-info.json']
        assert (build['commit'], build['version'], build['platform'], build['arch']) == (commit, version, 'linux', 'x64')
        assert all(build['assets'][file] == digest for file, digest in lane['packages'].items())
    elif lane_name.startswith('darwin-'):
        _, arch = lane_name.split('-')
        build = metadata[f'macos-build-info-{arch}.json']
        assert (build['commit'], build['version'], build['arch']) == (commit, version, arch)
        name = f'Diagnostic-Hub-macos-{arch}.zip'
        assert build['asset'] == name and build['sha256'] == packages[name]['sha256']
    elif lane_name == 'gateway':
        build = metadata['gateway-build-selection.json']
        name = 'Diagnostic-Hub-Gateway-0.6.0.tar.gz'
        assert build['sourceCommit'] == commit and build['sourceTree'] == selection['tree']
        assert str(build['runId']) == str(lane['runId']) and str(build['runAttempt']) == '1'
        assert build['archive'] == {'name': name, **packages[name]}


def main():
    lane_name, output_name, *staging = sys.argv[1:]
    assert len(staging) <= 1
    output = Path(output_name)
    selection = json.loads(Path(__file__).with_name('v060-4b59749-staged-inputs.json').read_text())
    lane = selection['lanes'][lane_name]
    carrier = lane['carrier']
    assert os.environ['GITHUB_REPOSITORY'] == selection['repository']
    artifact_route = f"repos/{selection['repository']}/actions/artifacts/{carrier['id']}"
    check_github(selection, lane, artifact_route)
    with tempfile.TemporaryDirectory(prefix='staged-input-', dir=os.environ['RUNNER_TEMP']) as directory:
        path = Path(directory) / 'carrier.zip'
        with path.open('xb') as target:
            subprocess.run(['gh', 'api', artifact_route + '/zip'], stdout=target,
                           stderr=subprocess.DEVNULL, timeout=240, check=True)
        assert path.stat().st_size == carrier['bytes']
        with path.open('rb') as raw:
            assert file_digest(raw, 'sha256').hexdigest() == carrier['sha256']
        with ZipFile(path) as archive:
            assets, metadata = checksummed_packages(archive, lane)
            check_build_identity(selection, lane_name, lane, assets, metadata)
            if staging:
                destination = Path(staging[0]).resolve()
                destination.mkdir(mode=0o700)
                for name, identity in assets.items():
                    target = destination / name
                    with archive.open(name) as source, target.open('xb') as staged:
                        shutil.copyfileobj(source, staged, 65536)
                    with target.open('rb') as staged:
                        assert target.stat().st_size == identity['bytes']
                        assert file_digest(staged, 'sha256').hexdigest() == identity['sha256']
    record = {
        'kind': 'staged-archive-custody',
        'sourceCommit': selection['commit'],
        'sourceTree': selection['tree'],
        'version': selection['version'],
        'lane': lane_name,
        'producingRunId': lane['runId'],
        'producingAttempt': 1,
        'producingJobId': lane['jobId'],
        'producingJobConclusion': lane['jobConclusion'],
        'producingWorkflowCommit': lane['workflowCommit'],
        'verifiedProducingSteps': lane['requiredSteps'],
        'carrier': carrier,
        'files': assets,
        'readbackRunId': int(os.environ['GITHUB_RUN_ID']),
        'readbackAttempt': int(os.environ['GITHUB_RUN_ATTEMPT']),
        'readbackWorkflowCommit': os.environ['GITHUB_SHA'],
    }
    with output.open('x', encoding='utf-8') as receipt:
        receipt.write(json.dumps(record, indent=2) + '\n')
    print(f"Rehashed {len(assets)} files from carrier {carrier['id']} for {lane_name}.")


if __name__ == '__main__':
    main()
