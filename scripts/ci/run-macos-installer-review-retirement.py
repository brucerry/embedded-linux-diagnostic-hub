"""Run the pinned Endpoint Security observer on an already-staged f33 Mac bundle."""

import json
import os
import platform
import runpy
import subprocess
import sys
from pathlib import Path


OBSERVER = 'e38108c0a0aa3b86d1a9ae914bcbd786b43a957c'
SOURCE = 'f33f464ee337ca154630480a07977384198769ce'
TREE = 'c1bf6acdce3472f6ccb89240edd70b986d13d7b6'


def git(root, *args):
    return subprocess.check_output(['/usr/bin/git', '-C', root, *args], text=True, timeout=5).strip()


def main():
    candidate, observer, output = (Path(name).resolve(strict=True) for name in sys.argv[1:])
    if (platform.system() != 'Darwin' or os.getuid() <= 0 or os.getuid() != os.geteuid()
            or os.environ.get('GITHUB_ACTIONS') != 'true'
            or os.environ.get('RUNNER_ENVIRONMENT') != 'github-hosted'
            or os.environ.get('GITHUB_REPOSITORY') != 'brucerry/embedded-linux-diagnostic-hub'
            or git(candidate, 'rev-parse', 'HEAD') != SOURCE
            or git(candidate, 'rev-parse', 'HEAD^{tree}') != TREE
            or git(observer, 'rev-parse', 'HEAD') != OBSERVER
            or git(observer, 'status', '--porcelain', '--untracked-files=no')):
        raise SystemExit('Unsupported hosted Mac installer review context.')

    implementation = runpy.run_path(str(observer / 'scripts/ci/macos-eslogger-app.py'))
    arch = {'arm64': 'arm64', 'x86_64': 'x64'}[platform.machine()]
    result = {
        'schemaVersion': 1, 'kind': 'macos-independent-app-process-observation',
        'diagnosticSourceCommit': os.environ['GITHUB_SHA'], 'sourceCommit': SOURCE, 'sourceTree': TREE,
        'runId': os.environ['GITHUB_RUN_ID'], 'runAttempt': os.environ['GITHUB_RUN_ATTEMPT'],
        'lane': 'darwin-' + arch, 'releaseAcceptance': False,
        'darwinKernelRelease': platform.release(), 'observerSourceCommit': OBSERVER,
    }
    try:
        implementation['exercise'](result, candidate, output, TREE)
        result['status'] = 'installed-app-processes-observed-retired'
    except implementation['Refusal'] as error:
        result['status'] = str(error)
    except (OSError, ValueError, TypeError, AttributeError, KeyError, subprocess.SubprocessError):
        result['status'] = 'observer-or-frozen-witness-failure'
    data = (json.dumps(result, separators=(',', ':')) + '\n').encode()
    implementation['require'](len(data) <= 128 * 1024, 'app-observation-output-limit')
    implementation['write_owned'](output / 'process-observation.json', data)
    print(result['status'])
    return 0 if result['status'] == 'installed-app-processes-observed-retired' else 1


if __name__ == '__main__':
    sys.exit(main())
