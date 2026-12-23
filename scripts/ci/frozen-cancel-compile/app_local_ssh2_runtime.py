"""Offline app-local Linux Cancel dependency bytes. No installs, JS execution or extraction."""
from dataclasses import dataclass
from hashlib import sha256, sha512
from io import BytesIO
import base64
import json
import os
import re
import stat
import tarfile
import zlib

FROZEN_LOCK_SHA256 = "8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d"
DIR_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY | os.O_CLOEXEC
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
MAX_ARCHIVE = 4 * 1024 * 1024
MAX_TAR = 24 * 1024 * 1024
MAX_MEMBER = 4 * 1024 * 1024
MAX_MEMBERS = 512
MAX_EMIT = 8 * 1024 * 1024
PATH_COMPONENT = re.compile(r"[A-Za-z0-9._-]{1,120}", re.ASCII)


class RuntimeClosureRefusal(ValueError):
    """Only bounded finite diagnostic categories."""


def need(ok, reason):
    if not ok:
        raise RuntimeClosureRefusal(reason)


@dataclass(frozen=True)
class Package:
    name: str
    version: str
    resolved: str
    sri: str
    main: str
    lock_dependencies: tuple[str, ...]
    runtime_files: tuple[str, ...]

    def __post_init__(self):
        object.__setattr__(self, "lock_dependencies", tuple(self.lock_dependencies))
        object.__setattr__(self, "runtime_files", tuple(self.runtime_files))


PACKAGES = {
    "ssh2": Package("@automattic/ssh2", "1.17.1", "https://registry.npmjs.org/@automattic/ssh2/-/ssh2-1.17.1.tgz",
        "sha512-txnpOSlZTLM7u3ek0I+sfK4ny3A6dEpHLJkOL7BMwoGbq7zdZs0M3Ro+0rNKUTr0YUKv4EiJ5DbQns1cpVRvBg==", "./lib/index.js",
        ["asn1","bcrypt-pbkdf"], ["lib/Channel.js","lib/agent.js","lib/client.js","lib/http-agents.js","lib/index.js","lib/keygen.js","lib/protocol/Protocol.js","lib/protocol/SFTP.js","lib/protocol/constants.js","lib/protocol/crypto.js","lib/protocol/crypto/poly1305.js","lib/protocol/handlers.js","lib/protocol/handlers.misc.js","lib/protocol/kex.js","lib/protocol/keyParser.js","lib/protocol/node-fs-compat.js","lib/protocol/utils.js","lib/protocol/zlib.js","lib/server.js","lib/utils.js","package.json"]),
    "asn1": Package("asn1", "0.2.6", "https://registry.npmjs.org/asn1/-/asn1-0.2.6.tgz",
        "sha512-ix/FxPn0MDjeyJ7i/yoHGFt/EX6LyNbxSEhPPXODPL+KB0VPk86UYfL0lMdy+KCnv+fmvIzySwaK5COwqVbWTQ==", "lib/index.js",
        ["safer-buffer"], ["lib/ber/errors.js","lib/ber/index.js","lib/ber/reader.js","lib/ber/types.js","lib/ber/writer.js","lib/index.js","package.json"]),
    "bcrypt-pbkdf": Package("bcrypt-pbkdf", "1.0.2", "https://registry.npmjs.org/bcrypt-pbkdf/-/bcrypt-pbkdf-1.0.2.tgz",
        "sha512-qeFIXtP4MSoi6NLqO12WfqARWWuCKi2Rn/9hJLEmtB5yTNr9DqFWkJRCf2qShWzPeAMRnOgCrq0sg/KLv5ES9w==", "index.js",
        ["tweetnacl"], ["index.js","package.json"]),
    "safer-buffer": Package("safer-buffer", "2.1.2", "https://registry.npmjs.org/safer-buffer/-/safer-buffer-2.1.2.tgz",
        "sha512-YZo3K82SD7Riyi0E1EQPojLz7kpepnSQI9IyPbHHg1XXXevb5dJI7tpyN2ADxGcQbHG7vcyRHk0cbwqcQriUtg==", "safer.js",
        [], ["dangerous.js","package.json","safer.js"]),
    "tweetnacl": Package("tweetnacl", "0.14.5", "https://registry.npmjs.org/tweetnacl/-/tweetnacl-0.14.5.tgz",
        "sha512-KXXFFdAbFXY4geFIwoyNK+f5Z1b7swfXABfL7HXCmoIWMKU3dmS26672A4EeQtDzLKy7SXmfBu51JolvEKwtGA==", "nacl-fast.js",
        [], ["nacl-fast.js","nacl.js","package.json"]),
    "cpu-features": Package("cpu-features", "0.0.10", "https://registry.npmjs.org/cpu-features/-/cpu-features-0.0.10.tgz",
        "sha512-9IkYqtX3YHPCzoVg1Py+o9057a3i0fp7S530UWokCSaFVTc7CwXPRiOjRjBQQ18ZCNafx78YfnG+HALxtVmOGA==", "./lib/index",
        ["buildcheck","nan"], ["lib/index.js","package.json"]),
}


@dataclass(frozen=True)
class Member:
    rel: str
    size: int
    sha256: str
    body: bytes


def strict_json(raw):
    def clean(pairs):
        out = dict(pairs)
        need(len(out) == len(pairs), "duplicate-json")
        return out
    return json.loads(raw.decode("utf-8", errors="strict"), object_pairs_hook=clean)


def stamp(info):
    return (info.st_dev, info.st_ino, info.st_uid, info.st_mode, info.st_nlink,
            info.st_size, info.st_mtime_ns, info.st_ctime_ns)


def cache_archive(root_fd, expected):
    uid = os.getuid()
    root = os.fstat(root_fd)
    root_name = os.readlink(f"/proc/self/fd/{root_fd}")
    need(uid > 0 and os.geteuid() == uid and root_fd > 2 and stat.S_ISDIR(root.st_mode)
         and root.st_uid == uid and not root.st_mode & 0o7022 and root_name.startswith("/")
         and stat.S_IMODE(root.st_mode) & 0o077 == 0
         and os.path.realpath(root_name) == root_name, "cache-owner")
    need(stamp(os.stat(root_name, follow_symlinks=False)) == stamp(root), "cache-owner")
    digest = base64.b64decode(expected.sri.removeprefix('sha512-'), validate=True)
    need(expected.sri.startswith("sha512-") and len(digest) == 64, "archive-pin")
    key = digest.hex()
    opened = []
    current = root_fd
    leaf = -1
    try:
        for part in ("content-v2", "sha512", key[:2], key[2:4]):
            fd = os.open(part, DIR_FLAGS, dir_fd=current)
            row = os.fstat(fd)
            opened.append((current, part, fd, row))
            need(fd > 2 and stat.S_ISDIR(row.st_mode) and row.st_dev == root.st_dev and
                 row.st_uid == uid and not row.st_mode & 0o7022 and
                 stamp(os.stat(part, dir_fd=current, follow_symlinks=False)) == stamp(row),
                 "cache-directory")
            current = fd
        name = key[4:]
        leaf = os.open(name, FILE_FLAGS, dir_fd=current)
        meta = os.fstat(leaf)
        need(leaf > 2 and stat.S_ISREG(meta.st_mode) and meta.st_dev == root.st_dev and
             meta.st_uid == uid and meta.st_nlink == 1 and not meta.st_mode & 0o7022 and
             0 < meta.st_size <= MAX_ARCHIVE, "archive-file")
        pieces, remaining = [], meta.st_size
        while remaining:
            chunk = os.read(leaf, min(remaining, 65536))
            need(bool(chunk), "archive-short")
            pieces.append(chunk)
            remaining -= len(chunk)
        need(not os.read(leaf, 1), "archive-grown")
        raw = b"".join(pieces)
        need(sha512(raw).digest() == digest and stamp(os.fstat(leaf)) == stamp(meta) and
             stamp(os.stat(name, dir_fd=current, follow_symlinks=False)) == stamp(meta), "archive-identity")
        for parent, part, fd, row in opened:
            need(stamp(os.fstat(fd)) == stamp(row) and
                 stamp(os.stat(part, dir_fd=parent, follow_symlinks=False)) == stamp(row), "cache-directory")
        need(stamp(os.fstat(root_fd)) == stamp(root) and
             stamp(os.stat(root_name, follow_symlinks=False)) == stamp(root), "cache-owner")
        return raw
    finally:
        if leaf >= 0:
            os.close(leaf)
        for _, _, fd, _ in reversed(opened):
            os.close(fd)


def verify_lock(raw):
    need(type(raw) is bytes and len(raw) == 231759 and sha256(raw).hexdigest() == FROZEN_LOCK_SHA256,
         "frozen-lock")
    locked = strict_json(raw)["packages"]
    for name, expected in PACKAGES.items():
        row = locked["node_modules/" + name]
        need((row.get("name", name), row["version"], row["resolved"], row["integrity"],
              tuple(sorted(row.get("dependencies", {})))) ==
             (expected.name, expected.version, expected.resolved, expected.sri, expected.lock_dependencies),
             "lock-row")
    need(locked["node_modules/ssh2"]["optionalDependencies"] ==
         {"cpu-features": "~0.0.10", "nan": "^2.27.0"}, "lock-optional")
    need(not any(p.startswith("node_modules/" + name + "/node_modules/")
                 for p in locked for name in PACKAGES), "lock-nested")


def archive_name(name, root='package'):
    parts = name.split("/")
    return (1 <= len(parts) <= 16 and len(name) <= 210 and parts[0] == root and
            all(PATH_COMPONENT.fullmatch(p) and p not in (".", "..") for p in parts))


def tar_text(field, stage):
    head, zero, tail = field.partition(b"\x00")
    need(not zero or not any(tail), stage)
    need(all(32 <= c <= 126 for c in head), stage)
    return head.decode("ascii")


def tar_oct(field, bits=40):
    need(re.fullmatch(rb" *[0-7]{1,13}[\x00 ]*",field), "tar-physical-number")
    core = field.strip(b"\x00 ")
    value = int(core,8)
    need(0 <= value < 1 << bits, "tar-physical-number")
    return value


def pax_record(data):
    need(0 < len(data) <= 4096, "tar-pax")
    rows, at = {}, 0
    while at < len(data):
        space = data.find(b" ",at,min(at+6,len(data)))
        need(space > at and re.fullmatch(rb"[1-9][0-9]{0,3}",data[at:space]), "tar-pax")
        end = at+int(data[at:space])
        need(space+3 < end <= len(data) and data[end-1] == 10, "tar-pax")
        key, equals, value = data[space+1:end-1].partition(b"=")
        need(equals and key in (b"path",b"size",b"uid",b"gid",b"mtime",b"atime",b"ctime") and key not in rows
             and value and all(32 <= v <= 126 for v in value), "tar-pax")
        if key == b"path":
            decoded = value.decode("ascii")
            need(archive_name(decoded[:-1] if decoded.endswith("/") else decoded), "tar-pax")
        elif key in (b"size",b"uid",b"gid"):
            need(re.fullmatch(rb"(?:0|[1-9][0-9]{0,11})",value), "tar-pax")
        else:
            need(re.fullmatch(rb"-?(?:0|[1-9][0-9]{0,12})(?:\.[0-9]{1,9})?",value), "tar-pax")
        rows[key] = value
        at = end
    return rows


def physical_tar(raw, allow_cpu_archive_comment=False):
    """Check every raw header before stdlib TAR can consume hidden metadata records."""
    need(1024 <= len(raw) <= MAX_TAR and len(raw)%512==0,"tar-eof")
    expected, pending, at, count = [], None, 0, 0
    global_comment = None
    archive_root = 'package'
    while at+512 <= len(raw):
        header = raw[at:at+512]
        if not any(header):
            need(pending is None and len(raw)-at >= 1024 and not any(raw[at:]), "tar-eof")
            return tuple(expected),at
        count+=1
        need(count<=2*MAX_MEMBERS, "tar-physical-bound")
        magic = header[257:265]
        # The exact supported header family is POSIX/UStar; ordinary old no-magic
        # records are supported only when all extension/prefix bytes are reserved zero.
        need(magic==b"ustar\x0000" or not any(header[257:]), "tar-physical-format")
        recorded = tar_oct(header[148:156],24)
        need(recorded==sum(header[:148])+8*32+sum(header[156:]),"tar-physical-checksum")
        raw_size = tar_oct(header[124:136],32)
        start = at+512
        end = start + ((raw_size+511)//512)*512
        need(raw_size <= MAX_MEMBER and start <= end <= len(raw) and not any(raw[start+raw_size:end]), "tar-physical-length")
        name = tar_text(header[:100],"tar-physical-name")
        prefix = tar_text(header[345:500],"tar-physical-name")
        full = prefix+"/"+name if prefix else name
        typ=header[156:157]
        need(not any(header[157:257]), "tar-physical-link")
        if typ==b"g":
            # The frozen cpu-features archive has exactly one inert Git archive
            # comment. No global key capable of changing a member is admitted.
            need(allow_cpu_archive_comment and count==1 and magic==b"ustar\x0000" and
                 1<=len(full)<=180 and re.fullmatch(r"[A-Za-z0-9_@./-]+",full),
                 "tar-physical-type")
            comment=re.fullmatch(rb"52 comment=([a-f0-9]{40})\n",raw[start:start+raw_size])
            need(comment is not None,"tar-global-comment")
            global_comment=comment.group(1).decode("ascii")
        elif typ==b"x":
            need(global_comment is None,"tar-global-comment")
            # Carrier name is never used as an inventory member or traversed.
            need(pending is None and 1<=len(full)<=180 and re.fullmatch(r"[A-Za-z0-9_@./-]+",full),
                 "tar-pax")
            pending=pax_record(raw[start:start+raw_size])
        else:
            need(typ in (b"0",b"\x00",b"5") and len(expected)<MAX_MEMBERS, "tar-physical-type")
            logical=full[:-1] if typ==b"5" and full.endswith("/") else full
            if global_comment is not None and not expected:
                # Only the exact bound archive may establish its different top
                # directory, via an explicit first physical zero-sized dir.
                need(typ==b"5" and not raw_size and not prefix and "/" not in logical and
                     archive_name(logical,logical), "tar-physical-name")
                archive_root=logical
            need(archive_name(logical,archive_root) and (typ!=b"5" or not raw_size),
                 "tar-physical-name")
            metadata={} if global_comment is None else {"comment":global_comment}
            for field,value in (pending or {}).items():
                if field==b"path":
                    want=value.decode("ascii")
                    need(want==full or typ==b"5" and want==logical,"tar-pax-override")
                elif field==b"size":
                    need(int(value)==raw_size,"tar-pax-override")
                elif field==b"uid":
                    need(int(value)==tar_oct(header[108:116],32),"tar-pax-override")
                elif field==b"gid":
                    need(int(value)==tar_oct(header[116:124],32),"tar-pax-override")
                metadata[field.decode("ascii")]=value.decode("ascii")
            expected.append((logical,typ,raw_size,start,metadata))
            pending=None
        at=end
    raise RuntimeClosureRefusal("tar-eof")


def parse_package(package, expected, raw):
    need(type(raw) is bytes and 0 < len(raw) <= MAX_ARCHIVE, "archive-size")
    need(expected.sri == "sha512-" + base64.b64encode(sha512(raw).digest()).decode("ascii"), "archive-pin")
    inflater = zlib.decompressobj(31)
    payload = inflater.decompress(raw, MAX_TAR + 1)
    need(0 < len(payload) <= MAX_TAR and inflater.eof and not inflater.unused_data and
         not inflater.unconsumed_tail, "tar-gzip")
    allow_comment = (package == "cpu-features" and expected is PACKAGES["cpu-features"] and
        expected.sri == "sha512-9IkYqtX3YHPCzoVg1Py+o9057a3i0fp7S530UWokCSaFVTc7CwXPRiOjRjBQQ18ZCNafx78YfnG+HALxtVmOGA==")
    members, boundary = physical_tar(payload, allow_comment)
    archive_root = (members[0][0] if members and "comment" in members[0][4] else "package")
    found, seen, visits = {}, set(), 0
    with tarfile.open(fileobj=BytesIO(payload), mode="r:", errorlevel=2) as package_tar:
        for i, row in enumerate(package_tar):
            need(i < len(members), "tar-decoder-drift")
            name, kind, size, offset, metadata = members[i]
            need((row.name, row.type, row.size, row.offset_data, row.pax_headers) ==
                 (name, kind, size, offset, metadata), "tar-decoder-drift")
            visits += 1
            raw_name = row.name
            parts = raw_name.split("/")
            need(archive_name(raw_name,archive_root) and (len(parts) > 1 or row.isdir()), "member-name")
            key = "/".join(parts[1:])
            folded = key.lower()
            need(folded not in seen, "duplicate-member")
            seen.add(folded)
            need(row.isdir() or (row.type in (tarfile.REGTYPE, tarfile.AREGTYPE) and
                 0 <= row.size <= MAX_MEMBER), "member-type")
            # npm tar entry offsets belong to archived bytes, never to an extraction path.
            if row.isfile():
                need(not key.endswith(".node"), "unexpected-native-addon")
            if key not in expected.runtime_files:
                continue
            need(row.isfile() and key not in found, "selected-member")
            handle = package_tar.extractfile(row)
            need(handle is not None, "selected-member")
            with handle:
                body = handle.read(row.size + 1)
            need(len(body) == row.size and len(body) > 0, "selected-member")
            found[key] = body
        need(visits == len(members) and package_tar.offset == boundary, "tar-decoder-drift")
    need(set(found) == set(expected.runtime_files), "runtime-members")
    meta = strict_json(found["package.json"])
    need(meta.get("name") == expected.name and meta.get("version") == expected.version and
         meta.get("main") == expected.main and meta.get("type", "commonjs") == "commonjs",
         "runtime-package")
    need(tuple(sorted(meta.get("dependencies", {}))) == expected.lock_dependencies, "runtime-dependencies")
    return tuple(Member("node_modules/" + package + "/" + k, len(v), sha256(v).hexdigest(), v)
                 for k, v in sorted(found.items()))


def read_frozen_linux_app_local_ssh2(lock_bytes, verified_npm_cacache_fd):
    """Borrow only; no output writes, process execution or package install scripts."""
    try:
        verify_lock(lock_bytes)
        rows = []
        for name, expected in sorted(PACKAGES.items()):
            raw = cache_archive(verified_npm_cacache_fd, expected)
            rows.extend(parse_package(name, expected, raw))
        need(len(rows) == 38 and sum(r.size for r in rows) <= MAX_EMIT and
             len({r.rel for r in rows}) == len(rows), "closure-bound")
        return tuple(rows)
    except (OSError, UnicodeError, ValueError, TypeError, KeyError, tarfile.TarError, EOFError, zlib.error) as error:
        if isinstance(error, RuntimeClosureRefusal):
            raise
        raise RuntimeClosureRefusal("closure-unavailable") from None
