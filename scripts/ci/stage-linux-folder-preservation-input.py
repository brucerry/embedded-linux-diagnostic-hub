"""Bind native Linux diagnostics to the frozen GitHub Actions upload."""

import hashlib
import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path


REPOSITORY_ID = 1405501450
REPOSITORY = 'brucerry/embedded-linux-diagnostic-hub'
RUN_ID = 52780691931
JOB_ID = 163368531740
SOURCE = '4b59749e3c3e3dc504ebdf0271349509853bd640'
TREE = 'c05f124007c5668bbc13ff59b92d1cb022c6c96e'
WORKFLOW_SHA = '0838cead6b5b7d475f02dc41e3e8f7abb0ae09ed'
ARTIFACT = 'Diagnostic-Hub-linux-x64'
TAR = ARTIFACT + '.tar.gz'
APPIMAGE = ARTIFACT + '.AppImage'
ALLOWED = {TAR, TAR + '.sha256', APPIMAGE, APPIMAGE + '.sha256', 'linux-build-info.json'}
MANAGED_UPLOAD = {'id': 18217222948, 'bytes': 247518282,
                  'sha256': 'ba3c00a85dd8dae8f946c930eab8d49b87bed02084f3f4ee7c28498f094fe288'}
MANAGED_PACKAGES = {
    APPIMAGE: '6edc9b0c160d5b5fd45ca32dc15dbc557b2183ef7b32b2b539db07cc78cc85e4',
    TAR: '7aeb847692881542f74a767d1e6657bd10682f44568d6e93917a33ba459dfb52',
}
FOLDER_UPLOAD = {'id': 18254176004, 'bytes': 247518892,
                 'sha256': 'ca31caef6dfc4d822e19f54584d7b66742d0b484032c59278f1ef2f85caf5b07'}
MANAGED_BINDING = 'managed-appimage-ci-input.json'
MAX_ZIP_BYTES = 1024 ** 3
MAX_PACKAGE_BYTES = 2 * 1024 ** 3


class Refusal(ValueError):
    pass


def require(condition, reason):
    if not condition:
        raise Refusal(reason)


def stable(info):
    return tuple(getattr(info, key) for key in ('st_dev', 'st_ino', 'st_mode', 'st_nlink',
                                                'st_size', 'st_mtime_ns', 'st_ctime_ns'))


def open_input(path, cap):
    require(path.resolve(strict=True) == path, 'aliased-diagnostic-input')
    source = os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb')
    try:
        info = os.fstat(source.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and 0 < info.st_size <= cap,
                'invalid-diagnostic-input-file')
        require(stable(path.lstat()) == stable(info), 'diagnostic-input-changed')
        return source, info
    except BaseException:
        source.close()
        raise


def service_metadata(route):
    response = subprocess.run(['gh', 'api', '--hostname', 'github.com', route], check=True,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=20)
    require(0 < len(response.stdout) <= 1024 * 1024, 'actions-metadata-size-limit')
    return json.loads(response.stdout)


def download_upload(route, path, selection):
    command = ['/usr/bin/timeout', '180s', 'gh', 'api', '--hostname', 'github.com', route]
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as process:
        try:
            with path.open('xb') as target:
                actual = copy_digest(process.stdout, target, selection['bytes'])
            require(process.wait(timeout=4) == 0 and actual == selection['sha256'],
                    'actions-upload-download-mismatch')
        finally:
            if process.poll() is None:
                process.kill()


def service_selection(run, job, artifact):
    require(run['id'] == RUN_ID and run['run_attempt'] == 1 and run['event'] == 'push'
            and run['path'] == '.github/workflows/v060-linux-managed-same-run.yml'
            and run['head_branch'] == 'ci/v060-linux-same-run-4b59749-desktop-retake'
            and run['head_sha'] == WORKFLOW_SHA and run['repository']['id'] == REPOSITORY_ID
            and run['head_repository']['id'] == REPOSITORY_ID, 'wrong-actions-workflow-run')
    require(job['id'] == JOB_ID and job['run_id'] == RUN_ID and job['run_attempt'] == 1
            and job['name'] == 'Stage the frozen Linux package pair' and job['conclusion'] == 'success'
            and job['head_sha'] == WORKFLOW_SHA, 'frozen-build-job-unqualified')
    steps = {step['name']: step['conclusion'] for step in job['steps']}
    for name in ['Verify the frozen package source', 'Check the approved Linux fast policy',
                 'Build and verify the exact candidate packages', 'Record source and checksums',
                 'Upload the frozen candidate pair']:
        require(steps.get(name) == 'success', 'required-frozen-build-step-unqualified')
    owner = artifact['workflow_run']
    require(artifact['name'] == ARTIFACT and artifact['expired'] is False
            and type(artifact['id']) is int and artifact['id'] > 0
            and owner['id'] == RUN_ID and owner['repository_id'] == REPOSITORY_ID
            and owner['head_repository_id'] == REPOSITORY_ID and owner['head_sha'] == WORKFLOW_SHA
            and type(artifact['size_in_bytes']) is int and 0 < artifact['size_in_bytes'] <= MAX_ZIP_BYTES
            and re.fullmatch(r'sha256:[0-9a-f]{64}', artifact['digest']) is not None,
            'wrong-actions-upload')
    return {'id': artifact['id'], 'bytes': artifact['size_in_bytes'], 'sha256': artifact['digest'][7:]}


def copy_digest(source, target, length):
    digest = hashlib.sha256()
    remaining = length
    while remaining:
        block = source.read(min(1024 * 1024, remaining))
        require(block, 'truncated-diagnostic-asset')
        digest.update(block)
        if target is not None:
            target.write(block)
        remaining -= len(block)
    require(not source.read(1), 'diagnostic-asset-exceeded-bound')
    return digest.hexdigest()


def small_member(archive, name, maximum):
    entry = archive.getinfo(name)
    require(0 < entry.file_size <= maximum, 'invalid-artifact-member-size')
    with archive.open(entry) as source:
        data = source.read(maximum + 1)
        require(len(data) == entry.file_size, 'invalid-artifact-member-size')
        return data


def write_fresh(path, data):
    with path.open('xb') as target:
        target.write(data)


def stage(selection, archive_path, destination, managed_pair=False, *, same_run_producer=None):
    pinned_managed_pair = managed_pair and same_run_producer is None
    require(not pinned_managed_pair or selection == MANAGED_UPLOAD, 'wrong-managed-appimage-ci-upload')
    packages, sidecars = {}, {}
    source, info = open_input(archive_path, MAX_ZIP_BYTES)
    with source:
        require(info.st_size == selection['bytes']
                and copy_digest(source, None, info.st_size) == selection['sha256'],
                'github-actions-upload-hash-mismatch')
        source.seek(0)
        with zipfile.ZipFile(source) as archive:
            files = archive.infolist()
            require(len(files) == len(ALLOWED) and {entry.filename for entry in files} == ALLOWED
                    and all(not entry.is_dir() and not entry.flag_bits & 1
                            and stat.S_IFMT(entry.external_attr >> 16) in (0, stat.S_IFREG)
                            for entry in files), 'unrecognized-actions-archive-members')
            info_bytes = small_member(archive, 'linux-build-info.json', 65536)
            info_record = json.loads(info_bytes)
            require(info_record['version'] == '0.6.0' and info_record['commit'] == SOURCE
                    and info_record['platform'] == 'linux' and info_record['arch'] == 'x64'
                    and info_record.get('kind') != 'private-linux-build', 'wrong-frozen-build-identity')
            require(destination.parent.resolve(strict=True) == destination.parent,
                    'aliased-artifact-destination')
            destination.mkdir(mode=0o700)
            for leaf in (TAR, APPIMAGE) if managed_pair else (TAR,):
                checksum = info_record['assets'][leaf]
                sidecar = small_member(archive, leaf + '.sha256', 256)
                require(re.fullmatch(r'[0-9a-f]{64}', checksum) is not None
                        and sidecar == f'{checksum}  {leaf}\n'.encode(),
                        'linux-package-checksum-disagrees-with-build-info')
                require(not pinned_managed_pair or checksum == MANAGED_PACKAGES[leaf],
                        'wrong-managed-appimage-package-digest')
                entry = archive.getinfo(leaf)
                require(0 < entry.file_size <= MAX_PACKAGE_BYTES, 'invalid-linux-package-size')
                with archive.open(entry) as package, (destination / leaf).open('xb') as target:
                    require(copy_digest(package, target, entry.file_size) == checksum,
                            'linux-package-hash-disagrees-with-build-info')
                packages[leaf] = {'bytes': entry.file_size, 'sha256': checksum}
                sidecars[leaf] = sidecar
        require(stable(os.fstat(source.fileno())) == stable(info)
                and stable(archive_path.lstat()) == stable(info), 'github-actions-archive-changed')

    for leaf, data in sidecars.items():
        write_fresh(destination / (leaf + '.sha256'), data)
    write_fresh(destination / 'linux-build-info.json', info_bytes)
    producer = same_run_producer or {
        'runId': str(RUN_ID), 'runAttempt': '1', 'jobId': str(JOB_ID), 'workflowSHA': WORKFLOW_SHA,
    }
    context = {
        'schemaVersion': 1,
        'runId': producer['runId'], 'runAttempt': producer['runAttempt'],
        'jobId': producer['jobId'], 'workflowSHA': producer['workflowSHA'],
        'sourceCommit': SOURCE, 'sourceTree': TREE, 'githubArtifact': selection,
        'buildInfoSHA256': hashlib.sha256(info_bytes).hexdigest(),
    }
    if managed_pair:
        kind = ('same-run-linux-managed-appimage-actions-input' if same_run_producer is not None
                else 'frozen-linux-managed-appimage-actions-input')
        return {**context, 'kind': kind,
                'packages': packages, 'checksumsSHA256': {
                    leaf: hashlib.sha256(data).hexdigest() for leaf, data in sidecars.items()
                }}
    kind = ('same-run-linux-folder-actions-input' if same_run_producer is not None
            else 'frozen-linux-folder-actions-input')
    return {**context, 'kind': kind,
            'package': {'name': TAR, **packages[TAR]},
            'checksumSHA256': hashlib.sha256(sidecars[TAR]).hexdigest()}


def main():
    managed_pair = len(sys.argv) == 3 and sys.argv[1] == '--managed-pair'
    if len(sys.argv) != 2 and not managed_pair:
        raise SystemExit('usage: stage-linux-folder-preservation-input.py [--managed-pair] RELEASE_DIR')
    branch = 'ci/v060-managed-appimage-f33-ci-recovery' if managed_pair else 'ci/v060-linux-profile-preservation-4b59749'
    context = {'GITHUB_ACTIONS': 'true', 'GITHUB_REPOSITORY': REPOSITORY, 'GITHUB_EVENT_NAME': 'push',
               'GITHUB_REF_NAME': branch, 'GITHUB_RUN_ATTEMPT': '1'}
    require(all(os.environ.get(key) == value for key, value in context.items()),
            'unsupported-folder-preservation-context')
    destination = Path(os.path.abspath(sys.argv[-1]))
    os.umask(0o077)
    routes = f'repos/{REPOSITORY}/actions'
    run = service_metadata(f'{routes}/runs/{RUN_ID}')
    job = service_metadata(f'{routes}/jobs/{JOB_ID}')
    index = service_metadata(f'{routes}/runs/{RUN_ID}/artifacts?per_page=100')
    require(index['total_count'] == len(index['artifacts']) <= 100, 'actions-artifact-list-incomplete')
    matching = [entry for entry in index['artifacts'] if entry['name'] == ARTIFACT]
    require(len(matching) == 1 and type(matching[0]['id']) is int and matching[0]['id'] > 0,
            'candidate-actions-upload-missing-or-ambiguous')
    artifact_id = matching[0]['id']
    artifact = service_metadata(f'{routes}/artifacts/{artifact_id}')
    require(all(artifact[k] == matching[0][k] for k in ('id', 'name', 'digest', 'size_in_bytes')),
            'actions-upload-changed-during-selection')
    selected = service_selection(run, job, artifact)
    require(not managed_pair and selected == FOLDER_UPLOAD, 'wrong-frozen-folder-upload')
    with tempfile.TemporaryDirectory(prefix='hub-folder-input.', dir=os.environ['RUNNER_TEMP']) as temp:
        binary = Path(temp).resolve() / 'actions-artifact.zip'
        download_upload(f'{routes}/artifacts/{artifact_id}/zip', binary, selected)
        staged = stage(selected, binary, destination, managed_pair)
    receipt = (json.dumps(staged, separators=(',', ':')) + '\n').encode()
    write_fresh(destination / (MANAGED_BINDING if managed_pair else 'linux-folder-preservation-input.json'), receipt)
    print(hashlib.sha256(receipt).hexdigest())


if __name__ == '__main__':
    try:
        main()
    except Refusal as error:
        raise SystemExit(str(error)) from None
    except (AttributeError, KeyError, OSError, TypeError, ValueError, zipfile.BadZipFile,
            RuntimeError, subprocess.SubprocessError):
        raise SystemExit('Frozen Linux folder input binding refused.') from None
