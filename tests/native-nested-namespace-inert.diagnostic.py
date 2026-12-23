"""Inert hosted outer/nested namespace topology, no AppImage or release claim."""
import errno
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import select
import signal
import socket
import stat
import struct
import subprocess
import sys
import time

PARENT = "25940ec4a53b9fc16b681b75ffb31ee156298476"
BRANCH = "refs/heads/ci/v060-appimage-nested-namespace-inert-20261223"
PID = re.compile(rb"[1-9][0-9]{0,8}")
BIRTH = re.compile(rb"[1-9][0-9]{0,19}")
WINDOW = re.compile(rb"[1-9][0-9]{0,19}\n")
NETNS = re.compile(r"net:\[[1-9][0-9]{0,19}\]")
OID = re.compile(r"[0-9a-f]{40}")
DIGEST = re.compile(r"[0-9a-f]{64}")
FILE_FIELDS = ("st_dev", "st_ino", "st_uid", "st_mode", "st_nlink",
               "st_size", "st_mtime_ns", "st_ctime_ns")
UID = os.getuid()
phase = "admission"
escrow = []
native_started = False
native_retired = False


def park_native():
    # Keep all current child/descriptor references reachable. A progress sink
    # failure, including Ctrl-C while reporting, cannot unwind custody.
    try:
        signal.signal(signal.SIGINT, signal.SIG_IGN)
    finally:
        while True:
            try:
                signal.pause()
            except BaseException:
                pass


def retain(item):
    escrow.append(item)
    return item


def drop(item):
    escrow.remove(item)


def close_fd(fd):
    os.close(fd)
    drop(fd)


def need(ok):
    if not ok:
        raise ValueError("inert nested namespace refused")


def stamp(s, fields=FILE_FIELDS):
    return tuple(getattr(s, field) for field in fields)


def stable_file(file, maximum, retain=False):
    need(file.resolve(strict=True) == file)
    before = file.lstat()
    need(stat.S_ISREG(before.st_mode) and before.st_nlink == 1 and
         before.st_uid == UID and 0 < before.st_size <= maximum)
    fd = os.open(file, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    h = hashlib.sha256()
    body = bytearray()
    count = 0
    try:
        need(stamp(os.fstat(fd)) == stamp(before))
        while count < before.st_size:
            block = os.read(fd, min(65536, before.st_size - count))
            need(bool(block))
            count += len(block)
            h.update(block)
            if retain:
                body.extend(block)
        need(not os.read(fd, 1) and stamp(os.fstat(fd)) == stamp(before))
        need(stamp(file.lstat()) == stamp(before) and file.resolve(strict=True) == file)
    finally:
        os.close(fd)
    return {"name": file.name, "bytes": count, "sha256": h.hexdigest()}, bytes(body)


def private_dir(p):
    s = p.lstat()
    need(p.is_absolute() and p.resolve(strict=True) == p and
         stat.S_ISDIR(s.st_mode) and s.st_uid == UID and s.st_mode & 0o077 == 0)
    return (s.st_dev, s.st_ino)


def bounded_proc(file, maximum):
    fd = os.open(file, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    b = bytearray()
    try:
        while len(b) <= maximum:
            part = os.read(fd, min(4096, maximum + 1 - len(b)))
            if not part:
                return bytes(b)
            b.extend(part)
        need(False)
    finally:
        os.close(fd)


def ns_identity(ns):
    s = os.stat(ns)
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


def prove_empty_ipv4(net):
    # Read-only IPv4 proof in the exact pinned AppImage network namespace.
    # The existing supervisor is not private PID1: no exclusive-PID claim.
    global phase
    phase = "offline-ipv4-proof-namespace"
    pid = net.proc_pid
    need(proc_pid() == pid and os.getpid() == net.local_pid)
    net.member(pid)
    need(process(pid)[:4] == net.observer)
    phase = "offline-ipv4-proof-socket"
    deadline = time.monotonic() + 2.0
    connection = socket.socket(socket.AF_NETLINK,
                               socket.SOCK_RAW | socket.SOCK_CLOEXEC | socket.SOCK_NONBLOCK,
                               socket.NETLINK_ROUTE)
    # A fresh observer is retained before its numeric descriptor is examined.
    # A contradictory duplicate already has an owner; never close it a second time.
    need(not any(item is connection for item in escrow))
    retain(connection)
    try:
        fd = connection.fileno()
        need(fd > 2 and fd not in escrow)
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
        phase = "offline-ipv4-proof-link"
        expect_only_down_loopback(netlink_dump(connection, poller, deadline, 1, port,
                                               RTM_GETLINK, link, RTM_NEWLINK, 1))
        phase = "offline-ipv4-proof-address"
        netlink_dump(connection, poller, deadline, 2, port, RTM_GETADDR, addr)
        phase = "offline-ipv4-proof-rules"
        expect_ipv4_default_rules(netlink_dump(connection, poller, deadline, 3, port,
                                               RTM_GETRULE, all_v4, RTM_NEWRULE, 3))
        phase = "offline-ipv4-proof-main"
        netlink_dump(connection, poller, deadline, 4, port, RTM_GETROUTE, main_v4,
                     missing_main=True)
        phase = "offline-ipv4-proof-all"
        netlink_dump(connection, poller, deadline, 5, port, RTM_GETROUTE, all_v4)
    finally:
        try:
            connection.close()
        except OSError:
            phase = "offline-ipv4-proof-close"
            raise
        else:
            drop(connection)
    phase = "offline-ipv4-proof-readback"
    net.member(pid)
    need(proc_pid() == pid and os.getpid() == net.local_pid and process(pid)[:4] == net.observer and
         time.monotonic() < deadline)


class Offline:
    def __init__(self, host, expected):
        name = "/proc/self/ns/net"
        need(NETNS.fullmatch(host) and NETNS.fullmatch(expected) and host != expected)
        need(os.readlink(name) == expected)
        self.fd = retain(os.open(name, os.O_RDONLY | os.O_CLOEXEC))
        self.identity = ns_identity(self.fd)
        need(self.identity[1] == int(expected[5:-1]))
        self.proc_pid = proc_pid()
        self.local_pid = os.getpid()
        self.member(self.proc_pid)
        self.observer = process(self.proc_pid)[:4]

    def member(self, pid):
        need(ns_identity(f"/proc/{pid}/ns/net") == self.identity ==
             ns_identity(self.fd))

    def verify(self):
        global phase
        current_phase = phase
        need(proc_pid() == self.proc_pid and os.getpid() == self.local_pid)
        self.member(self.proc_pid)
        devices = bounded_proc("/proc/net/dev", 8192).splitlines()[2:]
        need([row.split(b":", 1)[0].strip() for row in devices] == [b"lo"])
        # This lane deliberately leaves lo down before any app action. No fallback
        # to a raised interface, header-only route check or alternate namespace.
        phase = "offline-ipv4-proc-empty"
        need(bounded_proc("/proc/net/route", 8192) == b"")
        prove_empty_ipv4(self)
        phase = "offline-ipv6"
        self.ipv6()
        phase = current_phase

    @staticmethod
    def ipv6():
        zero, loop = b"0" * 32, b"0" * 31 + b"1"
        addresses = bounded_proc("/proc/net/if_inet6", 8192).splitlines()
        need(len(addresses) <= 1)
        for line in addresses:
            val = line.split()
            need(len(val) == 6 and val[0] == loop and val[2:4] == [b"80", b"10"]
                 and val[5] == b"lo")
        for line in bounded_proc("/proc/net/ipv6_route", 8192).splitlines():
            val = line.split()
            need(len(val) == 10 and val[2:5] == [zero, b"00", zero] and val[9] == b"lo")
            need(re.fullmatch(rb"[0-9a-f]{8}", val[8]))
            flags = int(val[8], 16)
            local = val[0:2] == [loop, b"80"] and flags == 0x80200001
            unreachable = val[0:2] == [zero, b"00"] and flags == 0x00200200
            need(local or unreachable)


def process(pid):
    p = Path("/proc") / str(pid)
    before = p.lstat()
    need(stat.S_ISDIR(before.st_mode) and before.st_uid == UID)

    def parse():
        b = bounded_proc(p / "stat", 8192)
        need(b.startswith(str(pid).encode() + b" (") and b") " in b)
        v = b.rsplit(b") ", 1)[1].split()
        need(len(v) >= 20 and v[0] not in (b"Z", b"X", b"x") and BIRTH.fullmatch(v[19]))
        return int(v[1]), v[19]

    identity = parse()
    exe = os.readlink(p / "exe")
    argv = bounded_proc(p / "cmdline", 32768).split(b"\0")
    need(parse() == identity and stamp(p.lstat(), FILE_FIELDS[:3]) ==
         stamp(before, FILE_FIELDS[:3]))
    return (pid, identity[0], identity[1], exe, argv)


def pid_custody(row, net, wrapper=False):
    fd = retain(os.pidfd_open(row[0], 0))
    net.member(row[0])
    end = 3 if wrapper else 4
    need(process(row[0])[:end] == row[:end] and not exited(fd))
    return fd


def exited(fd):
    poller = select.poll()
    poller.register(fd, select.POLLIN)
    events = poller.poll(0)
    if not events:
        return False
    need(len(events) == 1 and events[0][0] == fd)
    mask = events[0][1]
    need(mask & select.POLLIN and not mask & ~(select.POLLIN | select.POLLHUP))
    return True



NS_GET_USERNS = 0xb701
NS_GET_PARENT = 0xb702
KINDS = ("user", "pid", "net", "mnt")


def proc_pid():
    value = os.readlink("/proc/self")
    need(PID.fullmatch(value.encode("ascii")))
    return int(value)


def ns_path(pid, kind):
    need(kind in KINDS)
    return f"/proc/{pid}/ns/{kind}"


def opened_ns(pid, kind):
    path = ns_path(pid, kind)
    before = ns_identity(path)
    fd = retain(os.open(path, os.O_RDONLY | os.O_CLOEXEC))
    need(fd > 2 and not os.get_inheritable(fd) and ns_identity(fd) == before == ns_identity(path))
    return fd


def relation(fd, op, wanted):
    need(op in (NS_GET_USERNS, NS_GET_PARENT))
    result = retain(fcntl.ioctl(fd, op))
    need(result > 2 and not os.get_inheritable(result) and ns_identity(result) == ns_identity(wanted))
    close_fd(result)


def stable_ns(pid, group):
    need(all(ns_identity(fd) == ns_identity(ns_path(pid, k)) for k, fd in group.items()))


def nspids(pid):
    raw = bounded_proc(f"/proc/{pid}/status", 16384)
    rows = re.findall(rb"^NSpid:[ \t]+([0-9 \t]+)$", raw, re.M)
    need(len(rows) == 1)
    values = rows[0].split()
    need(1 <= len(values) <= 32 and all(PID.fullmatch(x) for x in values))
    result = tuple(map(int, values))
    need(result[0] == pid)
    return result


def id_map(pid, field, ident):
    need(field in ("uid_map", "gid_map") and ident > 0)
    raw = bounded_proc(f"/proc/{pid}/{field}", 1024)
    entries = raw.splitlines()
    need(len(entries) == 1 and entries[0].split() ==
         [str(ident).encode(), str(ident).encode(), b"1"])


def ordinary_caps(pid):
    raw = bounded_proc(f"/proc/{pid}/status", 16384)
    for key in (b"CapInh", b"CapPrm", b"CapEff", b"CapAmb"):
        fields = re.findall(rb"^" + key + rb":[ \t]+([0-9a-f]{16})$", raw, re.M)
        need(fields == [b"0000000000000000"])


def maps(pid):
    id_map(pid, "uid_map", UID)
    id_map(pid, "gid_map", os.getgid())
    need(bounded_proc(f"/proc/{pid}/setgroups", 64) == b"deny\n")


def child_of(pid):
    raw = bounded_proc(f"/proc/{pid}/task/{pid}/children", 64)
    rows = raw.split()
    need(len(rows) == 1 and PID.fullmatch(rows[0]))
    return int(rows[0])


def held_helper(helper, expected):
    before = helper.lstat()
    need(helper.resolve(strict=True) == helper and stat.S_ISREG(before.st_mode) and
         before.st_uid == UID and before.st_nlink == 1 and
         stat.S_IMODE(before.st_mode) == 0o700 and 0 < before.st_size <= 4 * 1024**2)
    fd = retain(os.open(helper, os.O_RDONLY | os.O_CLOEXEC | os.O_NOFOLLOW | os.O_NONBLOCK))
    need(stamp(os.fstat(fd)) == stamp(before))
    h = hashlib.sha256()
    offset = 0
    while offset < before.st_size:
        chunk = os.pread(fd, min(65536, before.st_size - offset), offset)
        need(bool(chunk))
        h.update(chunk)
        offset += len(chunk)
    need(not os.pread(fd, 1, offset) and h.hexdigest() == expected and
         stamp(os.fstat(fd)) == stamp(helper.lstat()) == stamp(before) and
         helper.resolve(strict=True) == helper)
    return fd, stamp(before)


def inner():
    global native_started, native_retired
    native_started = True
    need(UID > 0 and os.geteuid() == UID and os.getgid() > 0 and os.getegid() == os.getgid())
    pid = proc_pid()
    need(os.getpid() == 1 and os.getppid() == 0 and pid != 1 and nspids(pid)[-1] == 1)
    maps(pid)
    ordinary_caps(pid)
    expected = os.readlink("/proc/self/ns/net")
    net = Offline(os.environ["HUB_NESTED_OUTER_NET"], expected)
    net.verify()
    need(os.write(1, b"ready\n") == 6)
    # Parent controls normal retirement only after independent custody proof.
    need(os.read(0, 1) == b"R" and os.read(0, 1) == b"")
    net.verify()
    maps(pid)
    ordinary_caps(pid)
    need(proc_pid() == pid and os.getpid() == 1 and nspids(pid)[-1] == 1)
    close_fd(net.fd)
    need(not escrow)
    native_retired = True


def outer():
    global native_started, native_retired
    need(os.uname().sysname == "Linux" and os.uname().machine == "x86_64")
    need(UID > 0 and os.geteuid() == UID and os.getgid() > 0 and os.getegid() == os.getgid())
    need(os.environ["GITHUB_ACTIONS"] == "true" and os.environ["RUNNER_ENVIRONMENT"] == "github-hosted")
    need(os.environ["GITHUB_REPOSITORY"] == "brucerry/embedded-linux-diagnostic-hub" and
         os.environ["GITHUB_REF"] == BRANCH and os.environ["GITHUB_RUN_ATTEMPT"] == "1")
    need(OID.fullmatch(os.environ["GITHUB_SHA"]) and
         os.environ["GITHUB_SHA"] == os.environ["GITHUB_WORKFLOW_SHA"])
    os.umask(0o077)
    pid = proc_pid()
    need(pid == os.getpid())
    outer_ids = nspids(pid)
    need(outer_ids == (pid,))
    maps(pid)
    ordinary_caps(pid)
    net = Offline(os.environ["HUB_NESTED_HOST_NET"], os.environ["HUB_NESTED_OUTER_NET"])
    net.verify()
    own = {k: opened_ns(pid, k) for k in KINDS}
    need(ns_identity(own["net"]) == net.identity)
    stable_ns(pid, own)
    root = Path(os.environ["HUB_NESTED_ROOT"])
    root_id = private_dir(root)
    need(root.parent == Path(os.environ["RUNNER_TEMP"]).resolve(strict=True))
    helper = root / "nested-clone"
    script = Path(__file__).resolve(strict=True)
    need(script == Path.cwd().resolve(strict=True) / "tests/native-nested-namespace-inert.diagnostic.py")
    source = stable_file(script, 65536)[0]
    need(source["sha256"] == os.environ["HUB_NESTED_SOURCE_SHA256"])
    helper_sha = os.environ["HUB_NESTED_HELPER_SHA256"]
    need(DIGEST.fullmatch(helper_sha))
    helper_fd, helper_identity = held_helper(helper, helper_sha)
    env = {"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8",
           "HUB_NESTED_OUTER_NET": os.environ["HUB_NESTED_OUTER_NET"]}
    native_started = True
    wrapper = retain(subprocess.Popen([f"/proc/self/fd/{helper_fd}", str(script), str(helper_fd)],
                    env=env, cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                    stderr=subprocess.DEVNULL, close_fds=True, pass_fds=(helper_fd,)))
    wr = process(wrapper.pid)
    need(wr[1] == pid and stamp(os.stat(f"/proc/{wrapper.pid}/exe")) == helper_identity)
    wrfd = pid_custody(wr, net)
    poll = select.poll()
    poll.register(wrapper.stdout.fileno(), select.POLLIN)
    need(poll.poll(7000) == [(wrapper.stdout.fileno(), select.POLLIN)])
    need(os.read(wrapper.stdout.fileno(), 7) == b"ready\n")
    ipid = child_of(wrapper.pid)
    ir = process(ipid)
    need(ir[1] == wrapper.pid and not exited(wrfd) and wrapper.poll() is None)
    ifd = retain(os.pidfd_open(ipid, 0))
    need(not exited(ifd) and process(ipid)[:4] == ir[:4])
    inner_ns = {k: opened_ns(ipid, k) for k in KINDS}
    wrapper_ns = {k: opened_ns(wrapper.pid, k) for k in KINDS}
    need(all(ns_identity(wrapper_ns[k]) == ns_identity(own[k]) for k in KINDS))
    need(ns_identity(inner_ns["mnt"]) == ns_identity(own["mnt"]))
    need(all(ns_identity(inner_ns[k]) != ns_identity(own[k]) for k in ("pid", "user", "net")))
    relation(inner_ns["user"], NS_GET_PARENT, own["user"])
    relation(inner_ns["pid"], NS_GET_PARENT, own["pid"])
    relation(inner_ns["net"], NS_GET_USERNS, inner_ns["user"])
    relation(inner_ns["pid"], NS_GET_USERNS, inner_ns["user"])
    maps(ipid)
    ordinary_caps(wrapper.pid)
    ordinary_caps(ipid)
    need(nspids(wrapper.pid)[-1] == wrapper.pid and nspids(ipid) == (ipid, 1))
    stable_ns(pid, own)
    stable_ns(wrapper.pid, wrapper_ns)
    stable_ns(ipid, inner_ns)
    need(process(wrapper.pid)[:4] == wr[:4] and process(ipid)[:4] == ir[:4] and
         child_of(wrapper.pid) == ipid and not exited(ifd) and not exited(wrfd))
    net.verify()
    need(wrapper.stdin.write(b"R") == 1)
    wrapper.stdin.close()
    need(wrapper.wait(timeout=8) == 0 and exited(wrfd) and exited(ifd))
    need(os.read(wrapper.stdout.fileno(), 1) == b"")
    wrapper.stdout.close()
    for group in (inner_ns, wrapper_ns, own):
        for fd in group.values():
            close_fd(fd)
    close_fd(ifd)
    close_fd(wrfd)
    need(stamp(os.fstat(helper_fd)) == stamp(helper.lstat()) == helper_identity)
    close_fd(helper_fd)
    drop(wrapper)
    need(private_dir(root) == root_id and stable_file(script, 65536)[0] == source)
    net.verify()
    close_fd(net.fd)
    need(not escrow)
    native_retired = True


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--inner"]:
            inner()
        else:
            need(not sys.argv[1:])
            outer()
    except (Exception, KeyboardInterrupt):
        if native_started and not native_retired:
            park_native()
        raise SystemExit(1) from None
