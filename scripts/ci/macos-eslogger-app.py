"""Run the frozen Mac offline witness under an independent process event observer."""

import hashlib
import json
import os
import platform
import runpy
import select
import shutil
import signal
import stat
import subprocess
import tempfile
import time
from pathlib import Path


SUPPORT = runpy.run_path(str(Path(__file__).with_name('macos-eslogger-capability.py')))
require, Refusal = SUPPORT['require'], SUPPORT['Refusal']
token, identity, same_instance = SUPPORT['token'], SUPPORT['identity'], SUPPORT['same_instance']
pulse, probe = SUPPORT['pulse'], SUPPORT['probe']
CANDIDATE = '4b59749e3c3e3dc504ebdf0271349509853bd640'
CANDIDATE_TREE = 'c05f124007c5668bbc13ff59b92d1cb022c6c96e'
APP = ('Applications with spaces', 'Diagnostic Hub.app')
EXE = ('Contents', 'MacOS', 'Diagnostic Hub')
BRANCH = 'ci/v060-macos-same-run-4b59749'
APP_STREAM_LIMIT = 384 * 1024 * 1024


def present_pid(process):
    pid = token(process).get('pid')
    require(type(pid) is int and pid >= 0, 'missing-es-event-identity')
    return pid


class AppLineage:
    def __init__(self, fixture_root, test_pid, target_records):
        self.fixture_root = fixture_root
        self.test_pid = test_pid
        self.pending_forks = {}
        self.active = {}
        self.records = target_records
        self.root = None
        self.root_exit = None
        self.executable = None
        self.executable_stat = None
        self.process_ids = set()

    def append(self, sequence, kind, process, **extra):
        require(len(self.records) < 256, 'app-process-event-limit')
        self.records.append({'sequence': sequence, 'kind': kind, 'process': process, **extra})

    def member(self, value):
        selected = self.active.get(present_pid(value))
        if selected is not None:
            observed = identity(value)
            require(same_instance(selected, observed), 'active-process-instance-changed')
        return selected

    def add(self, process):
        pid = process['pid']
        require(pid not in self.process_ids and len(self.process_ids) < 64, 'app-pid-reuse-or-limit')
        self.process_ids.add(pid)
        self.active[pid] = process

    def installed_path(self, subject):
        image = subject.get('executable') or {}
        raw = image.get('path')
        if not isinstance(raw, str) or not raw.startswith(str(self.fixture_root) + '/'):
            return None
        require(image.get('path_truncated') is False, 'truncated-owned-executable-path')
        path = Path(raw)
        relative = path.relative_to(self.fixture_root).parts
        if len(relative) >= 4 and relative[0].startswith('hub-mac-installer-') and relative[1:3] == APP:
            return path, relative[3:]
        return None

    def observe(self, sequence, kind, actor, subject, detail):
        actor_pid, subject_pid = present_pid(actor), present_pid(subject)
        if kind == 'fork':
            if actor_pid in self.pending_forks:
                self.pending_forks[actor_pid]['forked'] = True
            if actor_pid == self.test_pid and self.root is None:
                require(len(self.pending_forks) < 128 and subject_pid not in self.pending_forks,
                        'prelaunch-fork-history-limit')
                self.pending_forks[subject_pid] = {
                    'sequence': sequence, 'process': identity(subject), 'parent': identity(actor),
                    'forked': False,
                }
            parent = self.member(actor)
            if parent is not None:
                child = identity(subject)
                self.add(child)
                self.append(sequence, kind, child, parent=parent)
            return

        if kind == 'exec':
            installed = self.installed_path(subject)
            if self.root is None and installed is not None and installed[1] == EXE:
                started = identity(subject)
                birth = self.pending_forks.get(subject_pid)
                require(birth is not None and not birth['forked']
                        and same_instance(birth['process'], started), 'app-root-fork-unobserved')
                parent = subject.get('parent_audit_token') or {}
                require((parent.get('pid'), parent.get('pidversion')) == (
                    self.test_pid, birth['parent']['auditVersion'],
                ), 'app-root-parent-unverified')
                target = installed[0]
                require(target.resolve(strict=True) == target, 'aliased-installed-executable')
                native_stat = subject['executable']['stat']
                device, inode = native_stat.get('st_dev'), native_stat.get('st_ino')
                require(type(device) is int and type(inode) is int and inode > 0,
                        'missing-installed-executable-identity')
                self.executable, self.executable_stat = target, (device, inode)
                self.root = started
                self.add(started)
                self.append(birth['sequence'], 'fork', birth['process'], root=True)
                self.append(sequence, 'exec', started, root=True)
                self.pending_forks.clear()
                return

            selected = self.member(subject)
            parent = subject.get('parent_audit_token') or {}
            require(selected is not None or (installed is None and parent.get('pid') not in self.active),
                    'installed-process-without-observed-fork')
            if selected is not None:
                updated = identity(subject)
                self.active[subject_pid] = updated
                self.append(sequence, kind, updated)
            return

        selected = self.member(subject)
        if selected is None:
            self.pending_forks.pop(subject_pid, None)
            return
        wait_status = detail.get('stat')
        require(type(wait_status) is int and 0 <= wait_status <= 0xffff, 'missing-app-wait-status')
        exited = identity(subject)
        require(exited['auditVersion'] == selected['auditVersion'], 'unobserved-app-exec-before-exit')
        self.append(sequence, 'exit', exited, waitStatus=wait_status)
        del self.active[subject_pid]
        if subject_pid == self.root['pid']:
            require(wait_status == 0, 'app-root-exit-unsuccessful')
            self.root_exit = sequence


def read_bounded(path, maximum):
    require(path.resolve(strict=True) == path, 'aliased-witness-path')
    with path.open('rb') as source:
        data = source.read(maximum + 1)
    require(0 < len(data) <= maximum, 'witness-size-limit')
    return data


def digest_file(path, maximum):
    require(path.resolve(strict=True) == path, 'aliased-bound-file')
    checksum = hashlib.sha256()
    total = 0
    with path.open('rb') as source:
        before = os.fstat(source.fileno())
        require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1
                and before.st_size <= maximum, 'bound-file-size-limit')
        while chunk := source.read(1024 * 1024):
            total += len(chunk)
            require(total <= maximum, 'bound-file-size-limit')
            checksum.update(chunk)
        after = os.fstat(source.fileno())
    named = path.lstat()
    stable_fields = ('st_dev', 'st_ino', 'st_mode', 'st_nlink', 'st_size', 'st_mtime_ns', 'st_ctime_ns')
    require(total == before.st_size and all(getattr(before, key) == getattr(after, key)
            == getattr(named, key) for key in stable_fields), 'bound-file-changed')
    return {'bytes': total, 'sha256': checksum.hexdigest()}, (after.st_dev, after.st_ino)


def write_owned(path, data):
    with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), 'wb') as target:
        target.write(data)


def witness_bindings(lineage, candidate, result, retention, tree):
    require(lineage.root is not None and lineage.root_exit is not None and not lineage.active
            and len(lineage.process_ids) > 1, 'incomplete-app-lineage')
    pid = lineage.root['pid']
    root = lineage.executable.parents[4]
    witness = root / 'busy-witness/cases/macos-bundle/busy-refusal.json'
    prequit = root / 'owned-busy-captures/busy-prequit.json'
    witness_bytes = read_bounded(witness, 128 * 1024)
    prequit_bytes = read_bounded(prequit, 8192)
    raw, before = json.loads(witness_bytes), json.loads(prequit_bytes)
    for field, expected in {'sourceCommit': CANDIDATE, 'sourceTree': tree,
                            'runId': result['runId'], 'runAttempt': result['runAttempt']}.items():
        require(raw.get(field) == before.get(field) == expected, 'witness-context-mismatch')
    state = raw['observation']
    closed = state['closed']
    require(raw['lane'] == result['lane'] and raw['caseId'] == 'macos-bundle:busy-refusal'
            and state['kind'] == 'macos-helper-busy-owned-payload/v1'
            and state['releaseAcceptance'] is False and state['held']['pid'] == pid
            and before['kind'] == 'diagnostic-mac-busy-prequit'
            and before['closure']['launch']['executable'] == str(lineage.executable)
            and before['held'] == state['held'] and before['afterRefusal'] == state['afterRefusal']
            and closed['pid'] == before['pid'] == pid and closed['quitComplete'] is True
            and closed['exitObserved'] is True and closed['closeObserved'] is True
            and closed['exitCode'] == 0 and closed['signal'] is None
            and closed['remainingRelatedPids'] == [], 'offline-witness-identity-mismatch')

    archive_name = 'Diagnostic-Hub-macos-' + result['lane'].removeprefix('darwin-') + '.zip'
    archive, _ = digest_file(candidate / 'release' / archive_name, 512 * 1024 * 1024)
    executable, file_identity = digest_file(lineage.executable, 256 * 1024 * 1024)
    payload = state['installedPayload']['payloadIdentity']
    require(raw['package'] == {'name': archive_name, **archive}
            and executable['sha256'] == payload['executableSHA256']
            and file_identity == lineage.executable_stat, 'installed-release-payload-mismatch')
    write_owned(retention / 'busy-refusal.json', witness_bytes)
    write_owned(retention / 'busy-prequit.json', prequit_bytes)
    result['app'] = {
        'root': lineage.root, 'rootExitSequence': lineage.root_exit,
        'archive': {'name': archive_name, **archive}, 'installedExecutable': executable,
        'installedPayload': payload, 'offlineWitnessSHA256': hashlib.sha256(witness_bytes).hexdigest(),
        'prequitWitnessSHA256': hashlib.sha256(prequit_bytes).hexdigest(),
    }


def read_until(events, pending, deadline, timeout='app-observation-timeout'):
    while pending():
        require(time.monotonic() < deadline, timeout)
        try:
            events.read(min(deadline, time.monotonic() + 0.25))
        except Refusal as error:
            if str(error) != 'read-timeout':
                raise


def require_absence(events, pids):
    pending = set(pids)

    def still_present():
        for pid in tuple(pending):
            try:
                os.kill(pid, 0)
            except ProcessLookupError:
                pending.remove(pid)
        return bool(pending)

    read_until(events, still_present, time.monotonic() + 3, 'app-process-id-still-present')


def observe_running_smoke(events, result, fixture_root, smoke, arm):
    result['appEvents'] = []
    lineage = AppLineage(fixture_root, smoke.pid, result['appEvents'])
    events.observe = lineage.observe
    pulse(events, 'before-installed-app-launch')
    require(arm.write(b'A') == 1, 'cannot-release-mac-launch-anchor')
    arm.close()
    result['launchAnchorAcknowledged'] = True
    read_until(events, lambda: smoke.poll() is None, time.monotonic() + 190)
    require(smoke.returncode == 0, 'frozen-offline-witness-failed')
    read_until(events, lambda: bool(lineage.active), time.monotonic() + 6)
    pulse(events, 'after-witness-quit')
    require(lineage.root_exit is not None and not lineage.active and len(lineage.process_ids) > 1,
            'incomplete-app-lineage')
    retired = set(lineage.process_ids)
    require_absence(events, retired)
    pulse(events, 'after-app-process-absence')
    require(not lineage.active and lineage.process_ids == retired, 'late-app-descendant-after-absence')
    result['allObservedAppProcessIdsAbsent'] = True
    return lineage


def await_launch_marker(marker, timeout=150):
    require(select.select([marker], [], [], timeout)[0], 'mac-launch-marker-timeout')
    require(marker.read(1) == b'R', 'mac-launch-marker-missing')


def exercise(result, candidate, retention, tree):
    fixture_root = Path(tempfile.mkdtemp(prefix='eslogger-app.', dir=os.environ['TMPDIR'])).resolve()
    node = shutil.which('node')
    require(node is not None, 'native-node-unavailable')
    launch_env = {
        'PATH': os.environ['PATH'], 'HOME': os.environ['HOME'], 'CI': 'true',
        'TMPDIR': str(fixture_root), 'GITHUB_ENV': str(fixture_root / 'busy-witness.env'),
        'HUB_MAC_BUSY_WITNESS': '1', 'GITHUB_SHA': CANDIDATE,
        'GITHUB_RUN_ID': result['runId'], 'GITHUB_RUN_ATTEMPT': result['runAttempt'],
    }
    marker_read, marker_write = os.pipe()
    arm_read, arm_write = os.pipe()
    anchor = Path(__file__).resolve().with_name('macos-eslogger-launch-anchor.mjs')
    command = [node, '--import', 'tsx', '--import', str(anchor), 'tests/macos-installer-smoke.mjs']
    with (os.fdopen(marker_read, 'rb', buffering=0) as marker,
          os.fdopen(marker_write, 'wb', buffering=0) as marker_child,
          os.fdopen(arm_read, 'rb', buffering=0) as arm_child,
          os.fdopen(arm_write, 'wb', buffering=0) as arm):
        launch_env['HUB_MAC_ANCHOR_READY_FD'] = str(marker_child.fileno())
        launch_env['HUB_MAC_ANCHOR_ARMED_FD'] = str(arm_child.fileno())
        smoke = subprocess.Popen(command, cwd=candidate, env=launch_env, stdin=subprocess.DEVNULL,
                                 start_new_session=True, pass_fds=(marker_child.fileno(), arm_child.fileno()))
        marker_child.close()
        arm_child.close()
        try:
            await_launch_marker(marker)
            marker.close()
            result['launchAnchorReached'] = True
            lineage = probe(result, lambda events, payload: observe_running_smoke(
                events, payload, fixture_root, smoke, arm,
            ), APP_STREAM_LIMIT)
            witness_bindings(lineage, candidate, result, retention, tree)
        finally:
            if smoke.poll() is None:
                os.killpg(smoke.pid, signal.SIGTERM)
                smoke.wait(timeout=4)


def main():
    context = {**SUPPORT['CI_CONTEXT'], 'GITHUB_REF_NAME': BRANCH}
    if platform.system() != 'Darwin' or any(os.environ.get(k) != v for k, v in context.items()):
        return 2
    retention = Path(os.environ['RUNNER_TEMP']).resolve() / 'hub-macos-app-observation'
    retention.mkdir(mode=0o700)
    arch = {'arm64': 'arm64', 'x86_64': 'x64'}[platform.machine()]
    result = {
        'schemaVersion': 1, 'kind': 'macos-independent-app-process-observation',
        'diagnosticSourceCommit': os.environ['GITHUB_SHA'], 'sourceCommit': CANDIDATE,
        'runId': os.environ['GITHUB_RUN_ID'], 'runAttempt': os.environ['GITHUB_RUN_ATTEMPT'],
        'lane': 'darwin-' + arch, 'releaseAcceptance': False,
        'darwinKernelRelease': platform.release(),
    }
    try:
        candidate = Path(os.environ['GITHUB_WORKSPACE']).resolve() / 'candidate'
        git = subprocess.run(['/usr/bin/git', 'rev-parse', 'HEAD', 'HEAD^{tree}'], cwd=candidate,
                             check=True, capture_output=True, text=True, timeout=5)
        commit, tree = git.stdout.splitlines()
        require((commit, tree) == (CANDIDATE, CANDIDATE_TREE), 'wrong-mac-app-source')
        result['sourceTree'] = tree
        exercise(result, candidate, retention, tree)
        result['status'] = 'installed-app-processes-observed-retired'
    except Refusal as error:
        result['status'] = str(error)
    except (OSError, ValueError, TypeError, AttributeError, KeyError, subprocess.SubprocessError):
        result['status'] = 'observer-or-frozen-witness-failure'
    encoded = (json.dumps(result, separators=(',', ':')) + '\n').encode()
    require(len(encoded) <= 128 * 1024, 'app-observation-output-limit')
    write_owned(retention / 'process-observation.json', encoded)
    print(result['status'])
    return 0 if result['status'] == 'installed-app-processes-observed-retired' else 1


if __name__ == '__main__':
    raise SystemExit(main())
