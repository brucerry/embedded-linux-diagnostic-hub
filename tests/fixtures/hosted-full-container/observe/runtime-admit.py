import hashlib, os, stat, sys
EXPECTED = '09f12f192315de93b99a63b23b25bea1240866644f1f5d6dedd5658cfd274732'
SIZE = 123332184
def admit(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as f:
        before = os.fstat(fd)
        assert stat.S_ISREG(before.st_mode) and before.st_size == SIZE and before.st_nlink == 1
        assert f.read(11) == b'\x7fELF\x02\x01\x01\x00AI\x02'
        f.seek(0)
        h = hashlib.sha256()
        left = SIZE
        while left:
            b = f.read(min(left, 1 << 20))
            assert b
            h.update(b)
            left -= len(b)
        assert f.read(1) == b'' and h.hexdigest() == EXPECTED
        key = lambda s: (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns)
        assert key(before) == key(os.fstat(fd)) == key(os.stat(path, follow_symlinks=False))
    return 'exact input admitted; no launch'
if __name__ == '__main__':
    try:
        print(admit(sys.argv[1]))
    except (AssertionError, OSError):
        sys.exit('input refused')
