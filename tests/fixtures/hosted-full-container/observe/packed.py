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
def inspect(a,b,pkg,reader,manifest):
    import datetime, subprocess
    expected={}
    with open(manifest, "rb") as f:
        raw=f.read(16385)
    if len(raw)>16384 or hashlib.sha256(raw).hexdigest()!="78f39a9549c626734092b7a9e9f537dbbf9bb218272b9b9e0bcebc2a3ea75ae3":
        raise ValueError("reference manifest refused")
    for row in raw.splitlines():
        m=re.fullmatch(rb"([a-f0-9]{64})  ([A-Za-z0-9._/-]+)",row)
        if not m:
            raise ValueError("invalid reference manifest")
        digest,name=m.groups()
        if name in expected or any(x in (b"",b".",b"..") for x in name.split(b"/")):
            raise ValueError("invalid packed path")
        expected[name]=digest.decode()
    known={n.removeprefix(b"squashfs-root/") for n,v in a.items() if v[0].startswith(b"-")}
    if set(expected)!=known or len(known)!=87:
        raise ValueError("reference inventory invalid")
    mode_count=0
    shifts=collections.Counter()
    for name in sorted(a.keys()&b.keys()):
        left,right=a[name],b[name]
        t1,t2=map(lambda t: datetime.datetime.fromisoformat(t.decode("ascii")), (left[3],right[3]))
        shifts[int((t2-t1).total_seconds())]+=1
        if left[0]!=right[0]:
            mode_count+=1
            if mode_count<=4:
                group="root" if name==b"squashfs-root" else "subdirectory" if name.count(b"/")>1 else "top-level"
                print(f"::notice title=Packed mode witness::{group} {hashlib.sha256(name).hexdigest()[:16]} {left[0].decode()} to {right[0].decode()}",flush=True)
    print(f"::notice title=Packed timestamp witness::shift-groups={len(shifts)} relative-unchanged={'yes' if len(shifts)==1 else 'no'} groups=" + ",".join(map(str,sorted(shifts.values(),reverse=True)[:8])),flush=True)
    matched=different=unavailable=0
    for name,digest in sorted(expected.items()):
        path=b"squashfs-root/"+name
        if path not in b or not b[path][0].startswith(b"-") or a[path][2]!=b[path][2]:
            unavailable+=1
            continue
        size=int(b[path][2]); h=hashlib.sha256(); count=0
        if size>250000000:
            raise ValueError("file size cap")
        with subprocess.Popen([reader,"-processors","1","-o","944632","-cat",pkg,name.decode("ascii")], stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as proc:
            for part in iter(lambda:proc.stdout.read(1048576),b""):
                count+=len(part)
                if count>size:
                    proc.kill()
                    break
                h.update(part)
            if proc.wait(timeout=10)!=0 or count!=size:
                unavailable+=1
                continue
        if h.hexdigest()==digest:matched+=1
        else:different+=1
    print(f"::notice title=Packed regular file comparison::matched={matched} different={different} unavailable={unavailable}",flush=True)
    from pathlib import Path
    import stat
    unpacked=Path("/case/product/release/linux-unpacked")
    if unpacked.is_dir() and not unpacked.is_symlink():
        provenance=collections.defaultdict(collections.Counter)
        for rel in sorted(expected):
            path=b"squashfs-root/"+rel
            candidate=unpacked.joinpath(*rel.decode("ascii").split("/"))
            cursor=candidate.parent
            while cursor!=unpacked and not cursor.is_symlink():
                cursor=cursor.parent
            if cursor!=unpacked or path not in b or not b[path][0].startswith(b"-"):
                continue
            try:
                st=candidate.lstat()
            except FileNotFoundError:
                continue
            if not stat.S_ISREG(st.st_mode) or st.st_size!=int(b[path][2]):
                continue
            leaf=rel.split(b"/",1)
            group="resources" if leaf[0]==b"resources" else "locales" if leaf[0]==b"locales" else "root"
            epoch=int(datetime.datetime.fromisoformat(b[path][3].decode("ascii")).replace(tzinfo=datetime.timezone.utc).timestamp())
            delta=epoch-st.st_mtime_ns//10**9
            provenance[group][delta]+=1
        parts=[]
        for group, vals in sorted(provenance.items()):
            parts.append(group+"="+",".join(f"{v}:{n}" for v,n in sorted(vals.items())[:8])+f"/{len(vals)}")
        print("::notice title=Packed versus unpacked timestamp offsets::"+(";".join(parts) or "no-shared-regular-file"),flush=True)
    return different or unavailable
if __name__ == "__main__":
    a,b=map(listing,sys.argv[1:3])
    counts=compare(a,b)
    print("::notice title=Packed AppImage inode comparison::"+" ".join(f"{k}={n}" for k,n in counts.items()),flush=True)
    bad=inspect(a,b,*sys.argv[3:6])
    raise SystemExit(bool(bad or any(n for k,n in counts.items() if k != "shared")))
