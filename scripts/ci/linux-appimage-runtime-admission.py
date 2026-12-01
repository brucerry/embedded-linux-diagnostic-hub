"""Read-only gate for the cleanup-tested Linux x86_64 AppImage runtime."""
import argparse
import hashlib
import json
import os
import stat

RUNTIME_BYTES = 870904
RUNTIME_SHA256 = 'a2ec544005ca424d2262b1379e39abef4c21d310b8190aadbbcae8ea9c28f57e'
MAX_IMAGE_BYTES = 1024 * 1024 * 1024

def snapshot(s):
    return (s.st_dev, s.st_ino, s.st_mode, s.st_uid, s.st_nlink, s.st_size, s.st_mtime_ns, s.st_ctime_ns)

def verify(path):
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    with os.fdopen(os.open(path, flags), 'rb') as image:
        before = os.fstat(image.fileno())
        if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1:
            raise ValueError('not a single-link regular file')
        if not RUNTIME_BYTES + 96 <= before.st_size <= MAX_IMAGE_BYTES:
            raise ValueError('size outside the AppImage bound')
        runtime = image.read(RUNTIME_BYTES)
        if hashlib.sha256(runtime).hexdigest() != RUNTIME_SHA256:
            raise ValueError('runtime digest does not match the cleanup-tested build')
        if runtime[:6] != b'\x7fELF\x02\x01' or runtime[8:11] != b'AI\x02' or runtime[18:20] != b'\x3e\x00':
            raise ValueError('runtime is not a Linux x86_64 Type 2 AppImage')
        prefix = image.read(4)
        if prefix != b'hsqs':
            raise ValueError('SquashFS does not begin at the expected boundary')
        payload = hashlib.sha256(prefix)
        whole = hashlib.sha256(runtime + prefix)
        count = RUNTIME_BYTES + len(prefix)
        for data in iter(lambda: image.read(1 << 20), b''):
            count += len(data)
            if count > before.st_size:
                raise ValueError('image grew during verification')
            payload.update(data)
            whole.update(data)
        if count != before.st_size or snapshot(before) != snapshot(os.fstat(image.fileno())):
            raise ValueError('bytes or image identity changed')
        if snapshot(before) != snapshot(os.stat(path, follow_symlinks=False)):
            raise ValueError('input path no longer names the checked file')
    return {'sha256': whole.hexdigest(), 'runtimeSHA256': RUNTIME_SHA256,
            'squashfsSHA256': payload.hexdigest(), 'payloadOffset': RUNTIME_BYTES, 'bytes': count}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('image')
    args = p.parse_args()
    try:
        print(json.dumps(verify(args.image), sort_keys=True))
    except (OSError, ValueError) as error:
        p.exit(1, f'AppImage rejected: {error.strerror if isinstance(error, OSError) else error}\n')

if __name__ == '__main__':
    main()
