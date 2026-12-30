"""Select Linux installer inputs from the producing job in this Actions run."""

import hashlib
import json
import os
import re
import runpy
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path


support = runpy.run_path(str(Path(__file__).with_name('stage-linux-folder-preservation-input.py')))
require, Refusal = support['require'], support['Refusal']
REPOSITORY = support['REPOSITORY']
REPOSITORY_ID = support['REPOSITORY_ID']
WORKFLOW = '.github/workflows/v060-linux-folder-preservation.yml'
BRANCH = 'ci/v060-linux-profile-swaps-same-run-f33'
ARTIFACT = support['ARTIFACT']
PACKAGE_JOB = 'Stage the frozen Linux package pair'


def expected_upload(env):
    require(env['GITHUB_ACTIONS'] == 'true' and env['GITHUB_REPOSITORY'] == REPOSITORY
            and env['GITHUB_REPOSITORY_ID'] == str(REPOSITORY_ID)
            and env['GITHUB_EVENT_NAME'] == 'push' and env['GITHUB_REF'] == 'refs/heads/' + BRANCH
            and env['GITHUB_WORKFLOW_REF'] == f'{REPOSITORY}/{WORKFLOW}@refs/heads/{BRANCH}'
            and env['GITHUB_RUN_ATTEMPT'] == '1', 'unsupported-managed-same-run-context')
    head, run_id, artifact_id = env['GITHUB_SHA'], env['GITHUB_RUN_ID'], env['HUB_LINUX_UPLOAD_ID']
    sha256 = env['HUB_LINUX_UPLOAD_SHA256'].removeprefix('sha256:')
    require(re.fullmatch(r'[1-9][0-9]{0,19}', run_id) is not None
            and re.fullmatch(r'[1-9][0-9]{0,19}', artifact_id) is not None
            and re.fullmatch(r'[0-9a-f]{40}', head) is not None
            and env['GITHUB_WORKFLOW_SHA'] == head
            and re.fullmatch(r'[0-9a-f]{64}', sha256) is not None,
            'invalid-managed-same-run-selection')
    return {'runId': run_id, 'workflowSHA': head, 'artifactId': int(artifact_id), 'sha256': sha256}


def select_upload(expected, run, jobs, artifact):
    run_id = int(expected['runId'])
    head = expected['workflowSHA']
    require(run['id'] == run_id and run['run_attempt'] == 1 and run['event'] == 'push'
            and run['path'] == WORKFLOW and run['head_branch'] == BRANCH and run['head_sha'] == head
            and run['repository']['id'] == run['head_repository']['id'] == REPOSITORY_ID,
            'managed-same-run-workflow-mismatch')
    require(jobs['total_count'] == len(jobs['jobs']) <= 100, 'managed-same-run-jobs-incomplete')
    package = [job for job in jobs['jobs'] if job['name'] == PACKAGE_JOB]
    require(len(package) == 1, 'managed-package-producer-ambiguous')
    job = package[0]
    require(type(job['id']) is int and job['id'] > 0 and job['run_id'] == run_id
            and job['run_attempt'] == 1 and job['head_sha'] == head
            and job['status'] == 'completed' and job['conclusion'] == 'success',
            'managed-package-producer-unqualified')
    steps = {step['name']: step['conclusion'] for step in job['steps']}
    for name in ('Verify the frozen package source', 'Check the approved Linux fast policy',
                 'Build and verify the exact candidate packages', 'Record source and checksums',
                 'Upload the frozen candidate pair'):
        require(steps.get(name) == 'success', 'managed-package-step-unqualified')
    owner = artifact['workflow_run']
    require(artifact['id'] == expected['artifactId'] and artifact['name'] == ARTIFACT
            and artifact['digest'] == 'sha256:' + expected['sha256']
            and artifact['expired'] is False and owner['id'] == run_id and owner['head_sha'] == head
            and owner['repository_id'] == owner['head_repository_id'] == REPOSITORY_ID
            and type(artifact['size_in_bytes']) is int
            and 0 < artifact['size_in_bytes'] <= support['MAX_ZIP_BYTES'],
            'managed-same-run-artifact-mismatch')
    return (
        {'id': artifact['id'], 'bytes': artifact['size_in_bytes'], 'sha256': expected['sha256']},
        {'runId': expected['runId'], 'runAttempt': '1', 'jobId': str(job['id']), 'workflowSHA': head},
    )


def main():
    folder_only = len(sys.argv) == 3 and sys.argv[1] == '--folder-only'
    require(folder_only or len(sys.argv) == 2,
            'usage: stage-same-run-managed-appimage.py [--folder-only] RELEASE_DIR')
    expected = expected_upload(os.environ)
    os.umask(0o077)
    destination = Path(os.path.abspath(sys.argv[-1]))
    api = f'repos/{REPOSITORY}/actions'
    run_route = f"{api}/runs/{expected['runId']}"
    artifact_route = f"{api}/artifacts/{expected['artifactId']}"
    selection, producer = select_upload(
        expected,
        support['service_metadata'](run_route),
        support['service_metadata'](run_route + '/attempts/1/jobs?per_page=100'),
        support['service_metadata'](artifact_route),
    )
    with tempfile.TemporaryDirectory(prefix='hub-same-run-pair.', dir=os.environ['RUNNER_TEMP']) as temp:
        carrier = Path(temp).resolve() / 'actions-artifact.zip'
        support['download_upload'](artifact_route + '/zip', carrier, selection)
        binding = support['stage'](selection, carrier, destination, managed_pair=not folder_only,
                                   same_run_producer=producer)
    receipt = (json.dumps(binding, separators=(',', ':')) + '\n').encode()
    name = 'linux-folder-preservation-input.json' if folder_only else support['MANAGED_BINDING']
    support['write_fresh'](destination / name, receipt)
    print(hashlib.sha256(receipt).hexdigest())


if __name__ == '__main__':
    try:
        main()
    except Refusal as error:
        raise SystemExit(str(error)) from None
    except (AttributeError, KeyError, OSError, TypeError, ValueError, zipfile.BadZipFile,
            RuntimeError, subprocess.SubprocessError):
        raise SystemExit('Managed Linux same-run input binding refused.') from None
