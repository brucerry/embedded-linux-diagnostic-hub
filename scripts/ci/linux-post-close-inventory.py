"""Read-only retirement observation in disposable runner's private PID namespace."""
import errno
import os
import pathlib
import stat
import sys
import time

def ids():
    values = sorted(int(p) for p in os.listdir('/proc') if p.isdecimal())
    assert len(values) <= 4096
    return values

def sample(pid):
    with open(f'/proc/{pid}/stat', 'rb') as handle:
        data = handle.read(4097)
    assert len(data) <= 4096 and data.startswith(str(pid).encode() + b' (')
    fields = data[data.rfind(b') ') + 2:].split()
    assert len(fields) >= 20
    return fields[0], fields[19]

def inventory(root):
    before = ids()
    counts = dict(active=0, crashpad=0, other_active=0, inaccessible=0, raced=0, unknown=0)
    for pid in before:
        location = f'/proc/{pid}'
        try:
            own = os.lstat(location)
            if own.st_uid != os.getuid():
                continue
            assert stat.S_ISDIR(own.st_mode)
            first = sample(pid)
            if first[0] in (b'Z', b'X'):
                continue
            executable = os.readlink(location + '/exe')
            last = sample(pid)
            end = os.lstat(location)
            if first[1] != last[1] or (own.st_dev, own.st_ino) != (end.st_dev, end.st_ino):
                counts['raced'] += 1
                continue
            if executable == str(root) or executable.startswith(str(root) + '/'):
                counts['active'] += 1
                if pathlib.PurePath(executable).name == 'chrome_crashpad_handler':
                    counts['crashpad'] += 1
                else:
                    counts['other_active'] += 1
            if not executable.startswith('/') or executable.endswith(' (deleted)'):
                counts['unknown'] += 1
        except OSError as error:
            if error.errno in (errno.EACCES, errno.EPERM):
                counts['inaccessible'] += 1
            elif error.errno in (errno.ENOENT, errno.ESRCH):
                counts['raced'] += 1
            else:
                raise
    if before != ids():
        counts['raced'] += 1
    return counts

def main():
    assert len(sys.argv) == 2
    root = pathlib.Path(sys.argv[1]).resolve(strict=True)
    assert root.name == 'installed' and root.parent.name.startswith('.hub-package-')
    assert root.stat().st_uid == os.getuid()
    until = time.monotonic() + 25
    consecutive = 0
    last = None
    while time.monotonic() < until:
        counts = inventory(root)
        if counts != last:
            print('PACKAGED_POST_CLOSE_INVENTORY ' + ' '.join(f'{k}={v}' for k, v in counts.items()), flush=True)
            last = counts
        clear = not any(counts.values())
        consecutive = consecutive + 1 if clear else 0
        if consecutive >= 2:
            print('PACKAGED_POST_CLOSE_INVENTORY_CLEAR', flush=True)
            return 0
        time.sleep(0.5)
    return 78

if __name__ == '__main__':
    sys.exit(main())
