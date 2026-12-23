"""Two directly launched, isolated AppImage opens. Diagnostic only; never kill an app."""
import errno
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

NAME = "Diagnostic-Hub-linux-x64.AppImage"
PARENT = "25940ec4a53b9fc16b681b75ffb31ee156298476"
BRANCH = "refs/heads/ci/v060-appimage-offline-reopen-checkpoints-20261223"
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


# Finite checkpoint telemetry is not acceptance. Never block or retry a
# progress write; a closed/unavailable reader cannot authorize an action.
CHECKPOINTS = frozenset((
    "host-proof-complete", "private-network-verified", "named-inputs-bound",
    "host-xvfb-bound", "xvfb-start-request", "xvfb-popen-returned", "xvfb-owned",
    "xvfb-socket-verified", "keeper-start-request", "keeper-ready",
    "first-launch-request", "first-wrapper-owned", "first-probe-request",
    "first-window-owned", "first-runtime-bound", "first-close-request",
    "first-close-ack", "first-retired", "second-launch-request",
    "second-wrapper-owned", "second-probe-request", "second-window-owned",
    "second-runtime-bound", "second-close-request", "second-close-ack",
    "second-retired", "display-retire-request", "keeper-release-request",
    "keeper-retired", "xvfb-retired", "namespace-closed",
))
checkpoint_sent = set()


def write_finite(fd, line):
    # Reopen only an already-existing pipe via its fixed self descriptor.
    # Unlike dup or set_blocking on inherited stdout/stderr, this acquires
    # an independent open file description without changing shared flags.
    if fd not in (1, 2) or not re.fullmatch(r"[A-Z0-9_a-z =-]{1,127}", line):
        return False
    data = (line + "\n").encode("ascii")
    try:
        before = os.fstat(fd)
        if not stat.S_ISFIFO(before.st_mode) or before.st_ino <= 0:
            return False
        probe = os.open("/proc/self/fd/" + str(fd),
                        os.O_WRONLY | os.O_NONBLOCK | os.O_CLOEXEC)
        try:
            sink = os.fstat(probe)
            current = os.fstat(fd)
            key = (before.st_dev, before.st_ino)
            if (not stat.S_ISFIFO(sink.st_mode) or not stat.S_ISFIFO(current.st_mode)
                    or (sink.st_dev, sink.st_ino) != key
                    or (current.st_dev, current.st_ino) != key
                    or os.get_blocking(probe) or os.get_inheritable(probe)):
                return False
            return os.write(probe, data) == len(data)
        finally:
            os.close(probe)
    except (OSError, ValueError):
        return False


def checkpoint(stage, fd=1):
    if stage not in CHECKPOINTS or stage in checkpoint_sent:
        return
    checkpoint_sent.add(stage)
    write_finite(fd, "HUB_APPIMAGE_OFFLINE_CHECKPOINT stage=" + stage)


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
        raise ValueError("offline AppImage observation refused")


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
    pid = os.getpid()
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
    need(os.getpid() == pid and process(pid)[:4] == net.observer and
         time.monotonic() < deadline)


class Offline:
    def __init__(self, host, expected):
        name = "/proc/self/ns/net"
        need(NETNS.fullmatch(host) and NETNS.fullmatch(expected) and host != expected)
        need(os.readlink(name) == expected)
        self.fd = retain(os.open(name, os.O_RDONLY | os.O_CLOEXEC))
        self.identity = ns_identity(self.fd)
        need(self.identity[1] == int(expected[5:-1]))
        self.member(os.getpid())
        self.observer = process(os.getpid())[:4]

    def member(self, pid):
        need(ns_identity(f"/proc/{pid}/ns/net") == self.identity ==
             ns_identity(self.fd))

    def verify(self):
        global phase
        current_phase = phase
        self.member(os.getpid())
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


def descendants(root):
    found = {}
    queue = [(root, None)]
    while queue:
        pid, parent = queue.pop()
        need(pid not in found and len(found) < 96)
        try:
            p = process(pid)
        except FileNotFoundError:
            if parent is None:
                raise
            continue
        need(parent is None or p[1] == parent)
        found[pid] = p
        tasks = Path(f"/proc/{pid}/task")
        tids = os.listdir(tasks)
        need(0 < len(tids) <= 128)
        for tid in tids:
            need(PID.fullmatch(tid.encode()))
            try:
                raw = bounded_proc(tasks / tid / "children", 8192)
            except FileNotFoundError:
                continue
            for child in raw.split():
                need(PID.fullmatch(child))
                queue.append((int(child), pid))
    return list(found.values())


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


def main_of(root, profile, image, net):
    wanted = b"--user-data-dir=" + os.fsencode(profile)
    choices = [p for p in descendants(root)
               if Path(p[3]).name == "diagnostic-hub" and p[4].count(wanted) == 1 and
               not any(a.startswith(b"--type=") for a in p[4])]
    if not choices:
        return None
    need(len(choices) == 1)
    p = choices[0]
    data = bounded_proc(f"/proc/{p[0]}/environ", 32768).split(b"\0")
    need([a[9:] for a in data if a.startswith(b"APPIMAGE=")] == [os.fsencode(image)])
    need(not any(a == b"--no-sandbox" or a.startswith(b"--no-sandbox=") for a in p[4]))
    need(not any(a.startswith(b"ELECTRON_DISABLE_SANDBOX=") for a in data))
    net.member(p[0])
    need(process(p[0])[:4] == p[:4])
    return p


def sandboxed_renderer(main, net):
    for p in descendants(main[0]):
        if p[0] == main[0] or b"--type=renderer" not in p[4]:
            continue
        status = bounded_proc(f"/proc/{p[0]}/status", 16384)
        if not re.search(rb"^NoNewPrivs:[ \t]+1$", status, re.M):
            continue
        if not re.search(rb"^Seccomp:[ \t]+2$", status, re.M):
            continue
        net.member(p[0])
        need(process(p[0])[:4] == p[:4])
        return p
    return None


def spawn_helper(helper, helper_pin, env, args, *, keeper=False):
    before = helper.lstat()
    need(stat.S_ISREG(before.st_mode) and before.st_uid == UID and
         before.st_nlink == 1 and before.st_mode & 0o100 and
         0 < before.st_size == helper_pin["bytes"] <= 4 * 1024**2)
    fd = retain(os.open(helper, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK))
    need(stamp(os.fstat(fd)) == stamp(before))
    h = hashlib.sha256()
    offset = 0
    while offset < before.st_size:
        chunk = os.read(fd, min(65536, before.st_size - offset))
        need(bool(chunk))
        h.update(chunk)
        offset += len(chunk)
    need(not os.read(fd, 1) and h.hexdigest() == helper_pin["sha256"])
    need(stamp(os.fstat(fd)) == stamp(before) == stamp(helper.lstat()))
    proc = retain(subprocess.Popen([f"/proc/self/fd/{fd}", *args], env=env,
                   stdin=subprocess.PIPE if keeper else subprocess.DEVNULL, pass_fds=(fd,),
                   stdout=subprocess.PIPE, stderr=subprocess.DEVNULL))
    return proc, fd, stamp(before)


def finish_helper(helper, handle):
    proc, fd, identity = handle
    need(proc.returncode == 0)
    need(stamp(os.fstat(fd)) == identity == stamp(helper.lstat()))
    close_fd(fd)
    drop(proc)


# Ownership is established in the original user namespace, then carried as
# a byte/object pin into the existing same-UID, private-network namespace.
# Linux user_namespaces(7): stat maps an unmapped host UID to overflowuid.
XVFB = Path("/usr/bin/Xvfb")
XUSERNS = re.compile(r"user:\[[1-9][0-9]{0,19}\]")
XMOUNTNS = re.compile(r"mnt:\[[1-9][0-9]{0,19}\]")
XVFB_FIELDS = tuple(field for field in FILE_FIELDS if field != "st_uid")


def uid_rows(raw):
    rows = raw.splitlines()
    need(1 <= len(rows) <= 8)
    result = []
    for row in rows:
        fields = row.split()
        need(len(fields) == 3 and all(re.fullmatch(rb"(?:0|[1-9][0-9]{0,9})", v) for v in fields))
        values = tuple(map(int, fields))
        a, b, count = values
        need(count > 0 and a + count <= 4294967295 and b + count <= 4294967295)
        result.append(values)
    return result


def overflow_uid(raw):
    need(re.fullmatch(rb"[1-9][0-9]{0,9}\n", raw))
    value = int(raw)
    need(0 < value < 4294967295 and value != UID)
    return value


def namespace_xvfb_context(host):
    global phase
    phase = "xvfb-namespace-identity"
    user = os.readlink("/proc/self/ns/user")
    mount = os.readlink("/proc/self/ns/mnt")
    network = os.readlink("/proc/self/ns/net")
    need(XUSERNS.fullmatch(user) and XMOUNTNS.fullmatch(mount) and NETNS.fullmatch(network))
    need(UID > 0 and os.getuid() == os.geteuid() == UID)
    phase = "xvfb-namespace-map"
    rows = uid_rows(bounded_proc("/proc/self/uid_map", 1024))
    # The fixed child mapping maps only the ordinary host UID; host UID 0
    # cannot be represented and must not be treated as a child-root owner.
    need(rows == ([(0, 0, 4294967295)] if host else [(UID, UID, 1)]))
    phase = "xvfb-namespace-overflow"
    over = overflow_uid(bounded_proc("/proc/sys/kernel/overflowuid", 64))
    return {"user": user, "mount": mount, "network": network, "uid": UID, "overflow": over}


def xvfb_ancestor_pin(owner):
    global phase
    phase = "xvfb-executable-canonical"
    need(XVFB.resolve(strict=True) == XVFB)
    result = []
    for parent in XVFB.parents:
        phase = "xvfb-executable-parent"
        item = parent.lstat()
        need(parent.resolve(strict=True) == parent and stat.S_ISDIR(item.st_mode) and
             item.st_uid == owner and not item.st_mode & 0o022)
        result.append([item.st_dev, item.st_ino, item.st_mode])
    return result


def xvfb_file_pin(item, owner):
    global phase
    phase = "xvfb-executable-type"
    need(stat.S_ISREG(item.st_mode) and item.st_nlink == 1)
    phase = "xvfb-executable-owner"
    need(item.st_uid == owner)
    phase = "xvfb-executable-mode"
    need(item.st_mode & 0o100 and not item.st_mode & 0o7022)
    phase = "xvfb-executable-size"
    need(0 < item.st_size <= 16 * 1024**2)
    return list(stamp(item, XVFB_FIELDS))


def xvfb_read_pin(fd, owner, expected=None):
    global phase
    parents = xvfb_ancestor_pin(owner)
    named = xvfb_file_pin(XVFB.lstat(), owner)
    held = xvfb_file_pin(os.fstat(fd), owner)
    phase = "xvfb-executable-object"
    need(named == held)
    if expected is not None:
        need(expected["parents"] == parents and expected["file"] == held)
    phase = "xvfb-executable-elf"
    need(os.pread(fd, 4, 0) == b"\x7fELF")
    phase = "xvfb-executable-digest"
    h = hashlib.sha256()
    size = os.fstat(fd).st_size
    offset = 0
    while offset < size:
        data = os.pread(fd, min(65536, size - offset), offset)
        need(bool(data))
        h.update(data)
        offset += len(data)
    need(not os.pread(fd, 1, offset))
    end_parents = xvfb_ancestor_pin(owner)
    end_held = xvfb_file_pin(os.fstat(fd), owner)
    end_named = xvfb_file_pin(XVFB.lstat(), owner)
    phase = "xvfb-executable-readback"
    need(end_parents == parents and end_held == held == end_named)
    result = {"parents": parents, "file": held, "sha256": h.hexdigest()}
    if expected is not None:
        need(result == expected)
    return result


def xvfb_open_pin(owner, expected=None):
    global phase
    xvfb_ancestor_pin(owner)
    before = xvfb_file_pin(XVFB.lstat(), owner)
    phase = "xvfb-executable-open"
    fd = retain(os.open(XVFB, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC))
    try:
        result = xvfb_read_pin(fd, owner, expected)
        phase = "xvfb-executable-open-readback"
        need(result["file"] == before)
        return fd, result
    except BaseException:
        close_fd(fd)
        raise


def checked_xvfb_scope():
    need(os.uname().sysname == "Linux" and os.uname().machine == "x86_64")
    need(UID > 0 and os.geteuid() == UID)
    need(os.environ["GITHUB_ACTIONS"] == "true" and os.environ["RUNNER_ENVIRONMENT"] == "github-hosted")
    need(os.environ["GITHUB_REPOSITORY"] == "brucerry/embedded-linux-diagnostic-hub" and
         os.environ["GITHUB_REF"] == BRANCH and os.environ["GITHUB_RUN_ATTEMPT"] == "1")
    need(OID.fullmatch(os.environ["GITHUB_SHA"]) and
         os.environ["GITHUB_SHA"] == os.environ["GITHUB_WORKFLOW_SHA"] and
         BIRTH.fullmatch(os.environ["GITHUB_RUN_ID"].encode("ascii")))
    root = Path(os.environ["HUB_APPIMAGE_RUNTIME_SELECT"])
    private_dir(root)
    need(root.parent == Path(os.environ["RUNNER_TEMP"]).resolve(strict=True))
    return root


def host_xvfb_proof():
    global phase
    phase = "xvfb-host-admission"
    os.umask(0o077)
    root = checked_xvfb_scope()
    before = private_dir(root)
    context = namespace_xvfb_context(True)
    need(context["network"] == os.environ["HUB_APPIMAGE_OFFLINE_HOST_NETNS"])
    fd, identity = xvfb_open_pin(0)
    try:
        phase = "xvfb-host-proof"
        record = {"schema": 1, "source": os.environ["GITHUB_SHA"],
                  "run": os.environ["GITHUB_RUN_ID"], "attempt": "1",
                  "namespace": context, "root": list(before), "xvfb": identity}
        data = (json.dumps(record, sort_keys=True, separators=(",", ":")) + "\n").encode("ascii")
        need(len(data) <= 4096)
        proof = root / "host-xvfb.json"
        with proof.open("xb") as file:
            need(file.write(data) == len(data))
        need(stat.S_IMODE(proof.lstat().st_mode) == 0o600)
        digest, got = stable_file(proof, 4096, True)
        need(got == data and private_dir(root) == before and
             namespace_xvfb_context(True) == context and xvfb_read_pin(fd, 0, identity) == identity)
    finally:
        close_fd(fd)
    need(not escrow)
    # Captured by the exact workflow command substitution; no raw record.
    checkpoint("host-proof-complete", 2)
    print(digest["sha256"], flush=True)


def private_xvfb_proof():
    global phase
    phase = "xvfb-child-proof"
    root = checked_xvfb_scope()
    proof = root / "host-xvfb.json"
    need(stat.S_IMODE(proof.lstat().st_mode) == 0o600)
    raw_pin, raw = stable_file(proof, 4096, True)
    expected = os.environ["HUB_APPIMAGE_HOST_XVFB_PROOF_SHA256"]
    need(DIGEST.fullmatch(expected) and raw_pin["sha256"] == expected)
    record = parse(raw)
    need(type(record) is dict and set(record) == {"schema", "source", "run", "attempt",
         "namespace", "root", "xvfb"} and type(record["schema"]) is int and record["schema"] == 1)
    need((record["source"], record["run"], record["attempt"], record["root"]) ==
         (os.environ["GITHUB_SHA"], os.environ["GITHUB_RUN_ID"], "1", list(private_dir(root))))
    host = record["namespace"]
    need(type(host) is dict and set(host) == {"user", "mount", "network", "uid", "overflow"})
    child = namespace_xvfb_context(False)
    phase = "xvfb-namespace-correlation"
    need(XUSERNS.fullmatch(host["user"]) and host["user"] != child["user"] and
         host["mount"] == child["mount"] and host["uid"] == child["uid"] == UID and
         host["overflow"] == child["overflow"] and
         host["network"] == os.environ["HUB_APPIMAGE_OFFLINE_HOST_NETNS"] and
         child["network"] == os.environ["HUB_APPIMAGE_OFFLINE_EXPECTED_NETNS"] and
         host["network"] != child["network"])
    need(type(record["xvfb"]) is dict and set(record["xvfb"]) == {"parents", "file", "sha256"} and
         DIGEST.fullmatch(record["xvfb"]["sha256"]))
    fd, pin = xvfb_open_pin(child["overflow"], record["xvfb"])
    return fd, pin, child


class DisplayOwner:
    def __init__(self, fixture, env, helper, helper_pin, net, run_id):
        global native_started, phase
        self.net, self.helper, self.helper_pin = net, helper, helper_pin
        self.authority = fixture / "Xauthority"
        self.fixture = fixture
        phase = "display-fixture"
        self.fixture_id = private_dir(fixture)
        phase = "display-number"
        num = str(30000 + int(run_id) % 30000)
        self.env = {**env, "DISPLAY": f":{num}", "XAUTHORITY": str(self.authority)}
        self.socket = Path(f"/tmp/.X11-unix/X{num}")
        self.lock = Path(f"/tmp/.X{num}-lock")
        phase = "display-socket-absent"
        need(not os.path.lexists(self.socket))
        phase = "display-lock-absent"
        need(not os.path.lexists(self.lock))
        phase = "display-hostname"
        hostname = socket.gethostname().encode("ascii")
        need(re.fullmatch(rb"[a-zA-Z0-9_.-]{1,255}", hostname))
        phase = "display-authority-construct"
        fields = (hostname, num.encode("ascii"), b"MIT-MAGIC-COOKIE-1", os.urandom(16))
        phase = "display-authority-create"
        with self.authority.open("xb") as f:
            f.write(struct.pack("!H", 256) + b"".join(
                struct.pack("!H", len(field)) + field for field in fields))
        phase = "display-authority-readback"
        self.auth_pin = stable_file(self.authority, 16384)[0]
        phase = "display-authority-mode"
        auth = self.authority.lstat()
        need(stat.S_IMODE(auth.st_mode) == 0o600)
        self.auth_id = stamp(auth)
        phase = "display-host-xvfb-proof"
        self.xvfb_fd, self.xvfb_pin, self.xvfb_context = private_xvfb_proof()
        exe = XVFB
        phase = "display-prelaunch-net"
        net.verify()
        need(namespace_xvfb_context(False) == self.xvfb_context)
        xvfb_read_pin(self.xvfb_fd, self.xvfb_context["overflow"], self.xvfb_pin)
        phase = "display-start"
        checkpoint("host-xvfb-bound")
        checkpoint("xvfb-start-request")
        # No xvfb-run, shell exit trap, display PID signal or implicit process-group kill.
        native_started = True
        self.server = retain(subprocess.Popen(
            [str(exe), self.env["DISPLAY"], "-screen", "0", "1280x800x24",
             "-nolisten", "tcp", "-terminate", "-auth", str(self.authority)],
            env=env, cwd=fixture, stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True))
        checkpoint("xvfb-popen-returned")
        self.server_row = process(self.server.pid)
        need(self.server_row[1] == os.getpid() and self.server_row[3] ==
             str(exe.resolve(strict=True)))
        phase = "display-xvfb-loaded-object"
        need(xvfb_file_pin(os.stat(f"/proc/{self.server.pid}/exe"), self.xvfb_context["overflow"]) ==
             self.xvfb_pin["file"])
        phase = "display-start"
        self.server_fd = pid_custody(self.server_row, net)
        checkpoint("xvfb-owned")
        until = time.monotonic() + 10
        while time.monotonic() < until:
            need(not exited(self.server_fd))
            try:
                entry = self.socket.lstat()
            except FileNotFoundError:
                time.sleep(0.1)
                continue
            need(stat.S_ISSOCK(entry.st_mode) and entry.st_uid == UID)
            self.socket_id = stamp(entry, FILE_FIELDS[:4])
            break
        else:
            need(False)
        self.check()
        checkpoint("xvfb-socket-verified")
        checkpoint("keeper-start-request")
        self.keeper = spawn_helper(helper, helper_pin, self.env,
                                   ["hold", *self.arguments()], keeper=True)
        keeper = self.keeper[0]
        self.net.member(keeper.pid)
        p = select.poll()
        p.register(keeper.stdout.fileno(), select.POLLIN)
        received = p.poll(7000)
        need(received == [(keeper.stdout.fileno(), select.POLLIN)])
        need(os.read(keeper.stdout.fileno(), 7) == b"ready\n" and keeper.poll() is None)
        self.check()
        checkpoint("keeper-ready")

    def arguments(self):
        return [str(self.server.pid), *map(str, self.net.identity)]

    def check(self):
        global phase
        self.net.verify()
        self.net.member(self.server.pid)
        need(not exited(self.server_fd) and process(self.server.pid)[:4] == self.server_row[:4])
        previous_phase = phase
        need(namespace_xvfb_context(False) == self.xvfb_context)
        need(xvfb_ancestor_pin(self.xvfb_context["overflow"]) == self.xvfb_pin["parents"])
        need(xvfb_file_pin(os.fstat(self.xvfb_fd), self.xvfb_context["overflow"]) ==
             self.xvfb_pin["file"] == xvfb_file_pin(XVFB.lstat(), self.xvfb_context["overflow"]) ==
             xvfb_file_pin(os.stat(f"/proc/{self.server.pid}/exe"), self.xvfb_context["overflow"]))
        phase = previous_phase
        need(private_dir(self.fixture) == self.fixture_id)
        need(self.auth_id == stamp(self.authority.lstat()) and
             stable_file(self.authority, 16384)[0] == self.auth_pin)
        need(self.socket_id == stamp(self.socket.lstat(), FILE_FIELDS[:4]))
        if hasattr(self, "keeper"):
            self.net.member(self.keeper[0].pid)
            need(self.keeper[0].poll() is None)

    def observe(self, main, action, chosen=None):
        self.check()
        self.net.member(main[0])
        need(process(main[0])[:4] == main[:4])
        args = [action, str(main[0]), main[2].decode("ascii"), *self.arguments()]
        if chosen is not None:
            args.append(chosen.decode("ascii").strip())
        handle = spawn_helper(self.helper, self.helper_pin, self.env, args)
        observer, fd, identity = handle
        # An elapsed helper timeout or self-watchdog 124 is terminal. The supervisor
        # keeps its descriptor, child handle, keeper and AppImage process custody.
        output, _ = observer.communicate(timeout=6)
        if action == "probe" and observer.returncode == 1 and not output:
            need(stamp(os.fstat(fd)) == identity == stamp(self.helper.lstat()))
            close_fd(fd)
            drop(observer)
            return None
        finish_helper(self.helper, handle)
        need(WINDOW.fullmatch(output))
        return output

    def retire(self):
        global native_retired
        self.check()
        keeper = self.keeper[0]
        # All selected AppImage processes and helpers have finished before this method.
        checkpoint("keeper-release-request")
        need(keeper.stdin.write(b"R") == 1)
        keeper.stdin.close()
        need(keeper.wait(timeout=8) == 0)
        finish_helper(self.helper, self.keeper)
        keeper.stdout.close()
        checkpoint("keeper-retired")
        need(self.server.wait(timeout=12) == 0 and exited(self.server_fd))
        close_fd(self.server_fd)
        drop(self.server)
        need(namespace_xvfb_context(False) == self.xvfb_context)
        xvfb_read_pin(self.xvfb_fd, self.xvfb_context["overflow"], self.xvfb_pin)
        close_fd(self.xvfb_fd)
        need(not os.path.lexists(self.socket) and not os.path.lexists(self.lock))
        native_retired = True
        checkpoint("xvfb-retired")


def observe_once(image, archive_stamp, expected, profile, display, label):
    global phase
    need(label in ("first", "second"))
    phase = "offline-launch"
    net = display.net
    display.check()
    need(stamp(image.lstat()) == archive_stamp)
    checkpoint(label + "-launch-request")
    child = retain(subprocess.Popen([str(image), "--user-data-dir=" + str(profile)],
                    env=display.env, cwd=profile.parent, stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True))
    wrapper = process(child.pid)
    need(wrapper[1] == os.getpid())
    wrapperfd = pid_custody(wrapper, net, wrapper=True)
    checkpoint(label + "-wrapper-owned")
    phase = "window-owner-sandbox"
    until = time.monotonic() + 35
    selected = None
    while time.monotonic() < until:
        need(child.poll() is None and not exited(wrapperfd))
        net.member(child.pid)
        need(process(child.pid)[:3] == wrapper[:3])
        try:
            main = main_of(child.pid, profile, image, net)
        except FileNotFoundError:
            # Transient descendant before any observer or action is started.
            main = None
        if main is not None:
            checkpoint(label + "-probe-request")
            owned = display.observe(main, "probe")
            if owned is not None:
                renderer = sandboxed_renderer(main, net)
                if renderer is not None:
                    selected = main, renderer, owned
                    break
        time.sleep(0.25)
    need(selected is not None and time.monotonic() < until)
    main, renderer, owned = selected
    mainfd = pid_custody(main, net)
    renderfd = pid_custody(renderer, net)
    checkpoint(label + "-window-owned")
    phase = "runtime-members"
    elf = Path(main[3])
    need(elf.is_absolute() and elf.name == "diagnostic-hub")
    asar = elf.parent / "resources" / "app.asar"
    got = [stable_file(elf, 512 * 1024**2)[0], stable_file(asar, 512 * 1024**2)[0]]
    got[1]["name"] = "resources/app.asar"
    need(got == expected and stamp(image.lstat()) == archive_stamp)
    net.member(child.pid)
    net.member(renderer[0])
    need(main_of(child.pid, profile, image, net)[:4] == main[:4])
    need(process(renderer[0])[:4] == renderer[:4])
    need(not exited(wrapperfd) and not exited(mainfd) and not exited(renderfd))
    checkpoint(label + "-runtime-bound")
    phase = "ordinary-close"
    checkpoint(label + "-close-request")
    need(display.observe(main, "close", owned) == owned)
    checkpoint(label + "-close-ack")
    until = time.monotonic() + 20
    while time.monotonic() < until:
        code = child.poll()
        need(code is None or code == 0)
        if code == 0 and exited(wrapperfd) and exited(mainfd) and exited(renderfd):
            display.check()
            for fd in (wrapperfd, mainfd, renderfd):
                close_fd(fd)
            drop(child)
            checkpoint(label + "-retired")
            return (main[0], main[2])
        time.sleep(0.2)
    need(False)


def parse(raw):
    def unique(items):
        fields = dict(items)
        need(len(fields) == len(items))
        return fields
    def non_json(_):
        need(False)
    return json.loads(raw.decode("utf-8", errors="strict"), object_pairs_hook=unique,
                      parse_constant=non_json)


def main():
    global phase
    need(os.uname().sysname == "Linux" and os.uname().machine == "x86_64")
    need(UID > 0 and os.geteuid() == UID and hasattr(os, "pidfd_open"))
    os.umask(0o077)
    need(os.environ["GITHUB_ACTIONS"] == "true" and os.environ["RUNNER_ENVIRONMENT"] == "github-hosted")
    need(os.environ["GITHUB_REPOSITORY"] == "brucerry/embedded-linux-diagnostic-hub" and
         os.environ["GITHUB_REF"] == BRANCH and os.environ["GITHUB_RUN_ATTEMPT"] == "1")

    def git(ref):
        return subprocess.check_output(["/usr/bin/git", "rev-parse", ref],
                                       stderr=subprocess.DEVNULL, text=True, timeout=5).strip()

    commit, tree = git("HEAD"), git("HEAD^{tree}")
    need(OID.fullmatch(commit) and OID.fullmatch(tree))
    need(os.environ["GITHUB_SHA"] == commit == os.environ["GITHUB_WORKFLOW_SHA"] and
         git("HEAD^") == PARENT)
    root = Path(os.environ["HUB_APPIMAGE_RUNTIME_SELECT"])
    net = Offline(os.environ["HUB_APPIMAGE_OFFLINE_HOST_NETNS"],
                  os.environ["HUB_APPIMAGE_OFFLINE_EXPECTED_NETNS"])
    net.verify()
    checkpoint("private-network-verified")
    root_id = private_dir(root)
    runner_temp = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    need(root.parent == runner_temp)
    fixture = root / "offline"
    fixture.mkdir(mode=0o700)
    home, config, data, run, temporary, profile = (fixture / name for name in
                                                  ("home", "config", "data", "run", "tmp", "profile"))
    for p in (home, config, data, run, temporary, profile):
        p.mkdir(mode=0o700)
        private_dir(p)
    profile_id = private_dir(profile)
    seed = profile / "known-hosts.json"
    with seed.open("xb") as f:
        f.write(b'{"diagnostic.invalid:22":"offline-fixture-profile-marker"}\n')
    seed_pin = stable_file(seed, 1024)[0]

    phase = "named-inputs"
    release = Path.cwd().resolve(strict=True) / "release"
    image = release / NAME
    side = release / (NAME + ".sha256")
    build = release / "linux-build-info.json"
    static = root / "static-selection.json"
    helper = root / "offline-x11-owner"
    archive_stamp = stamp(image.lstat())
    archive = stable_file(image, 2 * 1024**3)[0]
    need(stamp(image.lstat()) == archive_stamp)
    side_pin, side_value = stable_file(side, 1024, True)
    build_pin, build_value = stable_file(build, 65536, True)
    static_pin, static_value = stable_file(static, 65536, True)
    helper_pin = stable_file(helper, 4 * 1024**2)[0]
    need(DIGEST.fullmatch(os.environ["HUB_APPIMAGE_OFFLINE_HELPER_SHA256"]) and
         helper_pin["sha256"] == os.environ["HUB_APPIMAGE_OFFLINE_HELPER_SHA256"])
    need(side_value == f"{archive['sha256']}  {NAME}\n".encode())
    b, s = parse(build_value), parse(static_value)
    need((b["version"], b["commit"], b["platform"], b["arch"], b["assets"][NAME]) ==
         ("0.6.0", commit, "linux", "x64", archive["sha256"]))
    need(BIRTH.fullmatch(os.environ["GITHUB_RUN_ID"].encode("ascii")) and
         type(s["schemaVersion"]) is int)
    need(set(s) == {"schemaVersion", "kind", "version", "sourceCommit", "sourceTree",
                    "runId", "runAttempt", "archive", "members"})
    need((s["schemaVersion"], s["kind"], s["version"], s["sourceCommit"], s["sourceTree"],
          s["runId"], s["runAttempt"], s["archive"]) ==
         (1, "appimage-static-extraction-selection", "0.6.0", commit, tree,
          os.environ["GITHUB_RUN_ID"], "1", archive))
    need([item["name"] for item in s["members"]] == ["diagnostic-hub", "resources/app.asar"])
    for item in s["members"]:
        need(set(item) == {"name", "bytes", "sha256"} and DIGEST.fullmatch(item["sha256"]) and
             type(item["bytes"]) is int and 0 < item["bytes"] <= 512 * 1024**2)
    env = {"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8", "HOME": str(home),
           "XDG_CONFIG_HOME": str(config), "XDG_DATA_HOME": str(data),
           "XDG_RUNTIME_DIR": str(run), "TMPDIR": str(temporary),
           "APPIMAGE_EXTRACT_AND_RUN": "1"}
    checkpoint("named-inputs-bound")
    phase = "display-start"
    display = DisplayOwner(fixture, env, helper, helper_pin, net,
                           os.environ["GITHUB_RUN_ID"])
    first = observe_once(image, archive_stamp, s["members"], profile, display, "first")
    phase = "reopen-baseline"
    need(stable_file(image, 2 * 1024**3)[0] == archive and private_dir(profile) == profile_id)
    need(stable_file(seed, 1024)[0] == seed_pin)
    second = observe_once(image, archive_stamp, s["members"], profile, display, "second")
    phase = "offline-reopen-readback"
    need(first != second and private_dir(root) == root_id and private_dir(profile) == profile_id)
    need(stable_file(seed, 1024)[0] == seed_pin)
    for file, maximum, expected in ((image, 2 * 1024**3, archive), (side, 1024, side_pin),
                                    (build, 65536, build_pin), (static, 65536, static_pin)):
        need(stable_file(file, maximum)[0] == expected)
    need(stamp(image.lstat()) == archive_stamp)
    phase = "display-retirement"
    checkpoint("display-retire-request")
    display.retire()
    phase = "namespace-closure"
    net.verify()
    close_fd(net.fd)
    need(not escrow)
    checkpoint("namespace-closed")
    print("HUB_APPIMAGE_OFFLINE_NETWORK_OBSERVED method=down-loopback-netlink-empty", flush=True)
    print("HUB_APPIMAGE_OFFLINE_REOPEN_DIAGNOSTIC releaseAcceptance=false", flush=True)


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--host-xvfb-proof"]:
            host_xvfb_proof()
        else:
            need(not sys.argv[1:])
            main()
    except (Exception, KeyboardInterrupt):
        custody = "retired" if native_retired else "retained" if native_started else "not-started"
        fd = 2 if sys.argv[1:] == ["--host-xvfb-proof"] else 1
        try:
            write_finite(fd, "HUB_APPIMAGE_OFFLINE_REOPEN_REFUSED phase=" + phase +
                         " custody=" + custody)
        finally:
            if native_started and not native_retired:
                # Retain custody even when the diagnostic sink fails/interruption occurs.
                # Only disposable CI disposal ends this uncertainty, not closure.
                park_native()
        raise SystemExit(1) from None
