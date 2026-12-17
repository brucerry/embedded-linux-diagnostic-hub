import gzip
import os
import stat
import sys

def admit(src, dst, expected, max_compressed):
    with os.fdopen(os.open(src, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as source:
        before = os.fstat(source.fileno())
        if (not stat.S_ISREG(before.st_mode) or before.st_nlink != 1
                or not 0 < before.st_size <= max_compressed):
            raise ValueError('input type or size')
        fd = os.open(dst, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        try:
            with os.fdopen(fd, 'wb') as output, gzip.GzipFile(fileobj=source, mode='rb') as stream:
                remaining = expected
                while remaining:
                    data = stream.read(min(1024 * 1024, remaining))
                    if not data:
                        raise ValueError('short input')
                    output.write(data)
                    remaining -= len(data)
                if stream.read(1):
                    raise ValueError('long input')
                after = os.fstat(source.fileno())
                if (before.st_size, before.st_ctime_ns, before.st_mtime_ns) != (
                        after.st_size, after.st_ctime_ns, after.st_mtime_ns):
                    raise ValueError('input changed')
        except BaseException:
            os.unlink(dst)
            raise

if __name__ == '__main__':
    try:
        admit(sys.argv[1], sys.argv[2], 342796800, 134217728)
    except (OSError, ValueError, EOFError):
        raise SystemExit('archive admission refused')
