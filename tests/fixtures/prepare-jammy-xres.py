"""Admit a private Jammy x64 XRes development subset. No package installation."""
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
KEYRING = Path("/usr/share/keyrings/ubuntu-archive-keyring.gpg")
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


def fetch(relative, maximum, size=None, digest=None, base=BASE):
    allowed = {
        BASE: ("dists/jammy/InRelease", "dists/jammy/" + INDEX, POOL,
               "dists/jammy-updates/InRelease", "dists/jammy-updates/" + INDEX),
        SECURITY: ("dists/jammy-security/InRelease", "dists/jammy-security/" + INDEX),
    }
    need(base in allowed and relative in allowed[base])
    request = urllib.request.Request(base + relative, headers={"User-Agent": "Hub-XRes-admission"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
    with opener.open(request, timeout=20) as response:
        need(response.status == 200 and response.geturl() == base + relative)
        data = response.read(maximum + 1)
    need(0 < len(data) <= maximum)
    if size is not None:
        need(len(data) == size and sha(data) == digest)
    return data


def paragraphs(data):
    text = data.decode("utf-8", errors="strict")
    fields = {}
    current = None
    for line in text.split("\n"):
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


def unpack_index(data):
    reader = lzma.LZMADecompressor(format=lzma.FORMAT_XZ, memlimit=128 * 1024**2)
    output = reader.decompress(data, max_length=128 * 1024**2 + 1)
    need(reader.eof and not reader.unused_data and len(output) <= 128 * 1024**2)
    return output


def package_pin(index):
    fields = unique(row for row in paragraphs(index) if row.get("Package") == PACKAGE)
    need(fields["Architecture"] == "amd64" and fields["Version"] == VERSION)
    need(fields["Filename"] == POOL)
    return pin(fields["Size"], fields["SHA256"], 1024**2)


def require_no_superseding_package(index, selected):
    # A new or inconsistent XRes version in either current signed pocket needs review.
    for row in paragraphs(index):
        if row.get("Package") not in (PACKAGE, "libxres1"):
            continue
        need(row["Architecture"] == "amd64" and row["Version"] == VERSION)
        if row["Package"] == PACKAGE:
            need(row["Filename"] == POOL)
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
    phase = "admission-keyring-stat"
    key = KEYRING.lstat()
    phase = "admission-keyring-canonical"
    need(KEYRING.resolve(strict=True) == KEYRING)
    phase = "admission-keyring-type"
    need(stat.S_ISREG(key.st_mode))
    phase = "admission-keyring-owner"
    need(key.st_uid == 0)
    phase = "admission-keyring-mode"
    need(not key.st_mode & 0o022)
    phase = "signed-release"
    signed = root / "InRelease"
    release = root / "Release"
    write(signed, fetch("dists/jammy/InRelease", 1024**2))
    # Fresh private GNUPGHOME; no personal/system keyring import or configuration.
    gnupg = root / "gnupg"
    gnupg.mkdir(mode=0o700)
    run(["/usr/bin/gpgv", "--homedir", str(gnupg), "--keyring", str(KEYRING),
         "--output", str(release), str(signed)])
    need(release.is_file() and not release.is_symlink() and release.stat().st_size <= 1024**2)
    n, digest = index_pin(release.read_bytes())
    phase = "signed-index"
    index = unpack_index(fetch("dists/jammy/" + INDEX, 32 * 1024**2, n, digest))
    n, digest = package_pin(index)
    selected = (n, digest)
    for suite, base in (("jammy-updates", BASE), ("jammy-security", SECURITY)):
        phase = "current-pocket-release"
        signed_pocket = root / (suite + ".InRelease")
        release_pocket = root / (suite + ".Release")
        write(signed_pocket, fetch("dists/" + suite + "/InRelease", 1024**2, base=base))
        run(["/usr/bin/gpgv", "--homedir", str(gnupg), "--keyring", str(KEYRING),
             "--output", str(release_pocket), str(signed_pocket)])
        need(release_pocket.is_file() and not release_pocket.is_symlink() and
             release_pocket.stat().st_size <= 1024**2)
        pocket_size, pocket_hash = index_pin(release_pocket.read_bytes(), suite)
        phase = "current-pocket-index"
        pocket_index = unpack_index(fetch("dists/" + suite + "/" + INDEX,
                                         32 * 1024**2, pocket_size, pocket_hash, base=base))
        require_no_superseding_package(pocket_index, selected)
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
