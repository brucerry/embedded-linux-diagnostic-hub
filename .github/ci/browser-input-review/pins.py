"""Validate the exact historical browser/SDK archives without extracting or executing them."""
import base64, hashlib, json, os, pathlib, stat, sys, tarfile, zipfile

ZIP = ("browser.zip", 119809080, "a9da028861a0cf789ff25c2fed45f5f1aaf969ed9247835b6a7821a4f7af9d1d")
EXE = "ded93a9c9a53a1ae040f08124badcca95c938e9d5015ff340c3b5538c41bf39e"
SDK = ("sdk.tgz", 3123044, "rYCsBF/M5HjUch52bbtVONEFjv6Xu8sm8h72dNlR5bzIE1fvC/bxgspzkjSfU+MweEMmPM8KJebG6nnyxo5mCg==")


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest_into(f, limit, algorithm):
    h = hashlib.new(algorithm)
    read = 0
    while chunk := f.read(min(1024**2, limit + 1 - read)):
        read += len(chunk)
        need(read <= limit, "input exceeded expected size")
        h.update(chunk)
    need(read == limit, "input size mismatch")
    return h


def verify_zip(f):
    with zipfile.ZipFile(f) as z:
        rows = z.infolist()
        need(len(rows) == len({r.filename for r in rows}) == 287, "unexpected ZIP member inventory")
        need(sum(r.file_size for r in rows) < 460*1024**2, "ZIP member total too large")
        for r in rows:
            parts = r.filename.rstrip("/").split("/")
            need(parts[0] == "chrome-headless-shell-linux64" and not {"", ".", ".."}.intersection(parts)
                 and chr(92) not in r.filename and stat.S_IFMT(r.external_attr >> 16)
                 in (0, stat.S_IFDIR, stat.S_IFREG), "unexpected ZIP path or member type")
        entry = z.getinfo("chrome-headless-shell-linux64/chrome-headless-shell")
        need(0 < entry.file_size < 512*1024**2, "browser executable size out of bounds")
        with z.open(entry) as member:
            need(digest_into(member, entry.file_size, "sha256").hexdigest() == EXE,
                 "browser executable SHA-256 mismatch")


def verify_sdk(f):
    with tarfile.open(fileobj=f, mode="r:gz") as t:
        total, names, row = 0, set(), None
        for r in t:
            value = r.name.rstrip("/")
            parts = value.split("/")
            need(len(names) < 2048 and value not in names and parts[0] == "package"
                 and not {"", ".", ".."}.intersection(parts) and chr(92) not in value
                 and (r.isfile() or r.isdir()), "unexpected SDK member inventory")
            names.add(value)
            total += r.size
            need(total < 40*1024**2, "SDK declared member total too large")
            if value == "package/package.json":
                need(r.isfile() and 0 < r.size <= 8192, "package metadata exceeded cap")
                with t.extractfile(r) as stream:
                    row = json.loads(stream.read(8193))
        need(type(row) is dict and row.get("name") == "playwright-core"
             and row.get("version") == "1.63.0", "unexpected SDK identity")


def run(kind, path):
    meta = {"chrome": ZIP, "sdk": SDK}[kind]
    need(path.name == meta[0], "unexpected input name")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    identity = lambda st: (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
    with os.fdopen(fd, "rb") as f:
        before = os.fstat(f.fileno())
        need(stat.S_ISREG(before.st_mode) and before.st_size == meta[1], "unexpected input type or size")
        h = digest_into(f, meta[1], "sha256" if kind == "chrome" else "sha512")
        digest = h.hexdigest() if kind == "chrome" else base64.b64encode(h.digest()).decode("ascii")
        need(digest == meta[2], "archive digest mismatch")
        f.seek(0)
        (verify_zip if kind == "chrome" else verify_sdk)(f)
        need(identity(before) == identity(os.fstat(f.fileno())) == identity(path.lstat()),
             "input identity changed during validation")
    print(json.dumps({"input":kind,"archiveVerified":True,"browserExecuted":False,"releaseAcceptance":False}))


if __name__ == "__main__":
    need(len(sys.argv) == 3, "expected input type and file")
    run(sys.argv[1], pathlib.Path(sys.argv[2]))
