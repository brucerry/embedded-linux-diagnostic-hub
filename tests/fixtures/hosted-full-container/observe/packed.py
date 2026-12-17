import collections, hashlib, pathlib, re, sys

PAT = re.compile(rb"([dl-][rwxstST-]{9}) +(\d+/\d+) +(\d+) +(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) +(squashfs-root(?:/[^\x00-\x1f]*)?)")
def listing(path):
    with open(path, "rb") as stream:
        data = stream.read(131073)
    if not 0 < len(data) <= 131072:
        raise ValueError("invalid listing size")
    rows = {}
    for line in data.splitlines():
        m = PAT.fullmatch(line)
        if not m:
            raise ValueError("unrecognized inode record")
        mode, owner, size, stamp, rest = m.groups()
        name, sep, target = rest.partition(b" -> ") if mode[:1] == b"l" else (rest, b"", b"")
        if (mode[:1] == b"l" and (not sep or not target)) or name in rows:
            raise ValueError("invalid link or duplicate pathname")
        rows[name] = (mode, owner, size, stamp, target)
    if not 1 <= len(rows) <= 256 or b"squashfs-root" not in rows:
        raise ValueError("unexpected inode inventory")
    return rows
def compare(a, b):
    names = a.keys() & b.keys()
    cols = ("mode", "owner", "size", "timestamp", "link-target")
    count = collections.Counter()
    for name in names:
        for key, left, right in zip(cols, a[name], b[name]):
            count[key] += left != right
    return {"shared": len(names), "missing": len(a.keys()-b.keys()), "extra": len(b.keys()-a.keys()), **{k: count[k] for k in cols}}
if __name__ == "__main__":
    counts = compare(*map(listing, sys.argv[1:3]))
    print(" ".join(f"{k}={n}" for k,n in counts.items()))
    raise SystemExit(any(n for k,n in counts.items() if k != "shared"))
