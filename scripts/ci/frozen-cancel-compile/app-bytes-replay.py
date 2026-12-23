"""Data-only private materialization/readback for compiler output with a literal dormant plan."""
import json
import os
import stat
from hashlib import sha256

MAGIC = b"HUB-A9-UNSEEDED-COMPILATION-v1\n"
MAX_SPOOL = 98 * 1024 * 1024
MAX_FILE = 32 * 1024 * 1024
MAX_FILES = 1500
DIR = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
WR = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC

def require(value):
    if not value:
        raise ValueError("unseeded-app-refused")

def identity(row):
    return (row.st_dev, row.st_ino, row.st_uid, row.st_mode)

def private(row, device=None):
    return (stat.S_ISDIR(row.st_mode) and stat.S_IMODE(row.st_mode) == 0o700 and
            row.st_dev > 0 and row.st_ino > 0 and row.st_uid == os.getuid() == os.geteuid() != 0 and
            (device is None or row.st_dev == device))

def app_name(m, path):
    return (m.relative(path) and not any(k.lower().endswith(".node") for k in path.split("/")))

def read_compiler_spool(m, size, read):
    # The exact read callback is selected from a held, named, read-only regular spool.
    require(type(size) is int and len(MAGIC) < size <= MAX_SPOOL)
    offset = 0
    def take(n):
        nonlocal offset
        require(type(n) is int and 0 <= n <= size - offset)
        body = read(offset, n)
        require(type(body) is bytes and len(body) == n)
        offset += n
        return body
    require(take(len(MAGIC)) == MAGIC)
    out, previous, total = {}, "", 0
    while True:
        # Inspect at most 513 header bytes without treating any body as a line.
        probe_len = min(513, size - offset)
        probe = read(offset, probe_len)
        require(type(probe) is bytes and len(probe) == probe_len)
        i = probe.find(b"\n")
        require(0 < i <= 512)
        row = take(i + 1)[:-1]
        if row == b"END":
            require(offset == size)
            break
        p = m.json_obj(row)
        require(set(p) == {"rel","sha256","size"} and app_name(m,p["rel"]) and
                (p["rel"] in m.REQUIRED_APP or p["rel"].startswith("dist/")) and p["rel"] > previous and
                type(p["size"]) is int and 0 <= p["size"] <= MAX_FILE and
                type(p["sha256"]) is str and m.H64.fullmatch(p["sha256"]) and len(out)<MAX_FILES)
        previous = p["rel"]
        total += p["size"]
        require(total <= m.APP_MAX)
        body = take(p["size"])
        require(sha256(body).hexdigest() == p["sha256"])
        out[p["rel"]] = (m.Pin(**p),body)
    require(m.REQUIRED_APP <= set(out) and all(out[k][0].size>0 for k in m.REQUIRED_APP) and
            "dist/app-icon.png" in out)
    m.tree_dirs(out)
    return out

def archive_snapshot(m, archive_rows):
    # Each exact reader invocation creates independent dataclass types. Compare only
    # closed ordered byte/shape facts; object type/identity is not a body measurement.
    require(type(archive_rows) is tuple and len(archive_rows) == len(m.SSH_CATALOG))
    facts, archives_total = [], 0
    for row,rel in zip(archive_rows,m.SSH_CATALOG):
        require(hasattr(row,"__dict__") and set(vars(row))=={"rel","size","sha256","body"} and type(row.rel) is str and
                row.rel == rel and type(row.body) is bytes and type(row.size) is int and
                0 < row.size == len(row.body) <= 4 * 1024 * 1024 and type(row.sha256) is str and
                m.H64.fullmatch(row.sha256) and row.sha256 == sha256(row.body).hexdigest())
        archives_total += row.size
        require(archives_total <= 8*1024*1024)
        facts.append((rel,row.size,row.sha256,row.body))
    return tuple(facts)

def stitch_closed_app(m, generated, archive_rows):
    require(type(generated) is dict)
    out = dict(generated)
    total = sum(pin.size for pin,_ in out.values())
    for rel,size,digest,body in archive_snapshot(m,archive_rows):
        require(rel not in out)
        total += size
        require(total <= m.APP_MAX)
        out[rel] = (m.Pin(rel,digest,size),body)
    require({p for p in out if p.startswith("node_modules/")}==set(m.SSH_CATALOG))
    m.tree_dirs(out)
    return out

def materialize_and_replay(m, owner, owner_fd, rows):
    # owner is acquired and held by the fixed private controller, not a caller-supplied app pathname.
    root = os.fstat(owner_fd)
    require(private(root) and identity(os.stat(owner,follow_symlinks=False))==identity(root) and
            os.listdir(owner_fd) == [])
    def root_check():
        require(identity(os.fstat(owner_fd))==identity(root) and
                identity(os.stat(owner,follow_symlinks=False))==identity(root))
    os.mkdir("app",0o700,dir_fd=owner_fd)
    with m.opened("app",DIR,dir_fd=owner_fd) as app_fd:
        app = os.fstat(app_fd)
        require(private(app,root.st_dev) and identity(app)==identity(os.stat(
            "app",dir_fd=owner_fd,follow_symlinks=False)) and app.st_ino != root.st_ino)
        dirs = {():identity(app)}
        def held_dir(chain):
            if not chain:
                root_check()
                require(identity(os.fstat(app_fd)) == identity(app) and identity(os.stat(
                    "app",dir_fd=owner_fd,follow_symlinks=False))==identity(app))
                return os.dup(app_fd)
            parent = held_dir(chain[:-1])
            try:
                if chain not in dirs:
                    os.mkdir(chain[-1],0o700,dir_fd=parent)
                    seen=os.stat(chain[-1],dir_fd=parent,follow_symlinks=False)
                    require(private(seen, root.st_dev) and identity(seen) not in dirs.values())
                    dirs[chain]=identity(seen)
                result=os.open(chain[-1],DIR,dir_fd=parent)
                try:
                    require(identity(os.fstat(result))==dirs[chain] and identity(os.stat(
                        chain[-1],dir_fd=parent,follow_symlinks=False))==dirs[chain])
                    return result
                except BaseException:
                    os.close(result)
                    raise
            finally:
                os.close(parent)
        for rel,(pin,body) in sorted(rows.items()):
            require(app_name(m,rel) and pin.rel==rel and pin.size==len(body) and
                    pin.sha256==sha256(body).hexdigest())
            *chain,last=rel.split("/")
            parent=held_dir(tuple(chain))
            try:
                with m.opened(last,WR,0o600,dir_fd=parent) as fd:
                    total=0
                    view=memoryview(body)
                    while total<len(body):
                        n=os.write(fd,view[total:])
                        require(n>0)
                        total+=n
                    os.fsync(fd)
                    state=os.fstat(fd)
                    require(stat.S_ISREG(state.st_mode) and stat.S_IMODE(state.st_mode)==0o600 and
                            state.st_uid==root.st_uid and state.st_dev==root.st_dev and state.st_nlink==1 and
                            state.st_size==pin.size and m.stamp(state)==m.stamp(os.stat(
                                last,dir_fd=parent,follow_symlinks=False)))
            finally:
                os.close(parent)
        root_check()
        anchor=m.Anchored(m.Borrow(owner_fd,"app",app_fd),0,True)
        m.actual_tree(anchor,{r:(p,False) for r,(p,_) in rows.items()},m.APP_MAX,app_data_only=True)
        require(os.listdir(owner_fd)==["app"])
        root_check()
        anchor.check()
        # UTC/jobs, authentic origin, live code/load, authority and release are not implied.
        canonical=[vars(p) for p,_ in sorted(rows.values(),key=lambda r:r[0].rel)]
        digest=sha256(b"hub-a9-unseeded-structural-app-v1\x00"+json.dumps(
            canonical,sort_keys=True,separators=(",",":"),ensure_ascii=True).encode("ascii")).hexdigest()
        result=(len(rows),digest)
    return result
