"""Admit a private Jammy x64 XRes development subset. No package installation."""
import base64
import hashlib
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import io
import lzma
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys
import tarfile
import urllib.request

BASE = "https://archive.ubuntu.com/ubuntu/"
SECURITY = "https://security.ubuntu.com/ubuntu/"
INDEX = "main/binary-amd64/Packages.xz"
PACKAGE = "libxres-dev"
VERSION = "2:1.2.1-1"
POOL = "pool/main/libx/libxres/libxres-dev_1.2.1-1_amd64.deb"
# Canonical Chisel Jammy source, exact commit c97c41f8b3ad1eaf380dca9c5ecb01b3fc32bb65,
# chisel.yaml blob 67174913cd6c2d49825f5b0e13073b3caa89a697.
# Only the Ubuntu Archive 2018 public certificate; no runner keyring fallback.
KEY_FPR = "F6ECB3762474EDA9D21B7022871920D1991BC93C"
KEY_SHA256 = "5ebbeeb474034b1fa7e50abbe6f136e177fc826219e01f314b3623f7b3097e96"
KEY_SIZE = 1167
KEY_B64 = (
    "mQINBFufwdoBEADv/Gxytx/LcSXYuM0MwKojbBye81s0G1nEx+lz6VAUpIUZnbkq"
    "dXBHC+dwrGS/CeeLuAjPRLU8AoxE/jjvZVp8xFGEWHYdklqXGZ/gJfP5d3fIUBtZ"
    "HZEJl8B8m9pMHf/AQQdsC+YzizSG5t5Mhnotw044LXtdEEkx2t6Jz0OGrh+5Ioxq"
    "X7pZiq6Cv19BohaUioKMdp7ES6RYfN7ol6HSLFlrMXtVfh/ijpN9j3ZhVGVeRC8k"
    "KHQsJ5PkIbmvxBiUh7SJmfZUx0IQhNMaDHXfdZAGNtnhzzNReb1FqNLSVkrS/Pns"
    "AQzMhG1BDm2VOSF64jebKXffFqM5LXRQTeqTLsjUbbrqR6s/GCO8UF7jfUj6I7ta"
    "LygmsHO/JD4jpKRC0gbpUBfaiJyLvuepx3kWoqL3sN0LhlMI80+fA7GTvoOx4tpq"
    "VlzlE6TajYu+jfW3QpOFS5ewEMdL26hzxsZg/geZvTbArcP+OsJKRmhv4kNo6Ayd"
    "yHQ/3ZV/f3X9mT3/SPLbJaumkgp3Yzd6t5PeBu+ZQk/mN5WNNuaihNEV7llb1Zhv"
    "Y0Fxu9BVd/BNl0rzuxp3rIinB2TX2SCg7wE5xXkwXuQ/2eTDE0v0HlGntkuZjGow"
    "DZkxHZQSxZVOzdZCRVaX/WEFLpKa2AQpw5RJrQ4oZ/OfifXyJzP27o03wQARAQAB"
    "tEJVYnVudHUgQXJjaGl2ZSBBdXRvbWF0aWMgU2lnbmluZyBLZXkgKDIwMTgpIDxm"
    "dHBtYXN0ZXJAdWJ1bnR1LmNvbT6JAjgEEwEKACIFAlufwdoCGwMGCwkIBwMCBhUI"
    "AgkKCwQWAgMBAh4BAheAAAoJEIcZINGZG8k8LHMQAKS2cnxz/5WaoCOWArf5g6UH"
    "beOCgc5DBm0hCuFDZWWv427aGei3CPuLw0DGLCXZdyc5dqE8mvjMlOmmAKKlj1uG"
    "g3TYCbQWjWPeMnBPZbkFgkZoXJ7/6CB7bWRht1sHzpt1LTZ+SYDwOwJ68QRp7DRa"
    "Zl9Y6QiUbeuhq2DUcTofVbBxbhrckN4ZteLvm+/nG9m/ciopc66LwRdkxqfJ32Cy"
    "q+1TS5VaIJDG7DWziG+Kbu6qCDM4QNlg3LH7p14CrRxAbc4lvohRgsV4eQqsIcdF"
    "kuVY5HPPj2K8TqpY6STe8Gh0aprG1RV8ZKay3KSMpnyV1fAKn4fM9byiLzQAovC0"
    "LZ9MMMsrAS/45AvC3IEKSShjLFn1X1dRCiO6/7jmZEoZtAp53hkf8SMBsi78hVNr"
    "BumZwfIdBA1v22+LY4xQK8q4XCoRcA9G+pvzU9YVW7cRnDZZGl0uwOw7z9PkQBF5"
    "KFKjWDz4fCk+K6+YtGpovGKekGBb8I7EA6UpvPgqA/QdI0t1IBP0N06RQcs1fUaA"
    "QEtz6DGy5zkRhR4pGSZn+dFET7PdAjEK84y7BdY4t+U1jcSIvBj0F2B7LwRL7xGp"
    "SpIKi/ekAXLs117bvFHaCvmUYN7JVp1GMmVFxhIdx6CFm3fxG8QjNb5tere/YqK+"
    "uOgcXny1UlwtCUzlrSaP"
)
HEADER = "usr/include/X11/extensions/XRes.h"
ARCHIVE = "usr/lib/x86_64-linux-gnu/libXRes.a"
DIGEST = re.compile(r"[0-9a-f]{64}")
phase = "admission"


def need(ok):
    if not ok:
        raise ValueError("XRes admission refused")


def sha(data):
    return hashlib.sha256(data).hexdigest()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError("redirect")


def index_detail(detail, stage):
    # Only fixed caller labels; no response data or exception text.
    global phase
    if detail is not None:
        need(detail in ("base-index", "current-pocket-index"))
        phase = detail + "-" + stage


def fetch(relative, maximum, size=None, digest=None, base=BASE, detail=None):
    allowed = {
        BASE: ("dists/jammy/InRelease", "dists/jammy/" + INDEX, POOL,
               "dists/jammy-updates/InRelease", "dists/jammy-updates/" + INDEX),
        SECURITY: ("dists/jammy-security/InRelease", "dists/jammy-security/" + INDEX),
    }
    index_detail(detail, "route")
    need(base in allowed and relative in allowed[base])
    index_detail(detail, "open")
    request = urllib.request.Request(base + relative, headers={"User-Agent": "Hub-XRes-admission"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
    with opener.open(request, timeout=20) as response:
        index_detail(detail, "http")
        need(response.status == 200 and response.geturl() == base + relative)
        index_detail(detail, "read")
        data = response.read(maximum + 1)
    index_detail(detail, "bound")
    need(0 < len(data) <= maximum)
    if size is not None:
        index_detail(detail, "size")
        need(len(data) == size)
        index_detail(detail, "digest")
        need(sha(data) == digest)
    return data


def paragraphs(data, detail=None):
    index_detail(detail, "utf8")
    text = data.decode("utf-8", errors="strict")
    fields = {}
    current = None
    for line in text.split("\n"):
        index_detail(detail, "paragraph")
        if not line:
            if fields:
                yield fields
            fields, current = {}, None
            continue
        if line.startswith((" ", "\t")):
            need(current is not None)
            fields[current] += "\n" + line
            continue
        match = re.fullmatch(r"([A-Za-z0-9-]+):[ \t]*(.*)", line)
        need(match is not None and match[1] not in fields)
        current = match[1]
        fields[current] = match[2]
    if fields:
        yield fields


def unique(rows):
    result = list(rows)
    need(len(result) == 1)
    return result[0]


def pin(size, digest, cap):
    need(re.fullmatch(r"[1-9][0-9]{0,9}", size) and DIGEST.fullmatch(digest))
    n = int(size)
    need(n <= cap)
    return n, digest


def index_pin(release, suite="jammy"):
    fields = unique(paragraphs(release))
    need(fields["Origin"] == "Ubuntu" and fields["Label"] == "Ubuntu")
    need(suite in ("jammy", "jammy-updates", "jammy-security"))
    need(fields["Suite"] == suite and fields["Codename"] == "jammy")
    need("amd64" in fields["Architectures"].split() and "main" in fields["Components"].split())
    now = datetime.now(timezone.utc)
    stamp = parsedate_to_datetime(fields["Date"])
    need(stamp.tzinfo is not None and stamp <= now)
    if suite != "jammy":
        need(now - stamp <= timedelta(days=7))
    if "Valid-Until" in fields:
        expiry = parsedate_to_datetime(fields["Valid-Until"])
        need(expiry.tzinfo is not None and expiry > now and expiry >= stamp)
    rows = [row.split() for row in fields["SHA256"].splitlines() if row.strip()]
    entry = unique(row for row in rows if len(row) == 3 and row[2] == INDEX)
    return pin(entry[1], entry[0], 32 * 1024**2)


INDEX_COMPRESSED_CAP = 32 * 1024**2
INDEX_OUTPUT_CAP = 128 * 1024**2
INDEX_XZ_STREAM_CAP = 128
XZ_MAGIC = b"\xfd7zXZ\x00"
XZ_PADDING = re.compile(rb"\x00*")


def unpack_index(data, detail=None):
    # The caller already verified the whole compressed file against signed SHA256
    # and exact size. Decode every complete XZ Stream and its legal padding.
    index_detail(detail, "xz-input-bound")
    need(0 < len(data) <= INDEX_COMPRESSED_CAP)
    cursor, total, count = 0, 0, 0
    output = []
    while cursor < len(data):
        index_detail(detail, "xz-stream-cap")
        need(count < INDEX_XZ_STREAM_CAP)
        index_detail(detail, "xz-magic")
        need(data.startswith(XZ_MAGIC, cursor))
        index_detail(detail, "xz-create")
        reader = lzma.LZMADecompressor(format=lzma.FORMAT_XZ, memlimit=128 * 1024**2)
        index_detail(detail, "xz-decode")
        part = reader.decompress(memoryview(data)[cursor:], max_length=INDEX_OUTPUT_CAP - total + 1)
        index_detail(detail, "xz-bound")
        need(len(part) <= INDEX_OUTPUT_CAP - total)
        index_detail(detail, "xz-eof")
        need(reader.eof)
        index_detail(detail, "xz-check")
        # CHECK_NONE is legal XZ and was accepted previously. Whole-input
        # SHA256 is mandatory independently. An advertised check must be supported.
        need(reader.check in (lzma.CHECK_NONE, lzma.CHECK_CRC32, lzma.CHECK_CRC64,
                              lzma.CHECK_SHA256) and lzma.is_check_supported(reader.check))
        consumed = len(data) - cursor - len(reader.unused_data)
        index_detail(detail, "xz-progress")
        need(consumed >= 24 and consumed % 4 == 0)
        cursor += consumed
        total += len(part)
        output.append(part)
        count += 1
        del reader
        # Stream Padding occurs only after a complete Stream: zero or a
        # positive multiple of four binary zero bytes, never arbitrary suffixes.
        index_detail(detail, "xz-padding")
        padding_end = XZ_PADDING.match(data, cursor).end()
        need((padding_end - cursor) % 4 == 0)
        cursor = padding_end
        index_detail(detail, "xz-tail")
        need(cursor == len(data) or data.startswith(XZ_MAGIC, cursor))
    index_detail(detail, "xz-complete")
    need(cursor == len(data) and count > 0 and total <= INDEX_OUTPUT_CAP)
    return b"".join(output)


def package_pin(index, detail=None):
    rows = [row for row in paragraphs(index, detail) if row.get("Package") == PACKAGE]
    index_detail(detail, "package-unique")
    fields = unique(rows)
    index_detail(detail, "package-arch")
    need(fields["Architecture"] == "amd64")
    index_detail(detail, "package-version")
    need(fields["Version"] == VERSION)
    index_detail(detail, "package-path")
    need(fields["Filename"] == POOL)
    index_detail(detail, "package-pin")
    return pin(fields["Size"], fields["SHA256"], 1024**2)


def require_no_superseding_package(index, selected, detail=None):
    # A new or inconsistent XRes version in either current signed pocket needs review.
    for row in paragraphs(index, detail):
        if row.get("Package") not in (PACKAGE, "libxres1"):
            continue
        index_detail(detail, "package-arch")
        need(row["Architecture"] == "amd64")
        index_detail(detail, "package-version")
        need(row["Version"] == VERSION)
        if row["Package"] == PACKAGE:
            index_detail(detail, "package-path")
            need(row["Filename"] == POOL)
            index_detail(detail, "package-pin")
            need(pin(row["Size"], row["SHA256"], 1024**2) == selected)


def run(args, maximum=1024**2):
    # Only fixed distro commands; no shell or arbitrary command line.
    result = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, timeout=30, check=True,
                            env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"})
    need(len(result.stdout) <= maximum and len(result.stderr) <= 65536)
    return result.stdout


def write(path, content, mode=0o600):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    with os.fdopen(fd, "wb") as handle:
        handle.write(content)


def trusted_key(encoded=KEY_B64):
    data = base64.b64decode(encoded, validate=True)
    need(len(data) == KEY_SIZE and sha(data) == KEY_SHA256)
    need(data[:4] == b"\x99\x02\x0d\x04")
    # OpenPGP v4 primary key fingerprint; also pin the whole certificate SHA256.
    need(hashlib.sha1(data[:528]).hexdigest().upper() == KEY_FPR)
    return data


def directory_pin(path, uid):
    observed = path.lstat()
    need(path.resolve(strict=True) == path and stat.S_ISDIR(observed.st_mode) and
         observed.st_uid == uid and stat.S_IMODE(observed.st_mode) == 0o700)
    return observed.st_dev, observed.st_ino, observed.st_mode, observed.st_uid


def key_stamp(observed, uid):
    need(stat.S_ISREG(observed.st_mode) and observed.st_uid == uid and
         observed.st_nlink == 1 and stat.S_IMODE(observed.st_mode) == 0o400 and
         observed.st_size == KEY_SIZE)
    return (observed.st_dev, observed.st_ino, observed.st_mode, observed.st_uid,
            observed.st_nlink, observed.st_size, observed.st_mtime_ns, observed.st_ctime_ns)


def keyring_pin(path, uid):
    need(path.resolve(strict=True) == path)
    before = key_stamp(path.lstat(), uid)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    with os.fdopen(fd, "rb") as handle:
        need(key_stamp(os.fstat(handle.fileno()), uid) == before)
        data = handle.read(KEY_SIZE + 1)
        need(len(data) == KEY_SIZE and sha(data) == KEY_SHA256)
        need(key_stamp(os.fstat(handle.fileno()), uid) == before ==
             key_stamp(path.lstat(), uid))
    return before


def check_signature_status(output):
    lines = output.decode("ascii", errors="strict").splitlines()
    need(lines and all(line.startswith("[GNUPG:] ") for line in lines))
    rows = [line.split() for line in lines]
    need(all(len(row) >= 2 for row in rows))
    need(not any(row[1] in {"BADSIG", "ERRSIG", "NO_PUBKEY", "REVKEYSIG",
                            "EXPKEYSIG", "EXPSIG", "KEYEXPIRED", "SIGEXPIRED",
                            "KEYREVOKED", "FAILURE", "ERROR", "NODATA"} for row in rows))
    valid = unique(row for row in rows if row[1] == "VALIDSIG")
    # Exactly the selected primary key, not an implicitly selected subkey or signer.
    # RSA, SHA-256/384/512, ordinary text signature (OpenPGP class 01).
    need(len(valid) == 12 and valid[2] == KEY_FPR == valid[11] and
         valid[8] == "1" and valid[9] in ("8", "9", "10") and valid[10] == "01")
    good = unique(row for row in rows if row[1] == "GOODSIG")
    need(len(good) >= 3 and good[2] == KEY_FPR[-16:])


def verify_release(root, root_pin, gnupg, home_pin, keyring, key_pin, signed, release, uid):
    need(directory_pin(root, uid) == root_pin and directory_pin(gnupg, uid) == home_pin)
    need(keyring_pin(keyring, uid) == key_pin and not os.path.lexists(release))
    status = run(["/usr/bin/gpgv", "--homedir", str(gnupg), "--keyring", str(keyring),
                  "--status-fd", "1", "--output", str(release), str(signed)], 65536)
    check_signature_status(status)
    need(directory_pin(root, uid) == root_pin and directory_pin(gnupg, uid) == home_pin)
    need(keyring_pin(keyring, uid) == key_pin)
    need(release.is_file() and not release.is_symlink() and release.stat().st_size <= 1024**2)


def selected_members(tar_bytes):
    need(0 < len(tar_bytes) <= 1024**2)
    chosen = {}
    seen = set()
    with tarfile.open(fileobj=io.BytesIO(tar_bytes), mode="r:") as archive:
        for member in archive:
            name = member.name.removeprefix("./").rstrip("/")
            if not name and member.isdir():
                continue
            path = PurePosixPath(name)
            need(name and not path.is_absolute() and ".." not in path.parts and
                 str(path) == name and name not in seen and len(seen) < 128)
            seen.add(name)
            if name not in (HEADER, ARCHIVE):
                continue  # No filesystem extraction of any other entry.
            need(member.type in (tarfile.REGTYPE, tarfile.AREGTYPE) and not member.sparse and
                 0 < member.size <= 128 * 1024)
            data = archive.extractfile(member).read(member.size + 1)
            need(len(data) == member.size)
            chosen[name] = data
    need(set(chosen) == {HEADER, ARCHIVE})
    return chosen


def archive_abi(file):
    headers = run(["/usr/bin/readelf", "-h", str(file)]).decode("ascii", errors="strict")
    classes = re.findall(r"^\s*Class:\s*(.+)$", headers, re.M)
    machines = re.findall(r"^\s*Machine:\s*(.+)$", headers, re.M)
    types = re.findall(r"^\s*Type:\s*(.+)$", headers, re.M)
    need(0 < len(classes) == len(machines) == len(types) <= 64)
    need(all(c == "ELF64" for c in classes))
    need(all(m == "Advanced Micro Devices X86-64" for m in machines))
    need(all(t.startswith("REL ") for t in types))
    symbols = run(["/usr/bin/nm", "-g", "--defined-only", str(file)]).decode("ascii", errors="strict")
    for name in ("XResQueryClientIds", "XResGetClientPid", "XResClientIdsDestroy"):
        need(len(re.findall(r"^[0-9a-f]+\s+T\s+" + name + r"$", symbols, re.M)) == 1)


def main(root):
    global phase
    phase = "admission-user-arch"
    uid = os.getuid()
    need(uid > 0 and os.geteuid() == uid and os.uname().machine == "x86_64")
    phase = "admission-runner"
    need(os.environ.get("GITHUB_ACTIONS") == "true" and
         os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted" and
         os.environ.get("RUNNER_OS") == "Linux" and os.environ.get("RUNNER_ARCH") == "X64")
    phase = "admission-temp-resolve"
    root = Path(root)
    temp = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    phase = "admission-root-path"
    need(root.is_absolute() and root.parent == temp and not os.path.lexists(root))
    phase = "admission-root-create"
    os.umask(0o077)
    root.mkdir(mode=0o700)
    phase = "admission-root-canonical"
    need(root.resolve(strict=True) == root)
    phase = "admission-root-owner"
    need(root.stat().st_uid == uid)
    phase = "admission-root-mode"
    need(stat.S_IMODE(root.stat().st_mode) == 0o700)
    root_pin = directory_pin(root, uid)
    phase = "admission-keyring-source"
    key_data = trusted_key()
    phase = "admission-keyring-create"
    keyring = root / "ubuntu-archive-2018.gpg"
    write(keyring, key_data, 0o400)
    phase = "admission-keyring-readback"
    key_pin = keyring_pin(keyring, uid)
    phase = "admission-keyring-home"
    # Fresh private GNUPGHOME; no personal/system keyring import or configuration.
    gnupg = root / "gnupg"
    gnupg.mkdir(mode=0o700)
    home_pin = directory_pin(gnupg, uid)
    phase = "signed-release"
    signed = root / "InRelease"
    release = root / "Release"
    write(signed, fetch("dists/jammy/InRelease", 1024**2))
    verify_release(root, root_pin, gnupg, home_pin, keyring, key_pin, signed, release, uid)
    n, digest = index_pin(release.read_bytes())
    phase = "signed-index"
    index = unpack_index(fetch("dists/jammy/" + INDEX, 32 * 1024**2, n, digest,
                               detail="base-index"), "base-index")
    n, digest = package_pin(index, "base-index")
    selected = (n, digest)
    for suite, base in (("jammy-updates", BASE), ("jammy-security", SECURITY)):
        phase = "current-pocket-release"
        signed_pocket = root / (suite + ".InRelease")
        release_pocket = root / (suite + ".Release")
        write(signed_pocket, fetch("dists/" + suite + "/InRelease", 1024**2, base=base))
        verify_release(root, root_pin, gnupg, home_pin, keyring, key_pin,
                       signed_pocket, release_pocket, uid)
        pocket_size, pocket_hash = index_pin(release_pocket.read_bytes(), suite)
        phase = "current-pocket-index"
        pocket_index = unpack_index(fetch("dists/" + suite + "/" + INDEX,
                                         32 * 1024**2, pocket_size, pocket_hash, base=base,
                                         detail="current-pocket-index"), "current-pocket-index")
        require_no_superseding_package(pocket_index, selected, "current-pocket-index")
    phase = "package-digest"
    package = root / "libxres-dev.deb"
    write(package, fetch(POOL, 1024**2, n, digest))
    for field, expected in (("Package", PACKAGE), ("Version", VERSION), ("Architecture", "amd64")):
        need(run(["/usr/bin/dpkg-deb", "-f", str(package), field], 4096).decode("ascii").strip() == expected)
    phase = "package-members"
    members = selected_members(run(["/usr/bin/dpkg-deb", "--fsys-tarfile", str(package)]))
    need(b"XResQueryClientIds" in members[HEADER] and b"XResGetClientPid" in members[HEADER] and
         members[ARCHIVE].startswith(b"!<arch>\n"))
    for name, data in members.items():
        dest = root / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        write(dest, data)
        need(dest.resolve(strict=True) == dest and sha(dest.read_bytes()) == sha(data))
    phase = "archive-abi"
    archive_abi(root / ARCHIVE)
    print("HUB_XRES_SUBSET_AUTHENTICATED", flush=True)


if __name__ == "__main__":
    try:
        need(len(sys.argv) == 2)
        main(sys.argv[1])
    except Exception:
        print("HUB_XRES_SUBSET_REFUSED phase=" + phase, flush=True)
        raise SystemExit(1) from None
