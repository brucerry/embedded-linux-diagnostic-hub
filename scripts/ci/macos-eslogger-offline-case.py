"""Bind a continuous native process observation to the actual Mac offline installer case."""

import hashlib
import json
import os
import platform
import re
import runpy
import select
import shutil
import subprocess
import time
from pathlib import Path


helpers = runpy.run_path(str(Path(__file__).with_name('macos-eslogger-app.py')))
require, Refusal = helpers['require'], helpers['Refusal']
pulse, probe = helpers['pulse'], helpers['probe']
source, tree = helpers['CANDIDATE'], helpers['CANDIDATE_TREE']
case_id = 'macos-bundle:offline-launch'
branch = 'ci/v060-macos-offline-process-retake-4b59749'
case_path = 'offline-launch/Applications/Diagnostic Hub.app'


class OfflineLineage(helpers['AppLineage']):
    def __init__(self, target, driver, rows):
        super().__init__(target.parents[6], driver.pid, rows)
        self.target = target

    def installed_path(self, subject):
        image = subject.get('executable') or {}
        path = image.get('path')
        bundle = self.target.parents[2]
        if not isinstance(path, str) or not path.startswith(str(bundle) + '/'):
            return None
        require(image.get('path_truncated') is False, 'truncated-offline-executable-path')
        path = Path(path)
        return path, path.relative_to(bundle).parts


def observe(events, result, target, driver, ready, armed):
    rows = result['appEvents'] = []
    lineage = OfflineLineage(target, driver, rows)
    events.observe = lineage.observe
    pulse(events, 'before-offline-launch')
    require(armed.write(b'A') == 1, 'offline-launch-acknowledgement-failed')
    start = time.monotonic()
    helpers['read_until'](
        events, lambda: driver.poll() is None and not select.select([ready], [], [], 0)[0],
        start + 90, 'offline-normal-quit-timeout',
    )
    require(select.select([ready], [], [], 0)[0] and ready.readline(8) == b'Q\n',
            'missing-offline-normal-quit-boundary')
    helpers['read_until'](
        events, lambda: lineage.root_exit is None or bool(lineage.active), time.monotonic() + 7,
        'offline-descendants-still-active',
    )
    pulse(events, 'after-offline-quit')
    retired = set(lineage.process_ids)
    require(len(retired) > 1, 'offline-descendant-not-observed')
    helpers['require_absence'](events, retired)
    pulse(events, 'after-offline-process-absence')
    require(not lineage.active and retired == lineage.process_ids, 'late-offline-descendant')
    require(armed.write(b'A') == 1, 'offline-retirement-acknowledgement-failed')
    return lineage


def bind(result, candidate, lineage):
    observed = candidate / 'validation/macos-installer'
    case_name = 'cases/macos-bundle/offline-launch.json'
    raw = helpers['read_bounded'](observed / case_name, 128 * 1024)
    report = json.loads(helpers['read_bounded'](observed / 'hosted-installer-observation.json', 128 * 1024))
    case = json.loads(raw)
    for field in ('sourceCommit', 'sourceTree', 'runId', 'runAttempt', 'lane'):
        require(case[field] == report[field] == result[field], 'offline-case-context-mismatch')
    require(case['caseId'] == case_id and report['status'] == 'verified'
            and report['releaseAcceptance'] is False, 'unexpected-offline-case')
    record = {'path': case_name, 'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()}
    require(report['retained'].count(record) == 1, 'offline-case-not-retained')
    observation = case['observation']
    before = observation['prequit']
    closed = observation['closed']
    pid = lineage.root['pid']
    require(observation['kind'] == 'macos-owned-offline-launch/v2'
            and before['identity']['pid'] == before['closure']['pid'] == closed['closure']['pid'] == pid
            and before['identity']['offline'] is True
            and before['identity']['ready'] is True
            and before['ownerId'] == closed['ownerId']
            and before['closure']['launch']['executable'] == str(lineage.target)
            and closed['closure']['quitComplete'] is True
            and closed['closure']['exitObserved'] is True
            and closed['closure']['closeObserved'] is True
            and closed['closure']['exitCode'] == 0
            and closed['closure']['signal'] is None, 'offline-case-owner-mismatch')
    archive_name = 'Diagnostic-Hub-macos-' + result['lane'].removeprefix('darwin-') + '.zip'
    archive, _ = helpers['digest_file'](candidate / 'release' / archive_name, 512 * 1024 * 1024)
    executable, inode = helpers['digest_file'](lineage.target, 256 * 1024 * 1024)
    asar = lineage.target.parents[1] / 'Resources/app.asar'
    asar_file, _ = helpers['digest_file'](asar, 256 * 1024 * 1024)
    payload = observation['installedPayload']['payloadIdentity']
    require(case['package'] == {'name': archive_name, **archive}
            and payload == observation['shippingBuildInfo']['payloadIdentity']
            and executable['sha256'] == payload['executableSHA256']
            and asar_file['sha256'] == payload['asarSHA256']
            and before['identity']['asar'] == str(asar)
            and inode == lineage.executable_stat, 'offline-shipping-payload-mismatch')
    result['app'] = {
        'root': lineage.root, 'rootExitSequence': lineage.root_exit,
        'observedDescendants': len(lineage.process_ids) - 1,
        'allObservedProcessIdsAbsentAfterNormalQuit': True,
        'archive': case['package'], 'installedExecutable': executable, 'installedAsar': asar_file,
        'offlineCaseRecord': record,
    }


def exercise(result, candidate):
    ready_read, ready_write = os.pipe()
    armed_read, armed_write = os.pipe()
    node = shutil.which('node')
    require(node is not None, 'native-node-unavailable')
    env = {
        **os.environ, 'GITHUB_WORKSPACE': str(candidate), 'GITHUB_SHA': source,
        'HUB_MAC_OBSERVER_SHA': result['observerCommit'],
        'HUB_MAC_ANCHOR_READY_FD': str(ready_write), 'HUB_MAC_ANCHOR_ARMED_FD': str(armed_read),
    }
    script = Path(__file__).resolve().with_name('macos-hosted-atomic-lifecycle.mjs')
    with (os.fdopen(ready_read, 'rb', buffering=0) as ready,
          os.fdopen(ready_write, 'wb', buffering=0) as ready_child,
          os.fdopen(armed_read, 'rb', buffering=0) as armed_child,
          os.fdopen(armed_write, 'wb', buffering=0) as armed):
        driver = subprocess.Popen([node, '--import', 'tsx', str(script)], cwd=candidate, env=env,
                                  stdin=subprocess.DEVNULL, pass_fds=(ready_write, armed_read))
        ready_child.close()
        armed_child.close()
        try:
            require(select.select([ready], [], [], 300)[0], 'offline-launch-boundary-timeout')
            target = Path(json.loads(ready.readline(1024)))
            relative = target.relative_to(candidate.parent)
            require(len(relative.parts) == 7
                    and re.fullmatch(r'diagnostic-hub-v060-macos-native-run-[a-f0-9]{32}', relative.parts[0])
                    and relative.parts[1:] == (*Path(case_path).parts, *helpers['EXE'])
                    and target.resolve(strict=True) == target, 'unexpected-offline-launch-path')
            lineage = probe(result, lambda events, _: observe(events, result, target, driver, ready, armed),
                            helpers['APP_STREAM_LIMIT'])
            require(driver.wait(timeout=850) == 0, 'native-installer-cases-failed')
            bind(result, candidate, lineage)
        finally:
            if driver.poll() is None:
                armed.close()
                driver.terminate()
                driver.wait(timeout=5)


def main():
    context = {**helpers['SUPPORT']['CI_CONTEXT'], 'GITHUB_REF_NAME': branch}
    if platform.system() != 'Darwin' or any(os.environ.get(key) != value for key, value in context.items()):
        return 2
    candidate = (Path(os.environ['GITHUB_WORKSPACE']) / 'candidate').resolve(strict=True)
    require(Path.cwd() == candidate, 'wrong-native-case-directory')
    result = {
        'kind': 'macos-independent-offline-installer-process-observation',
        'schemaVersion': 1, 'caseId': case_id,
        'sourceCommit': source, 'sourceTree': tree, 'observerCommit': os.environ['GITHUB_SHA'],
        'runId': os.environ['GITHUB_RUN_ID'], 'runAttempt': os.environ['GITHUB_RUN_ATTEMPT'],
        'lane': 'darwin-' + os.environ['HUB_MAC_ARCH'], 'releaseAcceptance': False,
    }
    try:
        actual = subprocess.check_output(['/usr/bin/git', 'rev-parse', 'HEAD', 'HEAD^{tree}'],
                                         cwd=candidate, text=True, timeout=5).splitlines()
        require(actual == [source, tree], 'wrong-mac-offline-source')
        exercise(result, candidate)
        result['status'] = 'offline-process-lineage-observed-retired'
    except Refusal as error:
        result['status'] = str(error)
    except (OSError, TypeError, ValueError, KeyError, subprocess.SubprocessError) as error:
        result['status'] = 'offline-observer-failure'
        result['errorType'] = type(error).__name__
    output = Path(os.environ['RUNNER_TEMP']).resolve() / 'hub-macos-offline-process-observation'
    output.mkdir(mode=0o700)
    serialized = (json.dumps(result, separators=(',', ':')) + '\n').encode()
    require(len(serialized) <= 128 * 1024, 'offline-observation-output-limit')
    helpers['write_owned'](output / 'process-observation.json', serialized)
    print(result['status'])
    return 0 if result['status'] == 'offline-process-lineage-observed-retired' else 1


if __name__ == '__main__':
    raise SystemExit(main())
