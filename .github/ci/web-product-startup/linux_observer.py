"""Observe already-owned Chromium processes. This module never launches them."""
import hashlib
import os
import re
import stat

from renderer_proof import need, number

INT = re.compile(r"0|[1-9][0-9]{0,18}")
SWITCH = re.compile(r"--[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}")
STATUS = {'Pid', 'NSpid', 'Seccomp', 'Seccomp_filters', 'NoNewPrivs', 'CapEff'}


def read(fd, name, cap):
    with os.fdopen(os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd), 'rb') as stream:
        need(stat.S_ISREG(os.fstat(stream.fileno()).st_mode), 'unexpected procfs entry type')
        b = stream.read(cap + 1)
    need(0 < len(b) <= cap, 'missing or oversized procfs evidence')
    return b


def uint(x):
    need(INT.fullmatch(x) is not None, 'bad procfs integer')
    return int(x)


def identity(raw):
    fields = raw.decode('ascii').rsplit(') ', 1)[1].split()
    need(len(fields) >= 20 and fields[0] not in ('Z', 'X'), 'process is no longer live')
    return uint(fields[1]), uint(fields[19])


def observe(pid, group, with_flags=False, expected_sha=None):
    need(number(pid, 2), 'invalid PID')
    fd = os.open(f'/proc/{pid}', os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        prior = identity(read(fd, 'stat', 4096))
        need(read(fd, 'cgroup', 4096) == ('0::' + group + '\n').encode('ascii'), 'foreign cgroup')
        found = {}
        for line in read(fd, 'status', 16384).decode('ascii').splitlines():
            key, sep, value = line.partition(':')
            if sep and key in STATUS:
                need(key not in found, 'duplicate process field')
                found[key] = value.strip()
        need(found.keys() == STATUS and uint(found['Pid']) == pid and found['NoNewPrivs'] in ('0','1'),
             'missing or inconsistent process evidence')
        observed = dict(pid=pid, start=prior[1], nsPids=list(map(uint,found['NSpid'].split())),
                        seccomp=uint(found['Seccomp']), filters=uint(found['Seccomp_filters']),
                        noNewPrivs=found['NoNewPrivs']=='1', effectiveCaps=found['CapEff'])
        flags = []
        if with_flags:
            argv = read(fd,'cmdline',65535).rstrip(b'\0').split(b'\0')[1:]
            flags = [x.partition(b'=')[0].decode('utf-8', errors='strict') for x in argv if x.startswith(b'--')]
            need(all(SWITCH.fullmatch(x) for x in flags), 'unexpected launch switch')
            h = hashlib.sha256()
            # procfs's exe symlink is intentionally resolved through the pinned live process descriptor.
            with os.fdopen(os.open('exe',os.O_RDONLY,dir_fd=fd),'rb') as stream:
                st = os.fstat(stream.fileno())
                need(stat.S_ISREG(st.st_mode) and 0 < st.st_size <= 512*1024**2, 'unexpected executable')
                remaining = st.st_size
                while remaining:
                    chunk = stream.read(min(1024**2,remaining))
                    need(chunk, 'truncated executable')
                    h.update(chunk)
                    remaining -= len(chunk)
                after = os.fstat(stream.fileno())
                need(not stream.read(1) and (st.st_ino, st.st_dev, st.st_size, st.st_mtime_ns, st.st_ctime_ns) ==
                     (after.st_ino, after.st_dev, after.st_size, after.st_mtime_ns, after.st_ctime_ns),
                     'live executable changed')
            need(expected_sha is not None and h.hexdigest() == expected_sha, 'foreign live executable')
        need(identity(read(fd,'stat',4096)) == prior, 'PID was recycled or reparented')
        return observed, prior[0], flags
    finally:
        os.close(fd)


def renderer_sample(pids, browser_pid, group):
    need(type(pids) is list and 1 <= len(pids) <= 32 and all(number(x,2) for x in pids)
         and len(set(pids)) == len(pids) and browser_pid not in pids,'invalid CDP renderer identities')
    results=[]
    for pid in pids:
        observed,parent,_=observe(pid,group)
        seen={pid}
        for _ in range(16):
            if parent == browser_pid:
                break
            need(parent not in seen and parent > 1,'renderer ancestry mismatch')
            seen.add(parent)
            _,parent,_=observe(parent,group)
        else:
            raise ValueError('renderer ancestry exceeds bound')
        results.append(observed)
    return results
