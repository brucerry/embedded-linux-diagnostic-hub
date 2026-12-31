"""Observe the shipping Mac installer's owned offline application through native process events."""

import hashlib
import json
import os
import platform
import re
import select
import shutil
import stat
import subprocess
import time
from pathlib import Path


TRUE = '/usr/bin/true'
SUDO = '/usr/bin/sudo'
CHILD_ENV = {'PATH': '/usr/bin:/bin:/usr/sbin:/sbin', 'LC_ALL': 'C'}
START_TIME = re.compile(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{1,9}Z')
EXE = ('Contents', 'MacOS', 'Diagnostic Hub')
APP_STREAM_LIMIT = 384 * 1024 * 1024
case_id = 'macos-bundle:offline-launch'
# Exactly the launches performed by the native adapter, including profile/report seeding.
LAUNCHES = (
    ('offline-launch', 1), ('busy-refusal', 1), ('repair', 1),
    ('update-distinct-version', 1), ('interrupted-recovery', 1),
    ('profile-report-preservation', 1), ('profile-report-preservation', 2), ('remove', 1),
)


class Refusal(Exception):
    pass


def require(condition, reason):
    if not condition:
        raise Refusal(reason)


class BoundedLines:
    def __init__(self, fd, line_limit, total_limit):
        self.fd = fd
        self.line_limit = line_limit
        self.total_limit = total_limit
        self.buffer = bytearray()
        self.total = 0

    def read(self, deadline):
        while True:
            line_end = self.buffer.find(b'\n')
            if line_end >= 0:
                require(line_end <= self.line_limit, 'line-limit')
                line = self.buffer[:line_end]
                del self.buffer[:line_end + 1]
                value = json.loads(line)
                require(isinstance(value, dict), 'unrecognized-stream-record')
                return value
            require(len(self.buffer) <= self.line_limit, 'line-limit')
            remaining = deadline - time.monotonic()
            if remaining <= 0 or not select.select([self.fd], [], [], remaining)[0]:
                raise Refusal('read-timeout')
            chunk = os.read(self.fd, 8192)
            require(chunk, 'stream-ended')
            self.buffer.extend(chunk)
            self.total += len(chunk)
            require(self.total <= self.total_limit, 'stream-limit')


def token(process):
    return (process or {}).get('audit_token') or {}


def identity(process):
    audit = token(process)
    pid, version = audit.get('pid'), audit.get('pidversion')
    start = process.get('start_time')
    require(type(pid) is int and pid > 1, 'missing-process-pid')
    require(type(version) is int and version > 0, 'missing-process-audit-version')
    require(isinstance(start, str) and START_TIME.fullmatch(start), 'missing-process-start-time')
    return {'pid': pid, 'auditVersion': version, 'startTime': start}


def same_instance(first, second):
    return (first['pid'], first['startTime']) == (second['pid'], second['startTime'])


class ProcessEvents:
    def __init__(self, fd, output, total_limit):
        self.stream = BoundedLines(fd, 512 * 1024, total_limit)
        self.output = output
        self.previous = None
        self.roles = {}
        self.records = []
        self.sequences = output['eventSequences'] = []
        self.observe = None

    def watch(self, pid, role):
        require(type(pid) is int and pid > 1, 'invalid-control-pid')
        require(pid not in self.roles, 'reused-control-pid')
        self.roles[pid] = role

    def read(self, deadline):
        event = self.stream.read(deadline)
        seq = event.get('global_seq_num')
        require(event.get('schema_version') == 1 and type(event.get('version')) is int
                and event['version'] >= 5, 'unsupported-eslogger-schema')
        require(type(seq) is int and seq >= 0, 'missing-global-sequence')
        require(self.previous is None or seq == self.previous + 1, 'global-sequence-gap')
        require(len(self.sequences) < 8192, 'offline-event-sequence-limit')
        self.sequences.append(seq)
        self.output.setdefault('streamFirstSequence', seq)
        self.output['streamLastSequence'] = seq
        self.previous = seq

        event_data = event['event']
        require(len(event_data) == 1, 'unrecognized-event-envelope')
        kind, detail = next(iter(event_data.items()))
        actor = event['process']
        if kind == 'fork':
            subject = detail['child']
        elif kind == 'exec':
            subject = detail['target']
        else:
            require(kind == 'exit', 'unexpected-event-type')
            subject = actor
        if self.observe is not None:
            self.observe(seq, kind, actor, subject, detail)
        pid = token(subject).get('pid')
        if pid not in self.roles:
            return

        row = {'kind': kind, 'role': self.roles[pid], 'sequence': seq, 'process': identity(subject)}
        if kind == 'fork' and token(actor).get('pid') in self.roles:
            row['parent'] = identity(actor)
        if kind == 'exec':
            exe = subject.get('executable') or {}
            row['trueExecutable'] = exe.get('path') == TRUE and exe.get('path_truncated') is False
            parent = subject.get('parent_audit_token') or {}
            if parent.get('pid') in self.roles:
                version = parent.get('pidversion')
                require(type(version) is int and version > 0, 'missing-parent-audit-version')
                row['parentAuditToken'] = {'pid': parent['pid'], 'auditVersion': version}
        if kind == 'exit':
            status = detail.get('stat')
            require(type(status) is int and 0 <= status <= 0xffff, 'missing-process-wait-status')
            row['waitStatus'] = status
        require(len(self.records) < 32, 'control-event-limit')
        self.records.append(row)

    def wait(self, kind, role, seconds=4):
        deadline = time.monotonic() + seconds
        while True:
            for record in self.records:
                if record['kind'] == kind and record['role'] == role:
                    return record
            self.read(deadline)


def pulse(events, role, seconds=3):
    with subprocess.Popen([TRUE], env=CHILD_ENV, stdin=subprocess.DEVNULL,
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as command:
        events.watch(command.pid, role)
        require(command.wait(timeout=2) == 0, 'control-pulse-failed')
    started = events.wait('exec', role, seconds)
    exited = events.wait('exit', role, seconds)
    require(started['trueExecutable'] and same_instance(started['process'], exited['process'])
            and exited['waitStatus'] == 0, 'control-pulse-identity')


def hear_ready(events):
    for attempt in range(4):
        try:
            pulse(events, f'readiness-{attempt + 1}', seconds=1)
            return
        except Refusal as problem:
            if str(problem) != 'read-timeout':
                raise
    raise Refusal('observer-readiness-unobserved')


def probe(result, exercise, total_limit=APP_STREAM_LIMIT):
    sudo = subprocess.run([SUDO, '-n', '--', TRUE], env=CHILD_ENV, stdin=subprocess.DEVNULL,
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=4)
    require(sudo.returncode == 0, 'passwordless-sudo-unavailable')
    observer = subprocess.Popen(
        [SUDO, '-n', '--', '/usr/bin/eslogger', 'fork', 'exec', 'exit'], env=CHILD_ENV,
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    events = ProcessEvents(observer.stdout.fileno(), result, total_limit)
    result['events'] = events.records
    started = time.monotonic()
    try:
        hear_ready(events)
        result['observerReady'] = True
        observed = exercise(events, result)
        require(observer.poll() is None, 'observer-ended-before-shutdown')
        return observed
    finally:
        result['streamBytesRead'] = events.stream.total
        result['observerElapsedMs'] = int((time.monotonic() - started) * 1000)
        observer.terminate()
        try:
            observer.wait(timeout=4)
        except subprocess.TimeoutExpired:
            observer.kill()
            observer.wait(timeout=4)
            raise Refusal('observer-cleanup-timeout')
        finally:
            observer.stdout.close()


def present_pid(process):
    pid = token(process).get('pid')
    require(type(pid) is int and pid >= 0, 'missing-es-event-identity')
    return pid


class AppLineage:
    def __init__(self, target, driver, target_records):
        self.target = target
        self.test_pid = driver.pid
        self.pending_forks = {}
        self.active = {}
        self.records = target_records
        self.root = None
        self.driver_identity = None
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
        path = image.get('path')
        bundle = self.target.parents[2]
        if not isinstance(path, str) or not path.startswith(str(bundle) + '/'):
            return None
        require(image.get('path_truncated') is False, 'truncated-offline-executable-path')
        path = Path(path)
        return path, path.relative_to(bundle).parts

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
                self.driver_identity = birth['parent']
                self.add(started)
                self.append(birth['sequence'], 'fork', birth['process'], root=True,
                            parent=self.driver_identity)
                self.append(sequence, 'exec', started, root=True,
                            parentAudit={'pid': parent['pid'], 'auditVersion': parent['pidversion']},
                            image={'device': str(device), 'inode': str(inode)})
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


def observe(events, result, target, driver, ready, armed):
    rows = result['appEvents'] = []
    lineage = AppLineage(target, driver, rows)
    events.observe = lineage.observe
    pulse(events, 'before-offline-launch')
    require(armed.write(b'A') == 1, 'offline-launch-acknowledgement-failed')
    start = time.monotonic()
    read_until(
        events, lambda: driver.poll() is None and not select.select([ready], [], [], 0)[0],
        start + 90, 'offline-normal-quit-timeout',
    )
    require(select.select([ready], [], [], 0)[0] and ready.readline(8) == b'Q\n',
            'missing-offline-normal-quit-boundary')
    read_until(
        events, lambda: lineage.root_exit is None or bool(lineage.active), time.monotonic() + 7,
        'offline-descendants-still-active',
    )
    pulse(events, 'after-offline-quit')
    retired = set(lineage.process_ids)
    require(len(retired) > 1, 'offline-descendant-not-observed')
    require_absence(events, retired)
    pulse(events, 'after-offline-process-absence')
    require(not lineage.active and retired == lineage.process_ids, 'late-offline-descendant')
    # Bind the exec's real inode before allowing a Repair, update or removal.
    executable, inode = digest_file(target, 256 * 1024 * 1024)
    asar, _ = digest_file(target.parents[1] / 'Resources/app.asar', 256 * 1024 * 1024)
    require(inode == lineage.executable_stat, 'installed-image-changed')
    result['app'] = {
        'root': lineage.root, 'rootExitSequence': lineage.root_exit,
        'driver': lineage.driver_identity,
        'installedImage': {'device': str(inode[0]), 'inode': str(inode[1])},
        'observedDescendants': len(lineage.process_ids) - 1,
        'allObservedProcessIdsAbsentAfterNormalQuit': True,
        'installedExecutable': executable, 'installedAsar': asar,
    }
    require(armed.write(b'A') == 1, 'offline-retirement-acknowledgement-failed')
    return lineage


def bind(result, candidate, lineage):
    observed = candidate / 'validation/macos-installer'
    case_name = 'cases/macos-bundle/offline-launch.json'
    raw = read_bounded(observed / case_name, 128 * 1024)
    report = json.loads(read_bounded(observed / 'hosted-installer-observation.json', 128 * 1024))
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
    archive, _ = digest_file(candidate / 'release' / archive_name, 512 * 1024 * 1024)
    executable, inode = digest_file(lineage.target, 256 * 1024 * 1024)
    asar = lineage.target.parents[1] / 'Resources/app.asar'
    asar_file, _ = digest_file(asar, 256 * 1024 * 1024)
    payload = observation['installedPayload']['payloadIdentity']
    require(case['package'] == {'name': archive_name, **archive}
            and payload == observation['shippingBuildInfo']['payloadIdentity']
            and executable['sha256'] == payload['executableSHA256']
            and asar_file['sha256'] == payload['asarSHA256']
            and before['identity']['asar'] == str(asar)
            and inode == lineage.executable_stat, 'offline-shipping-payload-mismatch')
    result['app'] = {
        'root': lineage.root, 'rootExitSequence': lineage.root_exit,
        'driver': lineage.driver_identity,
        'installedImage': {'device': str(inode[0]), 'inode': str(inode[1])},
        'observedDescendants': len(lineage.process_ids) - 1,
        'allObservedProcessIdsAbsentAfterNormalQuit': True,
        'archive': case['package'], 'installedExecutable': executable, 'installedAsar': asar_file,
        'offlineCaseRecord': record,
    }


def exercise(result, candidate):
    source = result['sourceCommit']
    ready_read, ready_write = os.pipe()
    armed_read, armed_write = os.pipe()
    node = shutil.which('node')
    require(node is not None, 'native-node-unavailable')
    env = {
        **os.environ, 'GITHUB_WORKSPACE': str(candidate), 'GITHUB_SHA': source,
        'HUB_MAC_OBSERVER_SHA': result['observerCommit'],
        'HUB_MAC_ANCHOR_READY_FD': str(ready_write), 'HUB_MAC_ANCHOR_ARMED_FD': str(armed_read),
    }
    script = Path(__file__).resolve().parents[1] / 'macos-hosted-installer-lifecycle.mjs'
    with (os.fdopen(ready_read, 'rb', buffering=0) as ready,
          os.fdopen(ready_write, 'wb', buffering=0) as ready_child,
          os.fdopen(armed_read, 'rb', buffering=0) as armed_child,
          os.fdopen(armed_write, 'wb', buffering=0) as armed):
        driver = subprocess.Popen([node, '--import', 'tsx', str(script)], cwd=candidate, env=env,
                                  stdin=subprocess.DEVNULL, pass_fds=(ready_write, armed_read))
        ready_child.close()
        armed_child.close()
        try:
            roots, extra = set(), []
            for name, ordinal in LAUNCHES:
                require(select.select([ready], [], [], 300)[0], 'owned-launch-boundary-timeout')
                target = Path(json.loads(ready.readline(1024)))
                relative = target.relative_to(candidate.parent)
                require(len(relative.parts) == 7
                        and re.fullmatch(r'diagnostic-hub-v060-macos-native-run-[a-f0-9]{32}', relative.parts[0])
                        and relative.parts[1:] == (name, 'Applications', 'Diagnostic Hub.app', *EXE)
                        and target.resolve(strict=True) == target, 'unexpected-owned-launch-path')
                roots.add(relative.parts[0])
                require(len(roots) == 1, 'fixture-root-drift')
                if name == 'offline-launch':
                    selected = result
                else:
                    selected = {key: result[key] for key in ('sourceCommit', 'sourceTree', 'observerCommit',
                                                            'runId', 'runAttempt', 'lane', 'schemaVersion')}
                    selected.update({'kind': 'macos-owned-process-lineage', 'caseId': 'macos-bundle:' + name,
                                     'ordinal': ordinal, 'executable': str(target)})
                    extra.append((name, ordinal, selected))
                lineage = probe(selected, lambda events, _: observe(
                    events, selected, target, driver, ready, armed,
                ))
                if name == 'offline-launch':
                    offline = lineage
            require(driver.wait(timeout=850) == 0, 'native-installer-cases-failed')
            bind(result, candidate, offline)
            observed = candidate / 'validation/macos-installer'
            for name, ordinal, selected in extra:
                prefix = observed / name / 'evidence'
                owner = json.loads(read_bounded(prefix / f'app-{ordinal}-prequit.json', 8192))
                closed = json.loads(read_bounded(prefix / f'app-{ordinal}-closure.json', 8192))
                require(owner['ownerId'] == closed['ownerId']
                        and owner['identity']['pid'] == selected['app']['root']['pid']
                        and closed['closure']['pid'] == selected['app']['root']['pid']
                        and owner['closure']['launch']['executable'] == selected['executable'],
                        'owned-observer-identity-drift')
                selected['ownerId'] = owner['ownerId']
                data = (json.dumps(selected, separators=(',', ':')) + '\n').encode()
                require(len(data) <= 128 * 1024, 'lineage-record-size-limit')
                write_owned(prefix / f'app-{ordinal}-lineage.json', data)
            parent = {'schemaVersion': 1, 'kind': 'macos-native-adapter-join',
                      'pid': driver.pid, 'exitCode': driver.returncode, 'signal': None,
                      'launched': len(LAUNCHES), 'sourceCommit': source, 'sourceTree': result['sourceTree'],
                      'runId': result['runId'], 'runAttempt': result['runAttempt'], 'lane': result['lane']}
            write_owned(observed / 'evidence/adapter-join.json',
                        (json.dumps(parent, separators=(',', ':')) + '\n').encode())
        finally:
            if driver.poll() is None:
                armed.close()
                driver.terminate()
                driver.wait(timeout=5)


def main():
    context = {
        'GITHUB_ACTIONS': 'true',
        'GITHUB_REPOSITORY': 'brucerry/embedded-linux-diagnostic-hub',
        'RUNNER_ENVIRONMENT': 'github-hosted',
    }
    if platform.system() != 'Darwin' or any(os.environ.get(k) != v for k, v in context.items()):
        return 2
    require(os.environ.get('GITHUB_EVENT_NAME') in ('push', 'workflow_dispatch'), 'unknown-workflow-event')
    candidate = Path(os.environ['GITHUB_WORKSPACE']).resolve(strict=True)
    require(Path.cwd() == candidate, 'wrong-native-case-directory')
    source, tree = subprocess.check_output(
        ['/usr/bin/git', 'rev-parse', 'HEAD', 'HEAD^{tree}'], cwd=candidate, text=True, timeout=5,
    ).splitlines()
    require(source == os.environ['GITHUB_SHA'] and all(re.fullmatch(r'[a-f0-9]{40}', value)
            for value in (source, tree)), 'wrong-mac-offline-source')
    machine = {'arm64': 'arm64', 'x86_64': 'x64'}[platform.machine()]
    result = {
        'kind': 'macos-independent-offline-installer-process-observation',
        'schemaVersion': 3, 'caseId': case_id,
        'sourceCommit': source, 'sourceTree': tree, 'observerCommit': os.environ['GITHUB_SHA'],
        'runId': os.environ['GITHUB_RUN_ID'], 'runAttempt': os.environ['GITHUB_RUN_ATTEMPT'],
        'lane': 'darwin-' + machine, 'releaseAcceptance': False,
    }
    try:
        exercise(result, candidate)
        result['status'] = 'offline-process-lineage-observed-retired'
    except Refusal as error:
        result['status'] = str(error)
    except (OSError, TypeError, ValueError, KeyError, subprocess.SubprocessError) as error:
        result['status'] = 'offline-observer-failure'
        result['errorType'] = type(error).__name__
    output = candidate / 'validation/macos-installer'
    output.mkdir(parents=True, mode=0o700, exist_ok=True)
    output = output / 'evidence'
    output.mkdir(mode=0o700, exist_ok=True)
    require(output.resolve(strict=True) == output, 'aliased-mac-observation-output')
    serialized = (json.dumps(result, separators=(',', ':')) + '\n').encode()
    require(len(serialized) <= 128 * 1024, 'offline-observation-output-limit')
    write_owned(output / 'offline-process-observation.json', serialized)
    print(result['status'])
    return 0 if result['status'] == 'offline-process-lineage-observed-retired' else 1


if __name__ == '__main__':
    raise SystemExit(main())
