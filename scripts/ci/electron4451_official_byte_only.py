"""One approved public Electron wrapper and ZIP integrity check; never runs vendor bytes."""
import hashlib
import http.client
import os
import re
import ssl
import stat
import sys
import time
import types
import urllib.parse

CAP = 128 * 1024 * 1024
WRAPPER_CAP = 1024 * 1024
ROOT = "registry.npmjs.org"
GITHUB = "github.com"
DELIVERY = "release-assets.githubusercontent.com"
WRAPPER = "/electron/-/electron-44.5.1.tgz"
ZIP = "electron-v44.5.1-linux-x64.zip"
RELEASE = "/electron/electron/releases/download/v44.5.1/" + ZIP
READER = "scripts/ci/electron4451_linux_existing_bytes.py"
READER_SHA = "d9a66a1035042c3986d0d5092da086e76fc15b879b30c72156a348b6539ca4f5"
LOCK_SHA = "8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d"
ZIP_SHA = "5bcd217611d6843ececd6c9e9c1fcd1da3ab066c43d8b1a9e4b44689a1fba6f5"
SRI = "sha512-lx7AYoFIiyvEvgvpyWO9kOC60xtNPpiPZAth6Fmg9NutzpCAMLwpUlaBY2EXfZyIgUdzEmLMj9KvK0Vrokl1yQ=="
DIR = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
FILE = os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW | os.O_CLOEXEC


class Refused(ValueError):
    pass


def require(ok):
    if not ok:
        raise Refused()


def stamp(s):
    return (s.st_dev, s.st_ino, s.st_uid, s.st_mode, s.st_nlink, s.st_size,
            s.st_mtime_ns, s.st_ctime_ns)


def local_read(rel, cap):
    held = [os.open(".", DIR)]
    try:
        parts = rel.split("/")
        for part in parts[:-1]:
            held.append(os.open(part, DIR, dir_fd=held[-1]))
        parent = held[-1]
        fd = os.open(parts[-1], FILE, dir_fd=parent)
        held.append(fd)
        begin = os.fstat(fd)
        require(stat.S_ISREG(begin.st_mode) and begin.st_uid == os.geteuid() and
                begin.st_nlink == 1 and 0 < begin.st_size <= cap and
                stamp(begin) == stamp(os.stat(parts[-1], dir_fd=parent, follow_symlinks=False)))
        buf = bytearray()
        while len(buf) < begin.st_size:
            block = os.read(fd, min(65536, begin.st_size - len(buf)))
            require(bool(block))
            buf.extend(block)
        require(not os.read(fd, 1) and stamp(os.fstat(fd)) == stamp(begin) and
                stamp(os.stat(parts[-1], dir_fd=parent, follow_symlinks=False)) == stamp(begin))
        return bytes(buf)
    finally:
        for fd in reversed(held):
            os.close(fd)


def delivery_target(location):
    require(type(location) is str and 0 < len(location) <= 8192 and
            bool(re.fullmatch(r"[\x21-\x7e]+", location)))
    parsed = urllib.parse.urlsplit(location)
    require(parsed.scheme == "https" and parsed.netloc == DELIVERY and not parsed.fragment)
    require(bool(re.fullmatch(r"/github-production-release-asset-[0-9a-f]{6}/9384267/"
                              r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", parsed.path)))
    rows = urllib.parse.parse_qsl(parsed.query, strict_parsing=True, errors="strict", max_num_fields=32)
    query = dict(rows)
    require(len(query) == len(rows) and bool(parsed.query))
    cd = [query[k] for k in ("rscd", "response-content-disposition") if k in query]
    require(cd in (["attachment; filename=" + ZIP], ['attachment; filename="' + ZIP + '"']))
    return parsed.path + "?" + parsed.query


def one_header(response, key):
    values = response.headers.get_all(key, [])
    require(len(values) <= 1)
    return values[0] if values else None


def length(response, cap):
    require(response.status == 200 and one_header(response, "Transfer-Encoding") is None and
            one_header(response, "Content-Encoding") in (None, "identity") and
            one_header(response, "Content-Range") is None)
    n = one_header(response, "Content-Length")
    require(n is not None and bool(re.fullmatch(r"[1-9][0-9]{0,8}", n)))
    size = int(n)
    require(0 < size <= cap and response.length == size)
    return size


def request(host, target, tls, deadline):
    require(host in (ROOT, GITHUB, DELIVERY) and time.monotonic() < deadline)
    conn = http.client.HTTPSConnection(host, port=443, timeout=20, context=tls)
    try:
        conn.request("GET", target, headers={"Accept": "application/octet-stream",
                    "Accept-Encoding": "identity", "User-Agent": "hub-byte-integrity/1", "Connection": "close"})
        return conn, conn.getresponse()
    except BaseException:
        conn.close()
        raise


def consume(response, n, retain, deadline):
    checksum = hashlib.sha256()
    chunks = [] if retain else None
    while n:
        require(time.monotonic() < deadline)
        block = response.read(min(65536, n))
        require(bool(block) and len(block) <= n)
        n -= len(block)
        checksum.update(block)
        if chunks is not None:
            chunks.append(block)
    require(response.length == 0)
    return b"".join(chunks) if chunks is not None else checksum.hexdigest()


def main():
    phase = "source"
    try:
        require(sys.argv[1:] == [] and os.getuid() == os.geteuid() > 0)
        lock = local_read("package-lock.json", 2 * 1024 * 1024)
        reader = local_read(READER, 64 * 1024)
        require(hashlib.sha256(lock).hexdigest() == LOCK_SHA and
                hashlib.sha256(reader).hexdigest() == READER_SHA)
        pinned = types.ModuleType("hub_pinned_electron_wrapper_reader")
        sys.modules[pinned.__name__] = pinned
        exec(compile(reader, "<pinned-wrapper-reader>", "exec"), pinned.__dict__)
        pinned.lock_row(lock)
        tls = ssl.create_default_context()
        deadline = time.monotonic() + 360
        phase = "wrapper-http"
        conn, response = request(ROOT, WRAPPER, tls, deadline)
        try:
            n = length(response, min(CAP, WRAPPER_CAP))
            phase = "wrapper-body"
            wrapper = consume(response, n, True, deadline)
        finally:
            response.close()
            conn.close()
        phase = "wrapper-pin"
        pinned.checksum_member(wrapper, SRI, ZIP, ZIP_SHA)
        del wrapper
        phase = "zip-redirect"
        conn, response = request(GITHUB, RELEASE, tls, deadline)
        try:
            require(response.status in (302, 307))
            destination = delivery_target(one_header(response, "Location"))
        finally:
            response.close()
            conn.close()
        phase = "zip-http"
        conn, response = request(DELIVERY, destination, tls, deadline)
        try:
            z = length(response, CAP - n)
            phase = "zip-body"
            actual = consume(response, z, False, deadline)
        finally:
            response.close()
            conn.close()
        phase = "zip-pin"
        require(actual == ZIP_SHA)
        print("HUB_ELECTRON_BYTES_OK wrapper_sri=match embedded_zip_sha256=match vendor_zip_sha256=match")
        return 0
    except Exception:
        print("HUB_ELECTRON_BYTES_REFUSED phase=" + phase)
        return 2


if __name__ == "__main__":
    sys.exit(main())
