"""Dormant Linux-x64 existing-bytes checker. No CLI, writes, network, processes or signature claims."""

import base64
from contextlib import contextmanager
from dataclasses import dataclass
from hashlib import sha1, sha256, sha512
import fcntl
import io
import json
import os
import re
import stat
import struct
import sys
import tarfile
import types
import zipfile
import zlib

FROZEN = "25940ec4a53b9fc16b681b75ffb31ee156298476"
LOCK_SHA = "8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d"
WRAPPER_URL = "https://registry.npmjs.org/electron/-/electron-44.5.1.tgz"
SRI = "sha512-lx7AYoFIiyvEvgvpyWO9kOC60xtNPpiPZAth6Fmg9NutzpCAMLwpUlaBY2EXfZyIgUdzEmLMj9KvK0Vrokl1yQ=="
VERSION = "44.5.1"
ZIP_NAME = "electron-v44.5.1-linux-x64.zip"
ZIP_SHA = "5bcd217611d6843ececd6c9e9c1fcd1da3ab066c43d8b1a9e4b44689a1fba6f5"
SSH_READER = "7984e80331d70a2bee690098229f35fdb154e274"
SSH_READER_SHA256 = "842c540559463cfbbb03c344c9404aaa97c38bb8208ef7269c88189435b8b6bb"
SSH_CATALOG = (
    "node_modules/asn1/lib/ber/errors.js",
    "node_modules/asn1/lib/ber/index.js",
    "node_modules/asn1/lib/ber/reader.js",
    "node_modules/asn1/lib/ber/types.js",
    "node_modules/asn1/lib/ber/writer.js",
    "node_modules/asn1/lib/index.js",
    "node_modules/asn1/package.json",
    "node_modules/bcrypt-pbkdf/index.js",
    "node_modules/bcrypt-pbkdf/package.json",
    "node_modules/cpu-features/lib/index.js",
    "node_modules/cpu-features/package.json",
    "node_modules/safer-buffer/dangerous.js",
    "node_modules/safer-buffer/package.json",
    "node_modules/safer-buffer/safer.js",
    "node_modules/ssh2/lib/Channel.js",
    "node_modules/ssh2/lib/agent.js",
    "node_modules/ssh2/lib/client.js",
    "node_modules/ssh2/lib/http-agents.js",
    "node_modules/ssh2/lib/index.js",
    "node_modules/ssh2/lib/keygen.js",
    "node_modules/ssh2/lib/protocol/Protocol.js",
    "node_modules/ssh2/lib/protocol/SFTP.js",
    "node_modules/ssh2/lib/protocol/constants.js",
    "node_modules/ssh2/lib/protocol/crypto.js",
    "node_modules/ssh2/lib/protocol/crypto/poly1305.js",
    "node_modules/ssh2/lib/protocol/handlers.js",
    "node_modules/ssh2/lib/protocol/handlers.misc.js",
    "node_modules/ssh2/lib/protocol/kex.js",
    "node_modules/ssh2/lib/protocol/keyParser.js",
    "node_modules/ssh2/lib/protocol/node-fs-compat.js",
    "node_modules/ssh2/lib/protocol/utils.js",
    "node_modules/ssh2/lib/protocol/zlib.js",
    "node_modules/ssh2/lib/server.js",
    "node_modules/ssh2/lib/utils.js",
    "node_modules/ssh2/package.json",
    "node_modules/tweetnacl/nacl-fast.js",
    "node_modules/tweetnacl/nacl.js",
    "node_modules/tweetnacl/package.json",
)
RUNTIME_MAX = 512 * 1024 * 1024
APP_MAX = 96 * 1024 * 1024
ZIP_LIMIT = 128 * 1024 * 1024
REQUIRED_APP = {"package.json", "dist-electron/main.cjs", "dist-electron/preload.cjs", "dist/index.html"}
SAFE = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9_.-]{0,79}")
H64 = re.compile(r"[a-f0-9]{64}")
H40 = re.compile(r"[a-f0-9]{40}")
RD = os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW | os.O_CLOEXEC
DD = RD | os.O_DIRECTORY
L = struct.Struct("<4s5H3L2H")
E = struct.Struct("<4s4H2LH")
CHUNK = 1024 * 1024


class Refusal(ValueError):
    """Only constant categories; do not relay underlying exceptions, names or identities."""


def need(ok, stage):
    if not ok:
        raise Refusal(stage)


@dataclass(frozen=True)
class Borrow:
    parent: int
    name: str
    fd: int


@dataclass(frozen=True)
class Pin:
    rel: str
    sha256: str
    size: int


@dataclass(frozen=True)
class AppSelection:
    # Caller-selected byte pins and metadata, never from the incoming JSON itself.
    # This value, like a Borrow, conveys no outer job or cache custody.
    checkout: str
    sourceTree: str
    emitterSHA256: str
    planSHA256: str
    recordSHA256: str
    run: int
    attempt: int
    job: int


def plain_name(n):
    return type(n) is str and SAFE.fullmatch(n) and not n.endswith(".")


def relative(p):
    return type(p) is str and len(p) <= 230 and 1 <= len(p.split("/")) <= 8 and all(
        plain_name(part) for part in p.split("/"))


def stamp(s):
    return (s.st_dev, s.st_ino, s.st_mode, s.st_uid, s.st_gid, s.st_nlink, s.st_size, s.st_mtime_ns, s.st_ctime_ns)


def rw(s, directory=False):
    return (s.st_ino > 0 and s.st_dev > 0 and s.st_uid == os.getuid() and os.getuid() == os.geteuid() != 0
            and not s.st_mode & 0o7022
            and (stat.S_ISDIR(s.st_mode) if directory else
                 stat.S_ISREG(s.st_mode) and s.st_nlink == 1 and bool(s.st_mode & 0o400)))


class Anchored:
    def __init__(self, b, limit, directory=False):
        need(type(b) is Borrow and plain_name(b.name) and type(b.fd) is int and type(b.parent) is int
             and 2 < b.parent <= 0x7fffffff and 2 < b.fd <= 0x7fffffff and b.fd != b.parent, "anchor")
        need(all((fcntl.fcntl(fd,fcntl.F_GETFL) & (os.O_ACCMODE|os.O_PATH))==os.O_RDONLY
                 for fd in (b.parent,b.fd)),"anchor-access")
        self.b = b
        self.parent = os.fstat(b.parent)
        self.s = os.fstat(b.fd)
        self.directory = directory
        need(rw(self.parent, True) and stat.S_IMODE(self.parent.st_mode) == 0o700
             and rw(self.s, directory) and self.parent.st_dev == self.s.st_dev
             and ((stat.S_IMODE(self.s.st_mode) == 0o700) if directory else 0 < self.s.st_size <= limit), "anchor")
        self.check()

    def check(self):
        b = self.b
        need(stamp(os.fstat(b.parent)) == stamp(self.parent) and stamp(os.fstat(b.fd)) == stamp(self.s)
             and stamp(os.stat(b.name, dir_fd=b.parent, follow_symlinks=False)) == stamp(self.s), "anchor-changed")

    def small(self, limit):
        self.check()
        n = self.s.st_size
        need(0 < n <= limit, "small-bound")
        buf = read_at(self.b.fd, 0, n)
        self.check()
        return buf


def read_at(fd, position, count):
    need(type(position) is int and type(count) is int and position >= 0 and 0 <= count <= CHUNK, "read-bound")
    data = bytearray()
    while len(data) < count:
        line = os.pread(fd, count - len(data), position + len(data))
        need(bool(line), "read-short")
        data.extend(line)
    return bytes(data)


def streamed_hash(fd, limit, algo=sha256):
    dig = algo()
    for i in range(0, limit, CHUNK):
        dig.update(read_at(fd, i, min(CHUNK, limit-i)))
    return dig


def closed_object(pairs):
    out = {}
    for k, v in pairs:
        need(k not in out, "json-duplicate")
        out[k] = v
    return out


def reject_constant(_value):
    raise Refusal("json-value")


def json_obj(raw):
    d = json.loads(raw.decode("utf-8", errors="strict"), object_pairs_hook=closed_object,
                   parse_constant=reject_constant)
    need(type(d) is dict, "json-shape")
    return d


def lock_row(raw):
    need(sha256(raw).hexdigest() == LOCK_SHA, "lock-digest")
    lock = json_obj(raw)
    row = lock.get("packages", {}).get("node_modules/electron", {})
    need(type(row) is dict and row.get("version") == VERSION and row.get("resolved") == WRAPPER_URL
         and row.get("integrity") == SRI, "wrapper-selection")


def tar_text(field, stage):
    head, zero, tail = field.partition(b"\x00")
    need(not zero or not any(tail), stage)
    need(all(32 <= c <= 126 for c in head), stage)
    return head.decode("ascii")


def tar_oct(field, bits=40):
    need(re.fullmatch(rb" *[0-7]{1,13}[\x00 ]*",field), "wrapper-physical-number")
    core = field.strip(b"\x00 ")
    value = int(core,8)
    need(0 <= value < 1 << bits, "wrapper-physical-number")
    return value


def pax_record(data):
    need(0 < len(data) <= 4096, "wrapper-pax")
    rows, at = {}, 0
    while at < len(data):
        space = data.find(b" ",at,min(at+6,len(data)))
        need(space > at and re.fullmatch(rb"[1-9][0-9]{0,3}",data[at:space]), "wrapper-pax")
        end = at+int(data[at:space])
        need(space+3 < end <= len(data) and data[end-1] == 10, "wrapper-pax")
        key, equals, value = data[space+1:end-1].partition(b"=")
        need(equals and key in (b"path",b"size",b"uid",b"gid",b"mtime",b"atime",b"ctime") and key not in rows
             and value and all(32 <= v <= 126 for v in value), "wrapper-pax")
        if key == b"path":
            decoded = value.decode("ascii")
            need(relative(decoded[:-1] if decoded.endswith("/") else decoded), "wrapper-pax")
        elif key in (b"size",b"uid",b"gid"):
            need(re.fullmatch(rb"(?:0|[1-9][0-9]{0,11})",value), "wrapper-pax")
        else:
            need(re.fullmatch(rb"-?(?:0|[1-9][0-9]{0,12})(?:\.[0-9]{1,9})?",value), "wrapper-pax")
        rows[key] = value
        at = end
    return rows


def physical_tar(raw):
    """Check every raw header before stdlib TAR can consume hidden metadata records."""
    need(1024 <= len(raw) <= 8*1024*1024 and len(raw)%512==0,"wrapper-eof")
    expected, pending, at, count = [], None, 0, 0
    while at+512 <= len(raw):
        header = raw[at:at+512]
        if not any(header):
            need(pending is None and len(raw)-at >= 1024 and not any(raw[at:]), "wrapper-eof")
            return tuple(expected),at
        count+=1
        need(count<=192, "wrapper-physical-bound")
        magic = header[257:265]
        # The exact supported header family is POSIX/UStar; ordinary old no-magic
        # records are supported only when all extension/prefix bytes are reserved zero.
        need(magic==b"ustar\x0000" or not any(header[257:]), "wrapper-physical-format")
        recorded = tar_oct(header[148:156],24)
        need(recorded==sum(header[:148])+8*32+sum(header[156:]),"wrapper-physical-checksum")
        raw_size = tar_oct(header[124:136],32)
        start = at+512
        end = start + ((raw_size+511)//512)*512
        need(start <= end <= len(raw) and not any(raw[start+raw_size:end]), "wrapper-physical-length")
        name = tar_text(header[:100],"wrapper-physical-name")
        prefix = tar_text(header[345:500],"wrapper-physical-name")
        full = prefix+"/"+name if prefix else name
        typ=header[156:157]
        need(not any(header[157:257]), "wrapper-physical-link")
        if typ==b"x":
            # Carrier name is never used as an inventory member or traversed.
            need(pending is None and 1<=len(full)<=180 and re.fullmatch(r"[A-Za-z0-9_@./-]+",full),
                 "wrapper-pax")
            pending=pax_record(raw[start:start+raw_size])
        else:
            need(typ in (b"0",b"\x00",b"5") and len(expected)<96, "wrapper-physical-type")
            logical=full[:-1] if typ==b"5" and full.endswith("/") else full
            need(relative(logical) and logical.split("/")[0]=="package" and (typ!=b"5" or not raw_size),
                 "wrapper-physical-name")
            metadata={}
            for field,value in (pending or {}).items():
                if field==b"path":
                    want=value.decode("ascii")
                    need(want==full or typ==b"5" and want==logical,"wrapper-pax-override")
                elif field==b"size":
                    need(int(value)==raw_size,"wrapper-pax-override")
                elif field==b"uid":
                    need(int(value)==tar_oct(header[108:116],32),"wrapper-pax-override")
                elif field==b"gid":
                    need(int(value)==tar_oct(header[116:124],32),"wrapper-pax-override")
                metadata[field.decode("ascii")]=value.decode("ascii")
            expected.append((logical,typ,raw_size,start,metadata))
            pending=None
        at=end
    raise Refusal("wrapper-eof")


def checksum_member(compressed, expected_sri, wanted_name, wanted_hash):
    actual = "sha512-" + base64.b64encode(sha512(compressed).digest()).decode("ascii")
    need(actual == expected_sri, "wrapper-sri")
    gzip = zlib.decompressobj(31)
    raw = gzip.decompress(compressed, 8 * 1024 * 1024 + 1)
    need(0 < len(raw) <= 8 * 1024 * 1024 and gzip.eof and not gzip.unused_data and not gzip.unconsumed_tail,
         "wrapper-gzip")
    records, boundary = physical_tar(raw)
    hashes, seen, visits = None, set(), 0
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as archive:
        for index, m in enumerate(archive):
            need(index < len(records), "wrapper-decoder-drift")
            name,typ,size,offset,metadata = records[index]
            need((m.name,m.type,m.size,m.offset_data,m.pax_headers)==(name,typ,size,offset,metadata),
                 "wrapper-decoder-drift")
            visits+=1
            need(relative(m.name) and m.name.split("/")[0] == "package"
                 and m.name.lower() not in seen
                 and (m.type in (tarfile.REGTYPE, tarfile.AREGTYPE) or m.isdir()), "wrapper-member")
            seen.add(m.name.lower())
            if m.name == "package/checksums.json":
                need(m.isreg() and 0 < m.size <= 16384 and hashes is None, "wrapper-checksums")
                with archive.extractfile(m) as entry:
                    hashes = json_obj(entry.read(16385))
        # No trailing non-zero payload after the last accepted TAR member.
        need(visits==len(records) and archive.offset==boundary,"wrapper-decoder-drift")
    need(type(hashes) is dict and 1 <= len(hashes) <= 180 and all(
        type(k) is str and len(k) <= 180 and SAFE.fullmatch(k) and type(v) is str and H64.fullmatch(v)
        for k,v in hashes.items()) and hashes.get(wanted_name) == wanted_hash, "wrapper-checksum-expected")


class Cursor(io.RawIOBase):
    # Private positional reader: never close or advance the caller's file descriptor.
    def __init__(self, fd, size):
        self.fd, self.size, self.pos = fd, size, 0

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, n, whence=0):
        need(whence in (0,1,2), "zip-seek")
        position = (0, self.pos, self.size)[whence] + n
        need(0 <= position <= self.size, "zip-seek")
        self.pos = position
        return self.pos

    def read(self, n=-1):
        count = self.size-self.pos if n < 0 else min(n, self.size-self.pos)
        buf = read_at(self.fd, self.pos, count)
        self.pos += count
        return buf


def extras(raw):
    need(len(raw) <= 512, "zip-extra")
    seen, at = set(), 0
    while at < len(raw):
        need(len(raw)-at >= 4, "zip-extra")
        k, n = struct.unpack_from("<HH", raw, at)
        need(k in (0x5455,0x7875,0x5855,0x000a) and k not in seen and n <= len(raw)-at-4, "zip-extra")
        seen.add(k)
        at += 4+n


def elf_x64(h, n):
    need(len(h)==64 and h[:7]==b"\x7fELF\x02\x01\x01" and h[7] in (0,3) and h[8:16]==bytes(8), "runtime-elf")
    kind, machine, version = struct.unpack_from("<HHI",h,16)
    offset = struct.unpack_from("<Q",h,32)[0]
    head, entry, count = struct.unpack_from("<HHH",h,52)
    need(kind in (2,3) and machine==62 and version==1 and head==64 and entry==56
         and 0<count<=128 and 64<=offset<=n-entry*count, "runtime-elf")


def zip_inventory(fd, size, expected_sha):
    need(22 < size <= ZIP_LIMIT and streamed_hash(fd,size).hexdigest()==expected_sha, "runtime-zip-digest")
    magic,disk,first,here,count,central,where,comment = E.unpack(read_at(fd,size-22,22))
    need(magic==b"PK\x05\x06" and disk==first==comment==0 and here==count and 1<=count<=1024
         and 1<=central<=CHUNK and where+central==size-22 and 0<where<size-22, "runtime-zip-eof")
    files, dirs, cases = {}, set(), set()
    at, total = 0, 0
    with Cursor(fd,size) as c, zipfile.ZipFile(c,"r",allowZip64=False) as archive:
        infos = archive.infolist()
        need(len(infos)==count and archive.start_dir==where and not archive.comment, "runtime-zip-directory")
        by_offset = sorted(infos,key=lambda row:row.header_offset)
        for k,m in enumerate(by_offset):
            end = by_offset[k+1].header_offset if k+1<len(by_offset) else where
            exact = m.orig_filename
            is_dir = exact.endswith("/")
            name = exact[:-1] if is_dir else exact
            mode = (m.external_attr >> 16) & 0xffff
            file_flag = bool(mode & 0o100)
            need(m.filename==exact and relative(name) and name.lower() not in cases and not m.comment and m.volume==0
                 and m.create_system==3 and not mode & 0o7022 and (stat.S_ISDIR(mode) if is_dir else
                 stat.S_ISREG(mode) and bool(mode & 0o400)) and m.flag_bits & ~0x808 == 0 and
                 m.compress_type in (zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED) and
                 at==m.header_offset and end>at and end<=where and 0<=m.file_size<=320*1024*1024,
                 "runtime-zip-member")
            cases.add(name.lower())
            extras(m.extra)
            h=L.unpack(read_at(fd,at,L.size))
            _,version,flags,method,_,_,crc,packed,unpacked,s_name,s_extra=h
            need(h[0]==b"PK\x03\x04" and flags==m.flag_bits and method==m.compress_type and
                 version==m.extract_version and s_name==len(exact) and s_extra<=512 and
                 L.size+s_name+s_extra<=end-at, "runtime-zip-local")
            key=read_at(fd,at+L.size,s_name)
            need(key==exact.encode("ascii"), "runtime-zip-local")
            extras(read_at(fd,at+L.size+s_name,s_extra))
            data=at+L.size+s_name+s_extra
            last=data+m.compress_size
            expected=(m.CRC,m.compress_size,m.file_size)
            if flags&8:
                need((crc,packed,unpacked) in ((0,0,0),expected) and end-last in (12,16), "runtime-zip-descriptor")
                fields=read_at(fd,last,end-last)
                if len(fields)==16:
                    need(fields[:4]==b"PK\x07\x08", "runtime-zip-descriptor")
                    fields=fields[4:]
                need(struct.unpack("<LLL",fields)==expected, "runtime-zip-descriptor")
            else:
                need(last==end and (crc,packed,unpacked)==expected, "runtime-zip-local")
            at=end
            total+=m.file_size
            need(total<=RUNTIME_MAX, "runtime-zip-budget")
            if is_dir:
                need(m.file_size==0 and m.CRC==0 and not (flags&8) and m.compress_size==0, "runtime-zip-directory")
                dirs.add(name)
            else:
                dig, n = sha256(), 0
                with archive.open(m,"r") as item:
                    if name=="electron":
                        need(file_flag,"runtime-executable")
                        head=item.read(64)
                        elf_x64(head,m.file_size)
                        dig.update(head)
                        n=len(head)
                    while True:
                        chunk=item.read(CHUNK)
                        if not chunk:
                            break
                        n+=len(chunk)
                        need(n<=m.file_size,"runtime-zip-member")
                        dig.update(chunk)
                need(n==m.file_size,"runtime-zip-member")
                files[name]=(Pin(name,dig.hexdigest(),n),file_flag)
        # Explicit or implicit directories occur only as containers of an exact file.
        implicit=tree_dirs(files)
        need(dirs<=implicit and at==where and "electron" in files and len(files)<=1024,"runtime-zip-inventory")
    return files


def tree_dirs(files):
    found, known = set(), {}
    for name in files:
        parts=name.split("/")
        for i in range(1,len(parts)+1):
            p="/".join(parts[:i])
            k=p.lower()
            need(k not in known or known[k]==p,"tree-alias")
            known[k]=p
            if i<len(parts):
                found.add(p)
    need(not found.intersection(files),"tree-shape")
    return found


@contextmanager
def opened(*args,**kw):
    fd=os.open(*args,**kw)
    try:
        yield fd
    finally:
        os.close(fd)


def actual_tree(root, files, cap, *, app_data_only=False):
    expected_dirs=tree_dirs(files)
    need(1<=len(files)<=2048 and len(expected_dirs)<=512 and sum(row[0].size for row in files.values())<=cap,
         "tree-budget")
    dev = root.s.st_dev
    previous={}
    expected_names={"":set(), **{d:set() for d in expected_dirs}}
    for x in set(files)|expected_dirs:
        p,_,n=x.rpartition("/")
        expected_names[p].add(n)
    leaves, directories=set(), set()
    objects={(root.s.st_dev,root.s.st_ino)}

    def walk(fd,p,second):
        prefix = p + "/" if p else ""
        start=os.fstat(fd)
        need(rw(start,True) and start.st_dev==dev,"tree-folder")
        stamp_path=stamp(start)
        if second:
            need(previous[p]==stamp_path,"tree-changed")
        else:
            previous[p]=stamp_path
        with opened(".",DD,dir_fd=fd) as own:
            need(stamp(os.fstat(own))==stamp_path,"tree-changed")
            with os.scandir(own) as scan:
                names=set()
                for row in scan:
                    need(len(names)<2048 and plain_name(row.name) and row.name not in names,"tree-entry")
                    names.add(row.name)
            need(names==expected_names[p],"tree-inventory")
            for n in sorted(names):
                child=prefix+n
                named=os.stat(n,dir_fd=own,follow_symlinks=False)
                is_dir=child in expected_dirs
                need((is_dir or child in files) and rw(named,is_dir) and named.st_dev==dev,"tree-entry")
                pin=stamp(named)
                key=(named.st_dev,named.st_ino)
                if not second:
                    need(key not in objects,"tree-physical-alias")
                    objects.add(key)
                with opened(n,DD if is_dir else RD,dir_fd=own) as live:
                    need(stamp(os.fstat(live))==pin,"tree-changed")
                    if is_dir:
                        if not second:
                            directories.add(child)
                        walk(live,child,second)
                    else:
                        wanted,execute=files[child]
                        need(wanted.size==named.st_size and
                             (execute is None or bool(named.st_mode & (0o111 if app_data_only else 0o100))==execute),
                             "tree-size-mode")
                        if second:
                            need(previous[child]==pin,"tree-changed")
                        else:
                            previous[child]=pin
                            need(streamed_hash(live,wanted.size).hexdigest()==wanted.sha256,"tree-digest")
                            leaves.add(child)
                        need(stamp(os.fstat(live))==pin,"tree-changed")
                need(stamp(os.stat(n,dir_fd=own,follow_symlinks=False))==pin,"tree-changed")
        need(stamp(os.fstat(fd))==stamp_path,"tree-changed")

    root.check()
    walk(root.b.fd,"",False)
    need(leaves==set(files) and directories==expected_dirs,"tree-inventory")
    walk(root.b.fd,"",True)
    root.check()
    return objects


def validate_app_selection(selected):
    need(type(selected) is AppSelection and type(selected.checkout) is str and H40.fullmatch(selected.checkout)
         and type(selected.sourceTree) is str and H40.fullmatch(selected.sourceTree)
         and type(selected.emitterSHA256) is str and H64.fullmatch(selected.emitterSHA256)
         and type(selected.planSHA256) is str and H64.fullmatch(selected.planSHA256)
         and type(selected.recordSHA256) is str and H64.fullmatch(selected.recordSHA256)
         and all(type(n) is int and 0<n<2**53 for n in (selected.run,selected.attempt,selected.job)),
         "app-selection")


def ssh_projection(members, selected):
    # Vendored rows come from the exact archive reader, not emitter-supplied manifest pins.
    # Matching bytes and selected scope metadata cannot establish the cache's job lineage.
    validate_app_selection(selected)
    need(type(members) is tuple and len(members)==len(SSH_CATALOG),
         "ssh-projection")
    rows, total = {}, 0
    for member,name in zip(members,SSH_CATALOG):
        need(member.rel==name and type(member.body) is bytes and type(member.size) is int and
             0<member.size<=4*1024*1024 and len(member.body)==member.size and
             type(member.sha256) is str and H64.fullmatch(member.sha256) and
             sha256(member.body).hexdigest()==member.sha256,"ssh-projection")
        total+=member.size
        need(total<=8*1024*1024,"ssh-projection")
        rows[name]=Pin(name,member.sha256,member.size)
    # recordSHA256 is intentionally not included: otherwise the emitter record containing
    # this receipt digest could not itself be independently pinned without a circular hash.
    selection={n:v for n,v in vars(selected).items() if n!="recordSHA256"}
    material={"archiveReaderGit":SSH_READER,"archiveReaderSHA256":SSH_READER_SHA256,
        "frozen":FROZEN,"lockSHA256":LOCK_SHA,"scope":selection,
        "rows":[vars(rows[k]) for k in SSH_CATALOG]}
    digest=sha256(b"hub-stock-cancel-structural-app-local-ssh-v1\x00"+
        json.dumps(material,sort_keys=True,separators=(",",":"),ensure_ascii=True).encode("ascii")).hexdigest()
    return rows,digest


def consume_exact_archive_reader(reader_anchor, cache, lock_bytes):
    # Use the two separately selected file identities, not module lookup, cwd, a callback
    # supplied by the emitter, ambient sys.path for this project module, or a claimed receipt.
    # Only this exact independently reviewed auxiliary Python source is loaded; no archived Python
    # or vendor module body is evaluated. The outer sterile job admits the Python tool/stdlib.
    need(sys.flags.isolated and sys.dont_write_bytecode,"ssh-verifier-host-policy")
    source=reader_anchor.small(32768)
    need(len(source)==17365 and sha256(source).hexdigest()==SSH_READER_SHA256 and
         sha1(b"blob "+str(len(source)).encode("ascii")+b"\x00"+source).hexdigest()==SSH_READER,
         "ssh-reader-preimage")
    reader_anchor.check()
    cache.check()
    private_name="_hub_a9_exact_readonly_archive_projection"
    need(private_name not in sys.modules,"ssh-reader-reentry")
    private=types.ModuleType(private_name)
    sys.modules[private_name]=private
    try:
        exec(compile(source,"<pinned-app-local-archive-reader>","exec"),private.__dict__)
        rows=private.read_frozen_linux_app_local_ssh2(lock_bytes,cache.b.fd)
        need(sys.modules.get(private_name) is private,"ssh-reader-continuity")
    except Exception:
        raise Refusal("ssh-archive-unconfirmed") from None
    finally:
        if sys.modules.get(private_name) is private:
            del sys.modules[private_name]
    reader_anchor.check()
    cache.check()
    return rows


def app_rows(raw, selected, archive_closure=None):
    validate_app_selection(selected)
    need(sha256(raw).hexdigest()==selected.recordSHA256,"app-selection")
    body=json_obj(raw)
    fields={"schema","frozen","checkout","sourceTree","emitterSHA256","planSHA256","run","attempt","job","files"}
    schema="same-job-stock-results-cancel-app-v1"
    ssh_rows={}
    if archive_closure is not None:
        ssh_rows,ssh_digest=archive_closure
        need(type(ssh_rows) is dict and tuple(ssh_rows)==SSH_CATALOG and
             type(ssh_digest) is str and H64.fullmatch(ssh_digest),"ssh-projection")
        fields|={"sshArchiveReaderGit","sshArchiveClosureSHA256"}
        schema="structural-stock-results-cancel-app-with-ssh-v1"
    need(set(body)==fields and body["schema"]==schema and body["frozen"]==FROZEN
         and all(type(body[label]) is type(value) and body[label]==value for label,value in vars(selected).items()
                 if label!="recordSHA256")
         and type(body["files"]) is list and 1<=len(body["files"])<=2048,"app-selection")
    if archive_closure is not None:
        need(body["sshArchiveReaderGit"]==SSH_READER and
             body["sshArchiveClosureSHA256"]==ssh_digest,"ssh-app-receipt")
    rows={}
    for row in body["files"]:
        need(type(row) is dict and set(row)=={"rel","sha256","size"} and relative(row["rel"]),
             "app-member")
        # Check every component, including renderer paths and directory names. This is a
        # path/type policy, not detection of arbitrary executable content behind asset names.
        need(all(not part.lower().endswith(".node") for part in row["rel"].split("/")),"app-native-path")
        need((row["rel"] in REQUIRED_APP or row["rel"].startswith("dist/") or row["rel"] in ssh_rows)
             and row["rel"] not in rows
             and type(row["sha256"]) is str and H64.fullmatch(row["sha256"]) and type(row["size"]) is int
             and 0<=row["size"]<=APP_MAX,"app-member")
        pin=Pin(row["rel"],row["sha256"],row["size"])
        if pin.rel in ssh_rows:
            need(pin==ssh_rows[pin.rel],"ssh-app-member")
        rows[pin.rel]=(pin,False)
    need({x for x in rows if x.startswith("node_modules/")}==set(ssh_rows),"ssh-app-inventory")
    need(REQUIRED_APP<=set(rows) and all(rows[p][0].size>0 for p in REQUIRED_APP),"app-inventory")
    tree_dirs(rows)
    return rows


def verify_existing_bytes(*,lock,wrapper,vendor_zip,runtime,app_record,app,expected_app):
    """Unqualified no-node_modules byte diagnostic; not an executable provider."""
    return _verify(lock,wrapper,vendor_zip,runtime,app_record,app,expected_app,None)


def verify_existing_bytes_with_ssh(*,lock,wrapper,vendor_zip,runtime,app_record,app,expected_app,
                                   archive_reader,borrowed_npm_cacache):
    """Structurally replay exact six-archive bytes; no job custody claim or no-module fallback."""
    need(type(archive_reader) is Borrow and type(borrowed_npm_cacache) is Borrow,"ssh-archive-anchor")
    return _verify(lock,wrapper,vendor_zip,runtime,app_record,app,expected_app,
                   (archive_reader,borrowed_npm_cacache))


def verify_emitted_app_with_ssh(*,lock,app_record,app,expected_app,archive_reader,borrowed_npm_cacache):
    """Structural app-only byte check; borrowed cache/linkage is not same-job custody."""
    try:
        need(sys.platform=="linux" and os.uname().machine=="x86_64","host-platform")
        validate_app_selection(expected_app)
        selected=tuple(Anchored(b,cap,isd) for b,cap,isd in (
            (lock,CHUNK,False),(app_record,CHUNK,False),(app,0,True),
            (archive_reader,32768,False),(borrowed_npm_cacache,0,True)))
        l,e,a,reader,cache=selected
        all_ids=[(x.s.st_dev,x.s.st_ino) for x in selected]
        need(len(set(all_ids))==len(all_ids),"anchor-alias")
        preimage=l.small(CHUNK)
        lock_row(preimage)
        closure=ssh_projection(consume_exact_archive_reader(reader,cache,preimage),expected_app)
        app_files=app_rows(e.small(CHUNK),expected_app,closure)
        ids=actual_tree(a,app_files,APP_MAX,app_data_only=True)
        need(not ids.intersection(all_ids[:2]+all_ids[3:]),"tree-cross-scope-alias")
        for x in selected:
            x.check()
        return {
            "state":"app-bytes-structurally-correlated-unqualified","releaseAcceptance":False,
            "sameJobCustodyVerified":False,"appNativeCodeAbsenceVerified":False,
            "vendorSignatureVerified":False,"loadedExecutableVerified":False,
            "appLocalSshArchiveMatched":True,
            "appFiles":tuple(pin for pin,_ in sorted(app_files.values(),key=lambda x:x[0].rel)),
        }
    except Refusal:
        raise
    except (OSError,ValueError,TypeError,KeyError,AttributeError,RuntimeError,EOFError,OverflowError,
            struct.error,tarfile.TarError,zipfile.BadZipFile,zlib.error):
        raise Refusal("existing-app-bytes-unconfirmed") from None


def _verify(lock,wrapper,vendor_zip,runtime,app_record,app,expected_app,ssh):
    """Read-only correlation only; not job custody, a provider, or a release gate."""
    try:
        need(sys.platform=="linux" and os.uname().machine=="x86_64","host-platform")
        validate_app_selection(expected_app)
        selected=tuple(Anchored(b,cap,isd) for b,cap,isd in (
            (lock,CHUNK,False),(wrapper,CHUNK,False),(vendor_zip,ZIP_LIMIT,False),
            (runtime,0,True),(app_record,CHUNK,False),(app,0,True)))
        l,w,z,r,e,a=selected
        if ssh is not None:
            reader,cache=Anchored(ssh[0],32768),Anchored(ssh[1],0,True)
            selected+=(reader,cache)
        all_ids=[(x.s.st_dev,x.s.st_ino) for x in selected]
        need(len(set(all_ids))==len(all_ids),"anchor-alias")
        preimage=l.small(CHUNK)
        lock_row(preimage)
        checksum_member(w.small(CHUNK),SRI,ZIP_NAME,ZIP_SHA)
        runtime_files=zip_inventory(z.b.fd,z.s.st_size,ZIP_SHA)
        z.check()
        closure=None
        if ssh is not None:
            closure=ssh_projection(consume_exact_archive_reader(reader,cache,preimage),expected_app)
        app_files=app_rows(e.small(CHUNK),expected_app,closure)
        runtime_ids=actual_tree(r,runtime_files,RUNTIME_MAX)
        app_ids=actual_tree(a,app_files,APP_MAX,app_data_only=True)
        need(not runtime_ids.intersection(app_ids) and
             not (runtime_ids|app_ids).intersection(all_ids[:3]+[all_ids[4]]+all_ids[6:]),"tree-cross-scope-alias")
        for x in selected:
            x.check()
        return {
            "state":("existing-bytes-structurally-correlated-unqualified" if ssh is not None else
                     "bytes-correlated-unqualified"), "releaseAcceptance":False,
            "sameJobCustodyVerified":False,"appNativeCodeAbsenceVerified":False,
            "vendorSignatureVerified":False, "loadedExecutableVerified":False,
            "appLocalSshArchiveMatched":ssh is not None,
            "runtimeFiles":tuple(pin for pin,_ in sorted(runtime_files.values(),key=lambda x:x[0].rel)),
            "appFiles":tuple(pin for pin,_ in sorted(app_files.values(),key=lambda x:x[0].rel)),
        }
    except Refusal:
        raise
    except (OSError,ValueError,TypeError,KeyError,AttributeError,RuntimeError,EOFError,OverflowError,
            struct.error,tarfile.TarError,zipfile.BadZipFile,zlib.error):
        raise Refusal("existing-bytes-unconfirmed") from None
