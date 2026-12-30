"""Observe a controlled process family on a disposable Mac runner."""

import json
import os
import platform
import re
import select
import signal
import subprocess
import sys
import time
from pathlib import Path


TRUE = '/usr/bin/true'
SUDO = '/usr/bin/sudo'
BRANCH = 'ci/v060-macos-eslogger-capability-f33f464'
CHILD_ENV = {'PATH': '/usr/bin:/bin:/usr/sbin:/sbin', 'LC_ALL': 'C'}
START_TIME = re.compile(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{1,9}Z')
CI_CONTEXT = {
    'GITHUB_ACTIONS': 'true',
    'GITHUB_EVENT_NAME': 'push',
    'GITHUB_REPOSITORY': 'brucerry/embedded-linux-diagnostic-hub',
    'GITHUB_REF_NAME': BRANCH,
    'GITHUB_RUN_ATTEMPT': '1',
}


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


def fixture_line(value):
    os.write(sys.stdout.fileno(), (json.dumps(value) + '\n').encode())


def await_command(wanted):
    fd = sys.stdin.fileno()
    if not select.select([fd], [], [], 20)[0] or os.read(fd, 1) != wanted:
        os._exit(2)


def await_reparent(previous_parent):
    deadline = time.monotonic() + 6
    while os.getppid() == previous_parent:
        if time.monotonic() >= deadline:
            os._exit(2)
        time.sleep(0.01)
    return os.getppid() != previous_parent


def control():
    root = os.getpid()
    broker = os.fork()
    if broker:
        fixture_line({'root': root, 'broker': broker})
        await_command(b'R')
        os._exit(0)

    broker = os.getpid()
    broker_reparented = await_reparent(root)
    await_command(b'B')
    late = os.fork()
    if late:
        fixture_line({'late': late, 'brokerReparented': broker_reparented})
        os._exit(0)

    fixture_line({'held': os.getpid(), 'lateReparented': await_reparent(broker)})
    await_command(b'Q')
    spawned = os.posix_spawn(TRUE, [TRUE], CHILD_ENV)
    if os.waitpid(spawned, 0) != (spawned, 0):
        os._exit(2)
    fixture_line({'spawned': spawned})
    os._exit(0)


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


def exercise_family(events, result):
    fixture = subprocess.Popen(
        [sys.executable, '-I', '-B', __file__, '--control'], env={**CHILD_ENV, **CI_CONTEXT},
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    lines = BoundedLines(fixture.stdout.fileno(), 512, 4096)

    def receive():
        return lines.read(time.monotonic() + 6)

    def send(command):
        fixture.stdin.write(command)
        fixture.stdin.flush()

    complete = False
    try:
        initial = receive()
        require(initial.get('root') == fixture.pid, 'fixture-root-identity')
        events.watch(fixture.pid, 'root')
        events.watch(initial.get('broker'), 'broker')
        root = events.wait('exec', 'root')['process']
        broker = events.wait('fork', 'broker')
        require(same_instance(broker['parent'], root), 'initial-fork-parent')

        send(b'R')
        require(fixture.wait(timeout=5) == 0, 'fixture-root-exit-status')
        root_exit = events.wait('exit', 'root')
        require(same_instance(root, root_exit['process']) and root_exit['waitStatus'] == 0,
                'fixture-root-exit-identity')
        send(b'B')
        late_spawn = receive()
        late_held = receive()
        require(late_spawn.get('brokerReparented') is True and late_held.get('lateReparented') is True
                and late_held.get('held') == late_spawn.get('late'), 'fixture-reparenting')
        events.watch(late_spawn.get('late'), 'late')
        late = events.wait('fork', 'late')
        broker_exit = events.wait('exit', 'broker')
        require(same_instance(broker['process'], late['parent'])
                and same_instance(broker['process'], broker_exit['process'])
                and broker_exit['waitStatus'] == 0 and root_exit['sequence'] < late['sequence'],
                'late-fork-lineage')

        pulse(events, 'while-late-held')
        require(not any(row['role'] == 'late' and row['kind'] == 'exit' for row in events.records),
                'held-descendant-exited-early')
        result['lateDescendantObservedAliveAfterRootExit'] = True
        send(b'Q')
        events.watch(receive().get('spawned'), 'late-posix-spawn')
        spawned = events.wait('exec', 'late-posix-spawn')
        spawned_exit = events.wait('exit', 'late-posix-spawn')
        late_exit = events.wait('exit', 'late')
        require(spawned['trueExecutable'] and spawned['parentAuditToken'] == {
            'pid': late['process']['pid'], 'auditVersion': late['process']['auditVersion'],
        }, 'posix-spawn-lineage')
        require(same_instance(spawned['process'], spawned_exit['process'])
                and same_instance(late['process'], late_exit['process'])
                and spawned_exit['waitStatus'] == 0 and late_exit['waitStatus'] == 0,
                'descendant-exit-identity')
        pulse(events, 'after-family-exit')
        complete = True
    finally:
        fixture.stdin.close()
        fixture.stdout.close()
        if not complete:
            try:
                os.killpg(fixture.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
        fixture.wait(timeout=4)


def probe(result, exercise=exercise_family, total_limit=24 * 1024 * 1024):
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


def main():
    if platform.system() != 'Darwin' or any(
        os.environ.get(key) != value for key, value in CI_CONTEXT.items()
    ):
        return 2
    if sys.argv[1:] == ['--control']:
        control()
        return 2
    if sys.argv[1:]:
        return 2

    result = {
        'schemaVersion': 1,
        'kind': 'macos-eslogger-capability-observation',
        'releaseAcceptance': False,
        'sourceCommit': os.environ['GITHUB_SHA'],
        'runId': os.environ['GITHUB_RUN_ID'],
        'runAttempt': os.environ['GITHUB_RUN_ATTEMPT'],
        'arch': platform.machine(),
        'darwinKernelRelease': platform.release(),
    }
    try:
        probe(result)
        result['status'] = 'control-observed'
    except Refusal as problem:
        result['status'] = str(problem)
    except (OSError, ValueError, TypeError, AttributeError, KeyError, subprocess.SubprocessError):
        # An exception can contain process commands, JSON fragments, or paths.
        result['status'] = 'unsupported-observer-or-fixture-failure'

    path = Path(os.environ['RUNNER_TEMP']) / 'hub-macos-eslogger-capability.json'
    encoded = (json.dumps(result, separators=(',', ':')) + '\n').encode()
    require(len(encoded) <= 24 * 1024, 'capability-output-limit')
    with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), 'wb') as evidence:
        evidence.write(encoded)
    print(result['status'])
    return 0 if result['status'] == 'control-observed' else 1


if __name__ == '__main__':
    sys.exit(main())
