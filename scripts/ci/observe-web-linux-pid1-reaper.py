"""Private Linux PID namespace init. Wait only: never send a signal or kill a process."""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import time

MAX_PIDS = 512
ENGINES = ('chromium', 'firefox', 'webkit')
COMM_LIMIT = 8192
READ_LIMIT = 1024 * 1024
NS_LIMIT_SECONDS = 15


def require(ok):
    if not ok:
        raise RuntimeError('PID1 witness incomplete')


def pids():
    values = sorted(int(name) for name in os.listdir('/proc')
                    if re.fullmatch(r'[1-9][0-9]{0,9}', name))
    require(0 < len(values) <= MAX_PIDS)
    return values


def identity(pid):
    with open(f'/proc/{pid}/stat', 'rb') as f:
        raw = f.read(COMM_LIMIT + 1)
    require(len(raw) <= COMM_LIMIT and raw.startswith(f'{pid} ('.encode()))
    pos = raw.rfind(b') ')
    require(pos >= 3)
    fields = raw[pos + 2:].split()
    require(len(fields) >= 20 and re.fullmatch(rb'[1-9][0-9]{0,19}', fields[19]))
    return {'pid': pid, 'startTicks': fields[19].decode('ascii'), 'parent': int(fields[1])}


def observe_namespace(argv, *, evidence_seconds=NS_LIMIT_SECONDS):
    # The only production caller is PID 1 in a fresh non-root Linux PID namespace.
    require(sys.platform == 'linux' and os.getpid() == 1 and os.getuid() > 0)
    namespace = os.readlink('/proc/self/ns/pid')
    m = re.fullmatch(r'pid:\[([1-9][0-9]{0,19})\]', namespace)
    require(m is not None and namespace == os.readlink('/proc/1/ns/pid'))
    init = identity(1)
    require(init['parent'] == 0)

    def self_only():
        require(identity(1) == init and os.readlink('/proc/1/ns/pid') == namespace)
        return pids() == [1]

    require(self_only())
    time.sleep(.075)
    require(self_only())
    worker = os.fork()
    if worker == 0:
        try:
            os.execv(argv[0], argv)
        except BaseException:
            os._exit(127)
    worker_seen = None
    # If exec/child already finished, preserve the unknown or exited direct status and refuse.
    try:
        worker_seen = identity(worker)
    except (OSError, RuntimeError):
        pass
    invalid = worker_seen is None or worker_seen['parent'] != 1
    worker_status = None
    reaped = {'ordinary': 0, 'nonzero': 0, 'signalled': 0}
    closing_deadline = None
    deadline_missed = False
    empty = 0
    while True:
        for _ in range(MAX_PIDS):
            try:
                pid, status = os.waitpid(-1, os.WNOHANG)
            except ChildProcessError:
                break
            if pid == 0:
                break
            if pid == worker and worker_status is None:
                worker_status = status
                closing_deadline = time.monotonic() + evidence_seconds
            elif os.WIFEXITED(status):
                reaped['ordinary' if os.WEXITSTATUS(status) == 0 else 'nonzero'] += 1
            else:
                reaped['signalled'] += 1
        if worker_status is not None:
            if time.monotonic() >= closing_deadline and not deadline_missed:
                deadline_missed = True
                print('WEB_PID1_RETIREMENT=deadline-without-two-empty-observations', file=sys.stderr, flush=True)
            try:
                is_empty = self_only()
            except (OSError, RuntimeError):
                invalid = True
                is_empty = False
            if is_empty:
                empty += 1
                if empty == 2:
                    require(not deadline_missed and not invalid)
                    require(os.WIFEXITED(worker_status) and os.WEXITSTATUS(worker_status) == 0)
                    require(reaped['signalled'] == 0 and reaped['nonzero'] == 0)
                    return {'namespaceInit': {'pid': 1, 'startTicks': init['startTicks'],
                                              'namespaceInode': m[1]},
                            'directObserver': {'pid': worker, 'startTicks': worker_seen['startTicks'],
                                               'exitCode': 0, 'signal': None},
                            'baselinePids': [[1], [1]], 'postClosePids': [[1], [1]],
                            'adoptedReaped': reaped}
            else:
                empty = 0
        # An overdue observation never emits a witness. Continue wait-only until naturally empty;
        # returning from PID 1 with remaining processes would kill them via namespace teardown.
        time.sleep(.075 if empty else .01)


def retained(file):
    require(file.is_absolute() and file.resolve(strict=True) == file)
    fd = os.open(file, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        pre = os.fstat(fd)
        require(stat.S_ISREG(pre.st_mode) and pre.st_nlink == 1 and pre.st_uid == os.getuid()
                and 0 < pre.st_size <= READ_LIMIT)
        with os.fdopen(os.dup(fd), 'rb') as src:
            raw = src.read(READ_LIMIT + 1)
        def ident(s):
            return (s.st_dev, s.st_ino, s.st_nlink, s.st_mode, s.st_uid, s.st_size,
                    s.st_mtime_ns, s.st_ctime_ns)
        require(len(raw) == pre.st_size and ident(pre) == ident(os.fstat(fd)) ==
                ident(file.lstat()))
    finally:
        os.close(fd)
    return raw, {'name': file.name, 'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()}


def check_private_loopback():
    import ipaddress
    import subprocess
    require(os.getpid() == 1 and os.getuid() == os.geteuid() == int(os.environ['RUNNER_UID']) > 0
            and os.getgid() == os.getegid() == int(os.environ['RUNNER_GID']) > 0)
    net = os.readlink('/proc/self/ns/net')
    require(net == os.environ['CONFIGURED_NET_NS'] and net != os.environ['HOST_NET_NS'])
    with open('/proc/self/status', encoding='ascii') as status:
        observed = dict(row.split(':', 1) for row in status if ':' in row)
    for cap in ('CapInh', 'CapPrm', 'CapEff', 'CapAmb'):
        require(int(observed[cap].strip(), 16) == 0)

    def ip(*args):
        return json.loads(subprocess.check_output(['/usr/sbin/ip', *args], timeout=2,
                                                  stderr=subprocess.DEVNULL))

    interfaces = ip('-j', 'address', 'show')
    require(len(interfaces) == 1)
    lo, = interfaces
    require(lo['ifname'] == 'lo' and 'LOOPBACK' in lo['flags'] and 'UP' in lo['flags'])
    addresses = [ipaddress.ip_address(row['local']) for row in lo['addr_info']]
    require(all(addr.is_loopback for addr in addresses) and ipaddress.ip_address('127.0.0.1') in addresses)
    for family in ('-4', '-6'):
        for route in ip('-j', family, 'route', 'show', 'table', 'all'):
            require(route.get('dev') == 'lo' and 'gateway' not in route
                    and ipaddress.ip_network(route['dst'], strict=False).is_loopback)


def main():
    require(len(sys.argv) == 4)
    node, engine, selection = sys.argv[1:]
    root = Path.cwd()
    require(Path(node).is_absolute() and Path(node).resolve(strict=True) == Path(node))
    require(engine in ENGINES)
    require(re.fullmatch(r'validation/(?:[A-Za-z0-9][A-Za-z0-9_-]{0,99}/)?web-startup-selection\.json', selection))
    child_script = str(root / 'scripts/ci/observe-final-web-linux-retirement.mjs')
    paired = os.environ.get('HUB_WEB_GATEWAY_PAIR') == '1'
    if paired:
        require(engine == 'chromium' and os.environ.get('GITHUB_REF') ==
                'refs/heads/ci/v060-web-gateway-https-short-tmp-20261222')
        check_private_loopback()
    args = [node, '--import', 'tsx'] if paired else [node]
    witness = observe_namespace([*args, child_script, engine, selection, '--pid1-reaper-child'])
    if paired:
        check_private_loopback()
    output = root / Path(selection).parent
    require(output.resolve(strict=True) == output)
    _, startup = retained(output / (engine + '-startup.json'))
    direct_raw, direct = retained(output / (engine + '-direct-browser.json'))
    d = json.loads(direct_raw)
    require(d['schemaVersion'] == 2 and d['scope'] == 'direct-browser-only-awaiting-pid1-proof'
            and d['engine'] == engine and d['releaseAcceptance'] is False and d['postClosePids'] is None)
    require(d['startupSHA256'] == startup['sha256'])
    require(d['namespaceObserver'] == {
        'pid': witness['directObserver']['pid'], 'startTicks': witness['directObserver']['startTicks'],
        'namespaceInode': witness['namespaceInit']['namespaceInode'],
        'reaperStartTicks': witness['namespaceInit']['startTicks']})
    require(d['directBrowser']['parent'] == witness['directObserver']['pid'])
    require(d['directBrowser']['exit'] == d['directBrowser']['close'] == {'code': 0, 'signal': None})
    require(d['sdk'] == dict.fromkeys(('pageClosed', 'contextClosed', 'browserDisconnected', 'serverClosed'), True))
    result = {'schemaVersion': 1, 'kind': 'web-linux-pid1-wait-only-retirement/v1',
              'engine': engine, 'startup': startup, 'directBrowser': direct,
              **witness, 'releaseAcceptance': False}
    if paired:
        pair_raw, pair_record = retained(output / 'chromium-web-gateway-pair.json')
        pair = json.loads(pair_raw)
        require(pair['kind'] == 'canonical-web-gateway-stock-local-ssh-single-browser-diagnostic/v1'
                and pair['releaseAcceptance'] is False and pair['startupSHA256'] == startup['sha256']
                and pair['gatewayNormalDirectClose'] is True
                and pair['gatewayObservedStatus'] == [200, 401, 403]
                and pair['isolatedHttpsBoundary']['closeCallbacks'] == 1
                and pair['isolatedHttpsBoundary']['sockets'] == pair['isolatedHttpsBoundary']['handlers'] == 0
                and pair['isolatedHttpsBoundary']['rejected'] == 0)
        result['pairedGatewayDiagnostic'] = pair_record
        result['privateLoopbackBeforeAfter'] = True
    dest = output / (engine + ('-paired-namespace-retirement.json' if paired
                               else '-namespace-retirement.json'))
    with open(dest, 'x', encoding='utf8') as f:
        f.write(json.dumps(result, separators=(',', ':'), ensure_ascii=False) + '\n')
        f.flush()
        os.fsync(f.fileno())
    print('WEB_PID1_RETIREMENT=normal-observer-exit-two-self-only-snapshots-unqualified')


if __name__ == '__main__':
    try:
        main()
    except (OSError, RuntimeError, AssertionError, KeyError, ValueError):
        print('WEB_PID1_RETIREMENT=bounded-witness-refused', file=sys.stderr)
        sys.exit(1)
