"""Standalone Linux diagnostic for inert executable/descendant custody, never attestation."""
import errno
import hashlib
import os
from pathlib import Path
import re
import select
import signal
import socket
import stat
import struct
import time

BRANCH = "refs/heads/ci/v060-verifier-native-custody-ipv4-empty-netlink-20261223"
PARENT = "25940ec4a53b9fc16b681b75ffb31ee156298476"
REPO = "brucerry/embedded-linux-diagnostic-hub"
FILE = "verifier-native-custody-fixture"
UID = os.getuid()
DIGEST = re.compile(r"[a-f0-9]{64}")
OID = re.compile(r"[a-f0-9]{40}")
NUMBER = re.compile(rb"(?:0|[1-9][0-9]{0,19})")
STREAMS = {"stdout": b"child-ready\nchild-return\n",
           "stderr": b"grandchild-ready\ngrandchild-return\n"}
started = False
retired = False
stop_requested = False
phase = "admission"
fds = set()


def mark_stop(_sig, _frame):
    global stop_requested
    stop_requested = True


def install_stop_handlers():
    # Restore waitable children even if the invoking shell inherited SIG_IGN.
    signal.signal(signal.SIGCHLD, signal.SIG_DFL)
    # Before any native acquisition. These callbacks never throw or send a signal.
    for kind in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP, signal.SIGQUIT):
        signal.signal(kind, mark_stop)


def need(ok):
    if not ok or stop_requested:
        raise ValueError("native custody refused")


def write_marker(line):
    data = (line + "\n").encode("ascii", errors="strict")
    if len(data) > 128:
        return False
    inherited = os.fstat(1)
    if not stat.S_ISFIFO(inherited.st_mode):
        return False
    # Reopen only the inherited stdout pipe, with an independent open file
    # description. Changing flags through dup() would alter the caller's pipe.
    fd = os.open("/proc/self/fd/1", os.O_WRONLY | os.O_NONBLOCK | os.O_CLOEXEC)
    try:
        selected = os.fstat(fd)
        if ((selected.st_dev, selected.st_ino, selected.st_mode) !=
                (inherited.st_dev, inherited.st_ino, inherited.st_mode)):
            return False
        # One pipe-atomic write, no wait and no retry. EPIPE/EAGAIN is not closure.
        return os.write(fd, data) == len(data)
    finally:
        os.close(fd)


def park_retaining_custody():
    # PID1 must never return here. Handled stop callbacks already cannot raise.
    # A local interruption of pause does not release the retained namespace.
    while True:
        try:
            signal.pause()
        except BaseException:
            continue


def refuse_with_custody():
    try:
        write_marker("HUB_INERT_NATIVE_VERIFIER_CUSTODY_REFUSED phase=" + phase +
                     " custody=retained")
    except BaseException:
        pass  # Output failure does not change unresolved process custody.
    finally:
        park_retaining_custody()


def mark_admission(label):
    global phase
    if not started and phase.startswith("admission"):
        phase = label


def own(fd):
    need(fd not in fds)
    fds.add(fd)
    return fd


def retire(fd):
    os.close(fd)
    fds.remove(fd)


def stamp(s):
    return (s.st_dev, s.st_ino, s.st_uid, s.st_gid, s.st_mode, s.st_nlink,
            s.st_size, s.st_mtime_ns, s.st_ctime_ns)


def read_small(path, bound, *, ipv4_route=False):
    if ipv4_route:
        mark_admission("admission-network-ipv4-route-open")
    fd = own(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC))
    if ipv4_route:
        mark_admission("admission-network-ipv4-route-read")
    result = bytearray()
    while len(result) <= bound:
        part = os.read(fd, min(4096, bound + 1 - len(result)))
        if not part:
            if ipv4_route:
                mark_admission("admission-network-ipv4-route-close")
            retire(fd)
            return bytes(result)
        result += part
    if ipv4_route:
        mark_admission("admission-network-ipv4-route-bound")
    need(False)


def parse_stat(pid, raw):
    pre = str(pid).encode() + b" ("
    need(len(raw) <= 8192 and raw.startswith(pre) and b") " in raw)
    fields = raw.rsplit(b") ", 1)[1].split()
    need(len(fields) >= 20 and fields[0] in (b"R", b"S", b"D", b"T", b"t", b"I", b"Z"))
    ppid, start = fields[1], fields[19]
    need(NUMBER.fullmatch(ppid) and NUMBER.fullmatch(start) and start != b"0")
    return pid, int(ppid), int(start), fields[0]


def proc(pid):
    root = Path("/proc") / str(pid)
    before = root.lstat()
    need(stat.S_ISDIR(before.st_mode) and before.st_uid == UID)
    row = parse_stat(pid, read_small(root / "stat", 8192))
    after = root.lstat()
    need((before.st_dev, before.st_ino, before.st_uid) ==
         (after.st_dev, after.st_ino, after.st_uid))
    return row


def pid_census():
    values = []
    with os.scandir("/proc") as directory:
        for row in directory:
            if re.fullmatch(r"[1-9][0-9]{0,9}", row.name):
                values.append(int(row.name))
                need(len(values) <= 3)
    return sorted(values)


def ns_tuple(p):
    s = os.stat(p)
    return s.st_dev, s.st_ino


# Linux UAPI: nlmsghdr, rtmsg/fib_rule_hdr, ifinfomsg and ifaddrmsg.
NL_HEADER = struct.Struct("=IHHII")
NL_I32 = struct.Struct("=i")
NL_U32 = struct.Struct("=I")
NL_ATTR = struct.Struct("=HH")
NL_ROUTE = struct.Struct("=8BI")
NL_LINK = struct.Struct("=BBHiII")
NL_ADDR = struct.Struct("=4BI")
NL_REQUEST_DUMP = 0x301
NL_MULTI = 0x2
NL_DUMP_FILTERED = 0x20
NL_DONE = 3
SOL_NETLINK_UAPI = 270
NETLINK_GET_STRICT_CHK_UAPI = 12
RTM_NEWLINK, RTM_GETLINK = 16, 18
RTM_GETADDR, RTM_GETROUTE = 22, 26
RTM_NEWRULE, RTM_GETRULE = 32, 34
RT_TABLE_MAIN = 254
ARPHRD_LOOPBACK = 772
IFF_UP, IFF_LOOPBACK = 0x1, 0x8


def aligned4(length):
    return (length + 3) & ~3


def netlink_attributes(raw, limit):
    attributes = {}
    offset = 0
    while offset < len(raw):
        need(len(attributes) < limit and len(raw) - offset >= NL_ATTR.size)
        length, kind = NL_ATTR.unpack_from(raw, offset)
        next_offset = offset + aligned4(length)
        need(NL_ATTR.size <= length and next_offset <= len(raw))
        key = kind & 0x3fff
        end = offset + length
        need(key != 0 and key not in attributes and not any(raw[end:next_offset]))
        attributes[key] = (kind, raw[offset + NL_ATTR.size:end])
        offset = next_offset
    return attributes


def netlink_datagram(raw, sequence, port):
    offset = 0
    while offset < len(raw):
        need(len(raw) - offset >= NL_HEADER.size)
        length, kind, flags, seq, dst = NL_HEADER.unpack_from(raw, offset)
        next_offset = offset + aligned4(length)
        need(NL_HEADER.size <= length and next_offset <= len(raw) and
             seq == sequence and dst == port)
        end = offset + length
        need(not any(raw[end:next_offset]))
        yield kind, flags, raw[offset + NL_HEADER.size:end], next_offset == len(raw)
        offset = next_offset


def no_pending_netlink(poller):
    need(not poller.poll(0))


def netlink_dump(connection, poller, deadline, sequence, port, opcode, request,
                 reply_kind=None, max_rows=0, missing_main=False):
    # Exactly one request, to the kernel only; no ACK/EXT_ACK or resubscription.
    no_pending_netlink(poller)
    frame = NL_HEADER.pack(NL_HEADER.size + len(request), opcode, NL_REQUEST_DUMP,
                           sequence, port) + request
    need(time.monotonic() < deadline)
    need(connection.sendto(frame, (0, 0)) == len(frame))
    replies = []
    seen_bytes = 0
    for _ in range(8):
        remaining = deadline - time.monotonic()
        need(remaining > 0)
        need(poller.poll(max(1, int(remaining * 1000))) ==
             [(connection.fileno(), select.POLLIN)])
        raw, ancillary, receive_flags, sender = connection.recvmsg(16384, 0)
        seen_bytes += len(raw)
        need(sender == (0, 0) and not ancillary and receive_flags == 0 and
             0 < len(raw) <= 16384 and seen_bytes <= 65536 and time.monotonic() < deadline)
        for kind, flags, payload, last in netlink_datagram(raw, sequence, port):
            if kind == NL_DONE:
                done_flags = NL_MULTI | (NL_DUMP_FILTERED if missing_main else 0)
                expected = -errno.ENOENT if missing_main else 0
                need(last and flags == done_flags and len(payload) == NL_I32.size and
                     NL_I32.unpack(payload)[0] == expected)
                no_pending_netlink(poller)
                return replies
            # Exact reply type/count. In a zero dump any record is a refusal,
            # including nonforwarding routes, not a record to skip or redact.
            need(kind == reply_kind and flags == NL_MULTI and len(replies) < max_rows)
            replies.append(payload)
    need(False)


def expect_only_down_loopback(rows):
    need(len(rows) == 1 and len(rows[0]) >= NL_LINK.size)
    family, pad, link_type, ifindex, flags, change = NL_LINK.unpack_from(rows[0])
    need(family == socket.AF_UNSPEC and pad == 0 and link_type == ARPHRD_LOOPBACK and
         ifindex == 1 and flags & IFF_LOOPBACK and not flags & IFF_UP and change == 0)
    attrs = netlink_attributes(rows[0][NL_LINK.size:], 96)
    # IFLA_IFNAME=3; reject linked, enslaved, virtual kind, or netns-target topology.
    need(attrs.get(3) == (3, b"lo\0") and not {5, 10, 18, 37, 46} & attrs.keys())


def expect_ipv4_default_rules(rows):
    # Linux fib_default_rules_init and fib_nl_fill_rule: local, main, default.
    expected = ((255, 0), (254, 32766), (253, 32767))
    need(len(rows) == len(expected))
    for raw, (table, priority) in zip(rows, expected):
        need(len(raw) >= NL_ROUTE.size)
        # fib_rule_hdr: family, dst/src lengths, tos, table, reserved, action, flags.
        need(NL_ROUTE.unpack_from(raw) == (socket.AF_INET, 0, 0, 0, table, 0, 0, 1, 0))
        attrs = netlink_attributes(raw[NL_ROUTE.size:], 4)
        required = {15: (15, NL_U32.pack(table)),             # FRA_TABLE
                    14: (14, NL_U32.pack(0xffffffff)),       # FRA_SUPPRESS_PREFIXLEN=-1
                    21: (21, b"\x02")}                      # FRA_PROTOCOL=RTPROT_KERNEL
        if priority:
            required[6] = (6, NL_U32.pack(priority))          # FRA_PRIORITY
        need(attrs == required)


def prove_empty_ipv4(ns):
    # No socket is opened outside the pinned, sole PID1 and network namespace.
    # All observations are read-only NETLINK_ROUTE queries, never IP traffic.
    mark_admission("admission-network-ipv4-proof-namespace")
    ns.member(1)
    need(os.getpid() == 1 and proc(1)[:3] == ns.init[:3] and pid_census() == [1])
    mark_admission("admission-network-ipv4-proof-socket")
    deadline = time.monotonic() + 2.0
    connection = socket.socket(socket.AF_NETLINK,
                               socket.SOCK_RAW | socket.SOCK_CLOEXEC | socket.SOCK_NONBLOCK,
                               socket.NETLINK_ROUTE)
    fd = connection.fileno()
    registered = False
    try:
        own(fd)
        registered = True
        need(not os.get_inheritable(fd) and not connection.getblocking())
        connection.bind((0, 0))
        port, groups = connection.getsockname()
        need(0 < port <= 0xffffffff and groups == 0)
        connection.setsockopt(SOL_NETLINK_UAPI, NETLINK_GET_STRICT_CHK_UAPI, 1)
        need(connection.getsockopt(SOL_NETLINK_UAPI, NETLINK_GET_STRICT_CHK_UAPI) == 1)
        poller = select.poll()
        poller.register(fd, select.POLLIN)
        link = NL_LINK.pack(socket.AF_UNSPEC, 0, 0, 0, 0, 0)
        addr = NL_ADDR.pack(socket.AF_INET, 0, 0, 0, 0)
        all_v4 = NL_ROUTE.pack(socket.AF_INET, 0, 0, 0, 0, 0, 0, 0, 0)
        main_v4 = NL_ROUTE.pack(socket.AF_INET, 0, 0, 0, RT_TABLE_MAIN, 0, 0, 0, 0)
        # No target namespace, interface, route selector, or other request attrs.
        mark_admission("admission-network-ipv4-proof-link")
        expect_only_down_loopback(netlink_dump(connection, poller, deadline, 1, port,
                                               RTM_GETLINK, link, RTM_NEWLINK, 1))
        mark_admission("admission-network-ipv4-proof-address")
        netlink_dump(connection, poller, deadline, 2, port, RTM_GETADDR, addr)
        mark_admission("admission-network-ipv4-proof-rules")
        expect_ipv4_default_rules(netlink_dump(connection, poller, deadline, 3, port,
                                               RTM_GETRULE, all_v4, RTM_NEWRULE, 3))
        mark_admission("admission-network-ipv4-proof-main")
        # Linux inet_dump_fib table lookup produces DONE/-ENOENT for the exact
        # strict AF_INET MAIN dump; ordinary ERROR is not this positive proof.
        netlink_dump(connection, poller, deadline, 4, port, RTM_GETROUTE, main_v4,
                     missing_main=True)
        mark_admission("admission-network-ipv4-proof-all")
        netlink_dump(connection, poller, deadline, 5, port, RTM_GETROUTE, all_v4)
    finally:
        try:
            connection.close()
        except OSError:
            mark_admission("admission-network-ipv4-proof-close")
            raise
        else:
            if registered:
                fds.remove(fd)
    mark_admission("admission-network-ipv4-proof-readback")
    ns.member(1)
    need(os.getpid() == 1 and proc(1)[:3] == ns.init[:3] and pid_census() == [1] and
         time.monotonic() < deadline)


class Namespaces:
    def __init__(self):
        mark_admission("admission-private-init")
        need(os.getpid() == 1 and os.getppid() == 0)
        self.values = {}
        self.ipv4_observations = set()
        for role in ("pid", "net"):
            mark_admission("admission-namespace-" + role)
            host = os.environ["HUB_CUSTODY_OUTER_" + role.upper()]
            selected = os.environ["HUB_CUSTODY_INNER_" + role.upper()]
            grammar = re.compile(role + r":\[[1-9][0-9]{0,19}\]")
            node = "/proc/self/ns/" + role
            need(grammar.fullmatch(host) and grammar.fullmatch(selected) and host != selected)
            need(os.readlink(node) == selected)
            fd = own(os.open(node, os.O_RDONLY | os.O_CLOEXEC))
            identity = ns_tuple(fd)
            need(identity[1] == int(selected[len(role) + 2:-1]))
            self.values[role] = (fd, identity)
        mark_admission("admission-init-identity")
        self.init = proc(1)
        need(self.init[1] == 0 and self.init[3] != b"Z")
        self.verify()

    def member(self, pid):
        for role, (fd, expected) in self.values.items():
            need(ns_tuple(f"/proc/{pid}/ns/{role}") == expected == ns_tuple(fd))

    def verify(self):
        mark_admission("admission-init-membership")
        self.member(1)
        mark_admission("admission-init-readback")
        need(proc(1)[:3] == self.init[:3])
        self.traffic()

    def traffic(self):
        mark_admission("admission-network-interfaces")
        devices = read_small("/proc/net/dev", 8192).splitlines()[2:]
        need([row.split(b":", 1)[0].strip() for row in devices] == [b"lo"])
        route_bytes = read_small("/proc/net/route", 8192, ipv4_route=True)
        if route_bytes == b"":
            prove_empty_ipv4(self)
            self.ipv4_observations.add("netlink-empty")
        else:
            routes = route_bytes.splitlines()
            mark_admission("admission-network-ipv4-route-rows")
            if len(routes) > 1:
                mark_admission("admission-network-ipv4-route-rows-multiple")
            need(len(routes) == 1)
            mark_admission("admission-network-ipv4-route-header")
            need(routes[0].split()[:4] == [b"Iface", b"Destination", b"Gateway", b"Flags"])
            self.ipv4_observations.add("proc-header")
        zero, loop = b"0" * 32, b"0" * 31 + b"1"
        mark_admission("admission-network-ipv6-addresses")
        local_v6 = read_small("/proc/net/if_inet6", 8192).splitlines()
        need(len(local_v6) <= 1)
        for line in local_v6:
            parts = line.split()
            need(len(parts) == 6 and parts[0] == loop and parts[2:4] == [b"80", b"10"]
                 and parts[5] == b"lo")
        mark_admission("admission-network-ipv6-routes")
        for line in read_small("/proc/net/ipv6_route", 8192).splitlines():
            parts = line.split()
            need(len(parts) == 10 and parts[2:5] == [zero, b"00", zero] and parts[9] == b"lo")
            need((parts[:2] == [loop, b"80"] and parts[8] == b"80200001") or
                 (parts[:2] == [zero, b"00"] and parts[8] == b"00200200"))


class Executable:
    def __init__(self):
        mark_admission("admission-fixture-root")
        self.root = Path(os.environ["HUB_CUSTODY_PRIVATE_ROOT"])
        runner = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
        need(self.root.parent == runner and self.root.resolve(strict=True) == self.root)
        s = self.root.lstat()
        need(stat.S_ISDIR(s.st_mode) and s.st_uid == UID and stat.S_IMODE(s.st_mode) == 0o700)
        self.root_identity = (s.st_dev, s.st_ino, s.st_uid, s.st_mode)
        self.named = self.root / FILE
        mark_admission("admission-fixture-file")
        observed = self.named.lstat()
        need(stat.S_ISREG(observed.st_mode) and observed.st_uid == UID and observed.st_nlink == 1
             and stat.S_IMODE(observed.st_mode) == 0o500 and 64 <= observed.st_size <= 2 * 1024**2)
        self.pin = stamp(observed)
        mark_admission("admission-fixture-descriptor")
        self.fd = own(os.open(self.named, os.O_RDONLY | os.O_NOFOLLOW |
                             os.O_NONBLOCK | os.O_CLOEXEC))
        self.sha = os.environ["HUB_CUSTODY_EXE_SHA256"]
        need(DIGEST.fullmatch(self.sha))
        self.check(digest=True)

    def check(self, *, digest=False):
        mark_admission("admission-fixture-readback")
        root = self.root.lstat()
        need((root.st_dev, root.st_ino, root.st_uid, root.st_mode) == self.root_identity and
             self.root.resolve(strict=True) == self.root and
             stamp(self.named.lstat()) == self.pin == stamp(os.fstat(self.fd)))
        if digest:
            mark_admission("admission-fixture-elf")
            header = os.pread(self.fd, 64, 0)
            need(len(header) == 64 and header[:7] == b"\x7fELF\x02\x01\x01" and
                 header[16:20] == b"\x02\x00\x3e\x00")  # x86-64 ELF64 ET_EXEC
            mark_admission("admission-fixture-digest")
            h, index = hashlib.sha256(), 0
            while index < self.pin[6]:
                part = os.pread(self.fd, min(65536, self.pin[6] - index), index)
                need(bool(part))
                h.update(part)
                index += len(part)
            need(not os.pread(self.fd, 1, index) and h.hexdigest() == self.sha)
            self.check()

    def process(self, row, ns):
        pid = row[0]
        ns.member(pid)
        exe = f"/proc/{pid}/exe"
        need(os.readlink(exe) == str(self.named) and stamp(os.stat(exe)) == self.pin)
        self.check()
        current = proc(pid)
        need(current[:3] == row[:3] and current[3] != b"Z")


def terminal_mask(mask):
    if not mask:
        return False
    need(mask & select.POLLIN and not mask & ~(select.POLLIN | select.POLLHUP))
    return True


def poll_mask(fd, timeout=0):
    watcher = select.poll()
    watcher.register(fd, select.POLLIN)
    events = watcher.poll(timeout)
    if not events:
        return 0
    need(len(events) == 1 and events[0][0] == fd)
    return events[0][1]


def bind_pid(row, exe, ns):
    fd = own(os.pidfd_open(row[0], 0))
    exe.process(row, ns)
    need(not terminal_mask(poll_mask(fd)))
    return fd


def validate_stream(name, value):
    need(len(value) <= 128 and STREAMS[name].startswith(value))


class Inert:
    def __init__(self, executable):
        global started
        self.f = {}
        child_in, direct_ctl = [own(fd) for fd in os.pipe2(os.O_CLOEXEC)]
        grand_in, grand_ctl = [own(fd) for fd in os.pipe2(os.O_CLOEXEC)]
        self.control = {b"A": direct_ctl, b"B": grand_ctl}
        self.f["stdout"], child_out = [own(fd) for fd in os.pipe2(os.O_CLOEXEC)]
        self.f["stderr"], child_err = [own(fd) for fd in os.pipe2(os.O_CLOEXEC)]
        need(min(child_in, child_out, child_err, grand_in, executable.fd) > 3)
        for fd in self.f.values():
            os.set_blocking(fd, False)
        self.eof = set()
        self.data = {name: bytearray() for name in self.f}
        # Trusted exclusive runner directory, not kernel-sealed or OS-immutable bytes.
        executable.check(digest=True)
        need(not stop_requested)
        # Acquisition begins before the only fork. A later refusal cannot let PID1 exit.
        started = True
        self.child = os.fork()
        if self.child == 0:
            try:
                for descriptor, target in ((child_in, 0), (child_out, 1),
                                           (child_err, 2), (grand_in, 3)):
                    os.dup2(descriptor, target, inheritable=True)
                need(stamp(os.fstat(executable.fd)) == executable.pin)
                os.execve(executable.fd, [FILE], {"LANG": "C"})
            except BaseException:
                os._exit(111)
        need(self.child > 1)
        for fd in (child_in, child_out, child_err, grand_in):
            retire(fd)
        self.ordinal = 0

    def advance(self, value):
        need((self.ordinal, value) in ((0, b"A"), (1, b"B")))
        need(os.write(self.control[value], value) == 1)
        self.ordinal += 1
        retire(self.control[value])

    def read(self):
        for name, fd in self.f.items():
            if name in self.eof:
                continue
            mask = poll_mask(fd)
            need(not mask & ~(select.POLLIN | select.POLLHUP))
            if mask:
                while True:
                    try:
                        data = os.read(fd, 129 - len(self.data[name]))
                    except BlockingIOError:
                        break
                    if not data:
                        self.eof.add(name)
                        break
                    self.data[name] += data
                    validate_stream(name, self.data[name])

    def wait(self, deadline, condition):
        while time.monotonic() < deadline:
            need(not stop_requested)
            self.read()
            if condition():
                need(time.monotonic() < deadline)
                return
            time.sleep(0.020)
        need(False)


def wait_owned(fd, expected, retain_status):
    flags = os.WEXITED | os.WNOHANG | (os.WNOWAIT if retain_status else 0)
    result = os.waitid(os.P_PIDFD, fd, flags)
    need(result is not None and result.si_pid == expected and result.si_uid == UID and
         result.si_code == os.CLD_EXITED and result.si_status == 0)


def only_init(ns):
    for i in range(2):
        if i:
            time.sleep(0.075)
        ns.verify()
        mark_admission("admission-sole-init-census")
        need(pid_census() == [1])


def main():
    global phase, retired
    mark_admission("admission-platform")
    need(os.uname().sysname == "Linux" and os.uname().machine == "x86_64")
    mark_admission("admission-uid")
    need(UID > 0 and os.geteuid() == UID)
    mark_admission("admission-native-api")
    need(os.execve in os.supports_fd and hasattr(os, "pidfd_open") and hasattr(os, "P_PIDFD"))
    os.umask(0o077)
    env = os.environ
    mark_admission("admission-runner")
    need(env["GITHUB_ACTIONS"] == "true" and env["RUNNER_ENVIRONMENT"] == "github-hosted")
    mark_admission("admission-job-ref")
    need(env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_REF"] == BRANCH and
         env["GITHUB_RUN_ATTEMPT"] == "1")
    mark_admission("admission-source")
    need(OID.fullmatch(env["GITHUB_SHA"]) and env["GITHUB_SHA"] == env["GITHUB_WORKFLOW_SHA"] and
         env["HUB_CUSTODY_PARENT"] == PARENT)
    # No ambient inheritable descriptor may reach the isolated process.
    mark_admission("admission-descriptors")
    for name in os.listdir("/proc/self/fd"):
        fd = int(name)
        if fd > 2:
            try:
                need(not os.get_inheritable(fd))
            except OSError as error:
                need(error.errno == 9)  # the enumerator's now-closed descriptor
    ns = Namespaces()
    exe = Executable()
    only_init(ns)
    work = time.monotonic() + 30.0
    close = work + 5.0
    phase = "fixture-start"
    inert = Inert(exe)
    inert.wait(work, lambda: inert.data["stdout"] == b"child-ready\n" and
               inert.data["stderr"] == b"grandchild-ready\n" and not inert.eof)
    phase = "live-three"
    active = pid_census()
    need(len(active) == 3 and active[:1] == [1] and inert.child in active)
    grandchild = next(pid for pid in active if pid not in (1, inert.child))
    child_row, grand_row = proc(inert.child), proc(grandchild)
    need(child_row[1] == 1 and grand_row[1] == inert.child)
    child_fd, grand_fd = bind_pid(child_row, exe, ns), bind_pid(grand_row, exe, ns)
    need(pid_census() == active and time.monotonic() < work)
    phase = "direct-exit-adoption"
    inert.advance(b"A")
    inert.wait(work, lambda: terminal_mask(poll_mask(child_fd)) and "stdout" in inert.eof)
    need(inert.data["stdout"] == STREAMS["stdout"] and
         inert.data["stderr"] == b"grandchild-ready\n" and inert.eof == {"stdout"})
    # Linux has now reparented the still-live, still-gated grandchild.
    # A different process at the same numeric PID cannot satisfy the retained pidfd and birth.
    need(not terminal_mask(poll_mask(grand_fd)))
    adopted = proc(grandchild)
    need(adopted[1] == 1 and adopted[2] == grand_row[2] and adopted[3] != b"Z")
    exe.process(adopted, ns)
    need(pid_census() == active)
    wait_owned(child_fd, inert.child, True)
    wait_owned(child_fd, inert.child, False)
    need(not os.path.lexists(f"/proc/{inert.child}") and
         pid_census() == [1, grandchild] and time.monotonic() < work)
    phase = "normal-adopted-exit"
    inert.advance(b"B")
    inert.wait(close, lambda: terminal_mask(poll_mask(grand_fd)) and
               inert.eof == {"stdout", "stderr"})
    need(inert.ordinal == 2 and all(inert.data[key] == value for key, value in STREAMS.items()))
    need(pid_census() == [1, grandchild])
    wait_owned(grand_fd, grandchild, True)
    wait_owned(grand_fd, grandchild, False)
    phase = "terminal-census"
    only_init(ns)
    need(terminal_mask(poll_mask(child_fd)) and terminal_mask(poll_mask(grand_fd)) and
         time.monotonic() < close)
    exe.check(digest=True)
    need(time.monotonic() < close)
    for fd in [*inert.f.values(), grand_fd, child_fd, exe.fd,
               *(fd for fd, _ in ns.values.values())]:
        retire(fd)
    need(not fds)
    retired = True
    ipv4_method = "mixed" if len(ns.ipv4_observations) == 2 else next(iter(ns.ipv4_observations))
    need(write_marker("HUB_INERT_NATIVE_IPV4_OBSERVED method=" + ipv4_method))
    need(write_marker("HUB_INERT_NATIVE_VERIFIER_CUSTODY_DIAGNOSTIC releaseAcceptance=false"))


if __name__ == "__main__":
    try:
        mark_admission("admission-signal-handlers")
        install_stop_handlers()
        main()
    except BaseException:
        if started and not retired:
            # Separate disposable-runner containment may end this observer; no
            # exception, signal handler, output failure or retry releases custody.
            refuse_with_custody()
        try:
            write_marker("HUB_INERT_NATIVE_VERIFIER_CUSTODY_REFUSED phase=" + phase +
                         " custody=" + ("retired" if retired else "not-started"))
        except BaseException:
            pass
        raise SystemExit(1) from None
