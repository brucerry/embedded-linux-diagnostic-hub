import hashlib
import json
import os
from pathlib import Path
import stat
import sys

PINNED = {
    "Diagnostic-Hub-linux-x64.AppImage": "4f9902e7ec3418450befcd88369126af303ed49cd1ebf9dcfce4fa4c37837412",
    "linux-unpacked/resources/app.asar": "3101d435dbccf88160b7e3cf154405cc9ccdf5eb08d1ac561644ae88a6dc657d",
    "Diagnostic-Hub-linux-x64.tar.gz": "2c73252b8da136bba7409cdd87d9b897cf45d22c97ade7aff5a0372c1fed4793",
}

def measure(path):
    h = hashlib.sha256()
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        before = os.fstat(f.fileno())
        if not stat.S_ISREG(before.st_mode) or not 0 < before.st_size <= 256 * 1024**2:
            raise ValueError("build output is not an ordinary bounded file")
        n = 0
        for chunk in iter(lambda: f.read(1 << 20), b""):
            n += len(chunk)
            if n > before.st_size:
                raise ValueError("build output grew while reading")
            h.update(chunk)
        after = os.fstat(f.fileno())
        if (n, after.st_mtime_ns, after.st_ctime_ns) != (before.st_size, before.st_mtime_ns, before.st_ctime_ns):
            raise ValueError("build output changed while reading")
    return h.hexdigest(), n

def classify(image, asar, expected_image, expected_asar):
    if image == expected_image and asar != expected_asar:
        raise ValueError("rebuilt package conservation or standalone ASAR check disagrees")
    if image == expected_image:
        return "image-and-staged-asar-match"
    return "outer-differs-asar-matches" if asar == expected_asar else "outer-and-asar-differ"

def main(root):
    files = {}
    for name, pin in PINNED.items():
        path = root / name
        for ancestor in path.parents:
            if ancestor == root:
                break
            if ancestor.is_symlink() or not ancestor.is_dir():
                raise ValueError("packaging output ancestor is not an ordinary directory")
        actual, n = measure(path)
        files[name] = {"sha256": actual, "bytes": n, "matches": actual == pin}
    image, asar = list(PINNED)[:2]
    print(json.dumps({"kind": "linux-appimage-byte-replay", "classification": classify(
        files[image]["sha256"], files[asar]["sha256"], PINNED[image], PINNED[asar]),
        "releaseAcceptance": False, "applicationLaunched": False, "files": files}, sort_keys=True))

if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(strict=True))
