"""Data-only public GitHub CLI candidate intake. Never install or execute gh."""
import datetime as dt
import email.utils
import hashlib
import http.client
import io
import lzma
import os
import platform
import re
import resource
import signal
import ssl
import stat
import struct
import subprocess
import tarfile
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit
import zlib

BRANCH = "refs/heads/ci/v060-verifier-candidate-apt-description-20261223"
PARENT = "25940ec4a53b9fc16b681b75ffb31ee156298476"
REPO = "brucerry/embedded-linux-diagnostic-hub"
BASE = "https://cli.github.com/packages/"
KEY_SHA = "6084d5d7bd8e288441e0e94fc6275570895da18e6751f70f057485dc2d1a811b"
PRIMARY = "7F38BBB59D064DBCB3D84D725612B36462313325"
INDEX = "main/binary-amd64/Packages.gz"
DEB_SHA = "76a64c047e63e296c7dc193ec56918dd852b6da8f1dbeeab5e60eb1faed01b7f"
DEB_SIZE = 15327042
TAR_SHA = "09e70fd99387e52be0194131aafbac111d3404970ccc0a936f77654bba5f691e"
TAR_SIZE = 15257291
TAR_URL = ("https://github.com/cli/cli/releases/download/v2.108.0/"
           "gh_2.108.0_linux_amd64.tar.gz")
TAR_MEMBER = "gh_2.108.0_linux_amd64/bin/gh"
MAX_RELEASE = 96 * 1024
MAX_STATUS = 24 * 1024
MAX_KEY = 16 * 1024
MAX_INDEX = 2 * 1024**2
MAX_INDEX_TEXT = 12 * 1024**2
MAX_ARCHIVE = 96 * 1024**2
MAX_MEMBER = 80 * 1024**2
MAX_AGE = 7 * 24 * 3600
SHA = re.compile(r"[0-9a-f]{64}\Z")
N = re.compile(r"(?:0|[1-9][0-9]{0,9})\Z")
OID = re.compile(r"[0-9a-f]{40}\Z")
PHASE = "admission"


def need(ok):
    if not ok:
        raise ValueError("bounded candidate admission refused")


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def identity(raw, size, expected):
    need(len(raw) == size and digest(raw) == expected)


def decimal(value):
    need(N.fullmatch(value))
    return int(value)


def https_parts(url, host):
    parts = urlsplit(url)
    need(0 < len(url) <= 4096 and
         all(33 <= ord(ch) <= 126 for ch in url) and "\\" not in url and
         parts.scheme == "https" and parts.netloc == host and
         not parts.fragment and parts.path.startswith("/") and
         not parts.path.startswith("//"))
    return parts


def response(url, host, cap, deadline, fixed_tar_hop=False):
    parts = https_parts(url, host)
    need(time.monotonic() < deadline)
    connection = http.client.HTTPSConnection(host, timeout=8, context=ssl.create_default_context())
    try:
        target = parts.path + ("?" + parts.query if parts.query else "")
        connection.request("GET", target,
                           headers={"Accept-Encoding": "identity", "User-Agent": "hub-data-intake/1"})
        with connection.getresponse() as result:
            need(time.monotonic() < deadline)
            if fixed_tar_hop:
                locations = result.headers.get_all("Location", [])
                need(result.status == 302 and len(locations) == 1)
                # Single protocol redirect for the exact immutable release asset, never
                # a retry/fallback or a location supplied by a signed index.
                redirect = locations[0]
                p = https_parts(redirect, "release-assets.githubusercontent.com")
                need(p.path.startswith("/github-production-release-asset/212613049/") and p.query)
                return redirect
            need(result.status == 200 and not result.headers.get_all("Location") and
                 result.headers.get_all("Content-Encoding", []) in ([], ["identity"]))
            clen = result.headers.get_all("Content-Length", [])
            coding = result.headers.get_all("Transfer-Encoding", [])
            need(len(clen) <= 1 and coding in ([], ["chunked"]) and not (clen and coding))
            expected = decimal(clen[0]) if clen else None
            need(expected is None or 0 < expected <= cap)
            body = bytearray()
            while True:
                need(time.monotonic() < deadline and len(body) <= cap)
                chunk = result.read1(min(65536, cap + 1 - len(body)))
                if not chunk:
                    break
                body.extend(chunk)
            need(0 < len(body) <= cap and (expected is None or len(body) == expected))
            return bytes(body)
    finally:
        connection.close()


def apt_get(relative, cap, deadline):
    need(relative in ("githubcli-archive-keyring.gpg", "dists/stable/InRelease",
                      "dists/stable/" + INDEX) or
         re.fullmatch(r"pool/main/g/gh/gh_2\.108\.0_amd64\.deb", relative))
    return response(BASE + relative, "cli.github.com", cap, deadline)


def fingerprint_signature(raw, now):
    global PHASE
    PHASE = "signed-release-status-frame"
    need(len(raw) <= MAX_STATUS and raw.endswith(b"\n"))
    PHASE = "signed-release-status-ascii"
    need(all(c == 10 or 32 <= c <= 126 for c in raw))
    lines = raw[:-1].decode("ascii").split("\n")
    seen = {}
    kinds = []
    allowed = {"NEWSIG", "KEY_CONSIDERED", "SIG_ID", "GOODSIG", "VALIDSIG",
               "PLAINTEXT", "VERIFICATION_COMPLIANCE_MODE"}
    PHASE = "signed-release-status-records"
    for line in lines:
        parts = line.split()
        need(line.startswith("[GNUPG:] ") and len(parts) >= 2 and parts[1] in allowed)
        kinds.append(parts[1])
        seen.setdefault(parts[1], []).append(parts[2:])
    PHASE = "signed-release-status-count"
    need(all(len(seen.get(name, [])) == 1 for name in ("PLAINTEXT", "NEWSIG", "GOODSIG", "VALIDSIG")) and
         len(seen.get("SIG_ID", [])) <= 1 and len(seen.get("VERIFICATION_COMPLIANCE_MODE", [])) <= 1)
    # GnuPG's cleartext armor adapter synthesizes a partial text literal, no
    # name, timestamp zero. GPGV --output reports that exact header before NEWSIG.
    PHASE = "signed-release-status-plaintext"
    need(lines[0] == "[GNUPG:] PLAINTEXT 74 0 ")
    PHASE = "signed-release-status-order"
    need(kinds[1] == "NEWSIG" and kinds.index("GOODSIG") < kinds.index("VALIDSIG") and
         ("SIG_ID" not in seen or 1 < kinds.index("SIG_ID") < kinds.index("GOODSIG")))
    # Optional post-verification status, not evidence of identity, validity or trust.
    PHASE = "signed-release-status-compliance"
    if "VERIFICATION_COMPLIANCE_MODE" in seen:
        need(lines[-1] == "[GNUPG:] VERIFICATION_COMPLIANCE_MODE 23" and
             kinds.index("VALIDSIG") < len(kinds) - 1)
    PHASE = "signed-release-status-count"
    valid = seen["VALIDSIG"][0]
    need(len(seen["GOODSIG"][0]) >= 1)
    PHASE = "signed-release-status-shape"
    need(len(valid) == 10)
    PHASE = "signed-release-status-primary"
    need(valid[-1] == PRIMARY)
    PHASE = "signed-release-status-signer"
    need(re.fullmatch(r"[0-9A-F]{40}", valid[0]) and
         seen["GOODSIG"][0][0] == valid[0][-16:])
    PHASE = "signed-release-status-signature"
    need(valid[4:6] == ["4", "0"] and
         valid[7] in {"8", "9", "10"} and valid[8] == "01")
    PHASE = "signed-release-status-time"
    signed = decimal(valid[2])
    expiry = decimal(valid[3])
    need(0 <= now - signed <= MAX_AGE and (expiry == 0 or now < expiry) and
         dt.datetime.fromtimestamp(signed, dt.timezone.utc).date().isoformat() == valid[1])
    return signed


def stat_token(s):
    return (s.st_dev, s.st_ino, s.st_uid, s.st_mode, s.st_nlink, s.st_size,
            s.st_mtime_ns, s.st_ctime_ns)


def pin_gpgv():
    global PHASE
    command = Path("/usr/bin/gpgv")
    for p in [command, *command.parents]:
        PHASE = "signed-release-gpgv-path-stat"
        s = p.lstat()
        want = stat.S_ISREG if p == command else stat.S_ISDIR
        PHASE = "signed-release-gpgv-path-type"
        need(want(s.st_mode))
        PHASE = "signed-release-gpgv-path-owner"
        need(s.st_uid == 0)
        PHASE = "signed-release-gpgv-path-mode"
        need(not s.st_mode & 0o7022)
    PHASE = "signed-release-gpgv-canonical"
    need(command.resolve(strict=True) == command)
    PHASE = "signed-release-gpgv-open"
    fd = os.open(command, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    try:
        PHASE = "signed-release-gpgv-fstat"
        before = os.fstat(fd)
        PHASE = "signed-release-gpgv-fd-type"
        need(stat.S_ISREG(before.st_mode) and before.st_uid == 0 and before.st_nlink == 1)
        PHASE = "signed-release-gpgv-fd-mode"
        need(before.st_mode & 0o100 and not before.st_mode & 0o7022)
        PHASE = "signed-release-gpgv-fd-size"
        need(0 < before.st_size <= 8 * 1024**2)
        PHASE = "signed-release-gpgv-fd-name"
        need(stat_token(command.lstat()) == stat_token(before))
        PHASE = "signed-release-gpgv-fd-elf"
        need(os.pread(fd, 4, 0) == b"\x7fELF")
        return command, fd, stat_token(before)
    except BaseException:
        os.close(fd)
        raise


def stable_file(root, name, data):
    path = root / name
    with path.open("xb") as f:
        need(f.write(data) == len(data))
    path.chmod(0o400)
    current = path.lstat()
    need(stat.S_ISREG(current.st_mode) and current.st_uid == os.getuid() and
         stat.S_IMODE(current.st_mode) == 0o400 and current.st_nlink == 1 and
         current.st_size == len(data) and path.resolve(strict=True) == path)
    return path, stat_token(current)


class GpgCustody:
    def __init__(self):
        self.child = None
        self.files = []
        self.inputs = []
        self.exe_fd = None
        self.signal_latched = False
        self.closure_allowed = True

    def interrupt(self, _sig, _frame):
        self.signal_latched = True


class RetainedGpgv(subprocess.Popen):
    def __init__(self, custody, cmd, **options):
        need(custody.child is None)
        # Retain even an incompletely constructed Popen if its spawn raises.
        custody.child = self
        super().__init__(cmd, **options)


def park_gpgv(custody):
    # custody deliberately remains strongly referenced by this frame.
    try:
        os.set_blocking(1, False)
        os.write(1, b"HUB_GH_CANDIDATE_REFUSED phase=signed-release-custody custody=uncertain executionAllowed=false\n")
    except BaseException:
        pass
    finally:
        # No automatic signal, reap attempt, retry, close, unlink, or action.
        # Hosted job disposal is external containment, not observed retirement.
        while True:
            try:
                time.sleep(60)
            except BaseException:
                pass


def await_gpgv_exit(child, deadline, interrupted, wait_pid=os.waitpid,
                    now=time.monotonic, sleep=time.sleep):
    pid = child.pid
    need(type(pid) is int and pid > 1 and child.returncode is None)
    while True:
        remaining = deadline - now()
        need(remaining > 0 and not interrupted())
        got, status = wait_pid(pid, os.WNOHANG)
        if got == pid:
            need(type(status) is int and 0 <= status <= 0xffff and
                 os.WIFEXITED(status) and status == os.WEXITSTATUS(status) << 8)
            # Only our exact waitpid result may acknowledge known retirement.
            # Disarm Popen's destructor poll without using its ECHILD fallback.
            child.returncode = os.WEXITSTATUS(status)
            need(now() < deadline and not interrupted())
            return child.returncode
        need(got == 0 and status == 0)
        sleep(min(0.025, remaining))


def observe_gpgv(custody, cmd, options, deadline, start=RetainedGpgv,
                 observe=await_gpgv_exit, park=park_gpgv, now=time.monotonic):
    need(custody.child is None and not custody.signal_latched and now() < deadline)
    try:
        custody.closure_allowed = False
        child = start(custody, cmd, **options)
        need(child is custody.child)
        result = observe(child, deadline, lambda: custody.signal_latched)
        need(type(result) is int and 0 <= result <= 255 and child.returncode == result)
        custody.closure_allowed = True
    except BaseException:
        # Start could have acquired a child even if the constructor raises.
        # Do not unwind the caller's resources even if refusal reporting fails.
        park(custody)
        raise AssertionError("custody park returned")
    return result


def hold_gpg_input(custody, path, token):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    custody.inputs.append((fd, path, token))
    need(stat_token(os.fstat(fd)) == token and stat_token(path.lstat()) == token)


def close_gpgv(custody):
    error = None
    for file in reversed(custody.files):
        try:
            file.close()
        except OSError as e:
            error = e
    for fd in [item[0] for item in reversed(custody.inputs)] + [custody.exe_fd]:
        if fd is not None:
            try:
                os.close(fd)
            except OSError as e:
                error = e
    if error is not None:
        global PHASE
        PHASE = "signed-release-custody-close"
    need(error is None)


def verify_release(inrelease, key, now, deadline):
    global PHASE
    PHASE = "signed-release-key-recheck"
    need(digest(key) == KEY_SHA)
    PHASE = "signed-release-header"
    need(inrelease.startswith(b"-----BEGIN PGP SIGNED MESSAGE-----\n"))
    cap = MAX_RELEASE * 2
    PHASE = "signed-release-output-limit-read"
    soft, hard = resource.getrlimit(resource.RLIMIT_FSIZE)
    need((soft == resource.RLIM_INFINITY or soft >= cap) and
         (hard == resource.RLIM_INFINITY or hard >= cap))
    # Restrict data output of the independent preinstalled GPG helper. No candidate
    # code, postinst, shell, keyring import or automatic process signal is used.
    PHASE = "signed-release-output-limit-set"
    resource.setrlimit(resource.RLIMIT_FSIZE, (cap, cap))
    PHASE = "signed-release-temp-resolve"
    declared = Path(os.environ["RUNNER_TEMP"])
    base = declared.resolve(strict=True)
    PHASE = "signed-release-temp-stat"
    bs = base.lstat()
    PHASE = "signed-release-temp-type"
    need(base.is_absolute() and stat.S_ISDIR(bs.st_mode))
    PHASE = "signed-release-temp-owner"
    need(bs.st_uid == os.getuid())
    PHASE = "signed-release-temp-mode"
    need(not bs.st_mode & 0o022)
    PHASE = "signed-release-private-create"
    root = Path(tempfile.mkdtemp(prefix="hub-gh-data.", dir=base))
    home = root / "home"
    home.mkdir(mode=0o700)
    PHASE = "signed-release-private-readback"
    root_token = stat_token(root.lstat())[:5]
    need(root.parent == base and root.resolve(strict=True) == root and
         stat.S_IMODE(root.lstat().st_mode) == 0o700)
    PHASE = "signed-release-key-file"
    key_path, key_id = stable_file(root, "public-keyring.gpg", key)
    PHASE = "signed-release-inrelease-file"
    input_path, input_id = stable_file(root, "candidate-InRelease", inrelease)
    custody = GpgCustody()
    previous = {}
    try:
        PHASE = "signed-release-key-hold"
        hold_gpg_input(custody, key_path, key_id)
        PHASE = "signed-release-inrelease-hold"
        hold_gpg_input(custody, input_path, input_id)
        command, exe_fd, exe_id = pin_gpgv()
        custody.exe_fd = exe_fd
        held = f"/proc/self/fd/{exe_fd}"
        PHASE = "signed-release-payload-open"
        out = (root / "release.payload").open("x+b")
        custody.files.append(out)
        PHASE = "signed-release-status-open"
        status = (root / "gpg.status").open("x+b")
        custody.files.append(status)
        status_fd = status.fileno()
        cmd = [str(command), "--homedir", str(home), "--keyring", str(key_path),
               "--status-fd", str(status_fd), "--output", "-", str(input_path)]
        PHASE = "signed-release-signal-admission"
        need(signal.getsignal(signal.SIGCHLD) == signal.SIG_DFL)
        for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP, signal.SIGQUIT):
            previous[sig] = signal.signal(sig, custody.interrupt)
        options = dict(executable=held, pass_fds=(exe_fd, status_fd), close_fds=True,
                       stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.DEVNULL,
                       cwd=root, env={"LANG": "C", "LC_ALL": "C", "HOME": str(home)})
        PHASE = "signed-release-gpgv-observe"
        result = observe_gpgv(custody, cmd, options, min(deadline, time.monotonic() + 15))
        PHASE = "signed-release-gpgv-exit"
        need(result == 0 and not custody.signal_latched)
        PHASE = "signed-release-gpgv-readback"
        need(stat_token(os.fstat(exe_fd)) == exe_id and stat_token(command.lstat()) == exe_id)
        PHASE = "signed-release-input-readback"
        need(all(stat_token(os.fstat(fd)) == token and stat_token(path.lstat()) == token
                 for fd, path, token in custody.inputs))
        PHASE = "signed-release-root-readback"
        need(stat_token(root.lstat())[:5] == root_token)
        PHASE = "signed-release-output-seek"
        out.seek(0)
        status.seek(0)
        # Output framing itself is bounded; non-status diagnostics refuse.
        PHASE = "signed-release-payload-read"
        payload = out.read(MAX_RELEASE + 1)
        PHASE = "signed-release-status-read"
        signed = fingerprint_signature(status.read(MAX_STATUS + 1), now)
        PHASE = "signed-release-payload-bound"
        need(0 < len(payload) <= MAX_RELEASE and not custody.signal_latched)
        return payload, signed
    finally:
        # Reached only before a possible start or after acknowledged normal exit.
        # Preserve custody even if the observation layer unexpectedly unwinds.
        if not custody.closure_allowed:
            park_gpgv(custody)
        try:
            close_gpgv(custody)
        finally:
            for sig, handler in previous.items():
                signal.signal(sig, handler)

def lines_ascii(raw):
    need(raw.endswith(b"\n") and all(b == 9 or b == 10 or 32 <= b <= 126 for b in raw))
    return raw.decode("ascii").splitlines()


def field(line):
    match = re.fullmatch(r"([A-Za-z][A-Za-z0-9-]{0,79}):(?: ([ -~]*))?", line)
    need(match)
    return match[1], match[2] or ""


def date_seconds(value):
    stamp = email.utils.parsedate_to_datetime(value)
    need(stamp and stamp.tzinfo is not None and stamp.utcoffset() == dt.timedelta(0))
    return int(stamp.timestamp())


def signed_index(release, signed_time, now):
    sections = {}
    active = None
    for line in lines_ascii(release):
        if line.startswith(" "):
            need(active and len(sections[active][1]) < 300)
            sections[active][1].append(line.strip())
        else:
            key, value = field(line)
            need(key not in sections and len(sections) < 40)
            sections[key] = (value, [])
            active = key
    for key, value in (("Origin", "gh"), ("Label", "gh"), ("Codename", "stable")):
        need(sections[key] == (value, []))
    for key, value in (("Architectures", "amd64"), ("Components", "main")):
        need(value in sections[key][0].split() and not sections[key][1])
    if "Suite" in sections:
        need(sections["Suite"] == ("stable", []))
    need(not sections["Date"][1])
    observed = date_seconds(sections["Date"][0])
    need(0 <= now - observed <= MAX_AGE and abs(signed_time - observed) <= 3600)
    if "Valid-Until" in sections:
        need(not sections["Valid-Until"][1] and now < date_seconds(sections["Valid-Until"][0]))
    need(sections["SHA256"][0] == "")
    matches = {}
    for row in sections["SHA256"][1]:
        h, size, path = row.split()
        need(SHA.fullmatch(h) and path not in matches)
        matches[path] = (decimal(size), h)
    size, h = matches[INDEX]
    need(0 < size <= MAX_INDEX)
    return size, h


def gunzip(raw, bound):
    decoder = zlib.decompressobj(wbits=16 + zlib.MAX_WBITS)
    out = decoder.decompress(raw, bound + 1)
    need(len(out) <= bound and decoder.eof and not decoder.unused_data and
         not decoder.unconsumed_tail)
    return out


def data_tar(name, raw):
    if name == "data.tar.gz":
        return gunzip(raw, MAX_ARCHIVE)
    if name == "data.tar.xz":
        decoder = lzma.LZMADecompressor(format=lzma.FORMAT_XZ, memlimit=64 * 1024**2)
        out = decoder.decompress(raw, max_length=MAX_ARCHIVE + 1)
        need(len(out) <= MAX_ARCHIVE and decoder.eof and not decoder.unused_data and decoder.check in
             (lzma.CHECK_CRC32, lzma.CHECK_CRC64, lzma.CHECK_SHA256))
        return out
    need(False)


# Debian control text is UTF-8. The exact pinned upstream GoReleaser
# description is the only non-ASCII line admitted in this signed index.
# It is informational only and is never part of package selection.
GH_DESCRIPTION = "GitHub\u2019s official command line tool."
GH_DESCRIPTION_LINE = ("Description: " + GH_DESCRIPTION).encode("utf-8")


def package_path(packages):
    global PHASE
    matches = []
    stanzas = 0
    current = {}
    active = False
    description_utf8 = False
    saw_gh = False
    saw_amd64 = False
    PHASE = "exact-package-frame"
    need(packages.endswith(b"\n"))
    for raw_line in [*packages[:-1].split(b"\n"), b""]:
        PHASE = "exact-package-description" if raw_line.startswith(b"Description:") else "exact-package-encoding"
        known_description = raw_line == GH_DESCRIPTION_LINE
        if known_description:
            line = ""
        else:
            need(all(c == 9 or 32 <= c <= 126 for c in raw_line))
            line = raw_line.decode("ascii")
        if not raw_line:
            if current:
                PHASE = "exact-package-stanza-bound"
                stanzas += 1
                need(stanzas <= 128)
                PHASE = "exact-package-description-context"
                need(not description_utf8 or current.get("Package") == "gh")
                if current.get("Package") == "gh":
                    saw_gh = True
                    if current.get("Architecture") == "amd64":
                        saw_amd64 = True
                        if current.get("Version") == "2.108.0":
                            matches.append(current)
            current = {}
            active = False
            description_utf8 = False
            continue
        if known_description:
            label, value = "Description", GH_DESCRIPTION
            description_utf8 = True
        elif line.startswith((" ", "\t")):
            PHASE = "exact-package-continuation"
            need(active and len(line) <= 4096)
            continue
        else:
            PHASE = "exact-package-field"
            label, value = field(line)
        PHASE = "exact-package-field-unique"
        need(label not in current and len(current) < 80)
        current[label] = value
        active = label in {"Description", "Description-md5"}
    PHASE = ("exact-package-name" if not saw_gh else
             "exact-package-architecture" if not saw_amd64 else
             "exact-package-version" if not matches else "exact-package-match-count")
    need(len(matches) == 1)
    row = matches[0]
    PHASE = "exact-package-size"
    need(row["Size"] == str(DEB_SIZE))
    PHASE = "exact-package-sha256"
    need(row["SHA256"] == DEB_SHA)
    PHASE = "exact-package-filename"
    need(row["Filename"] == "pool/main/g/gh/gh_2.108.0_amd64.deb")
    return row["Filename"]


def ar_data(raw):
    need(raw.startswith(b"!<arch>\n"))
    offset = 8
    members = {}
    while offset < len(raw):
        need(len(members) < 3 and len(raw) - offset >= 60)
        header = raw[offset:offset + 60]
        need(header[58:60] == b"\x60\n")
        name = header[:16].decode("ascii").strip().removesuffix("/")
        size = decimal(header[48:58].decode("ascii").strip())
        expected = ("debian-binary", ("control.tar.gz", "control.tar.xz"),
                    ("data.tar.gz", "data.tar.xz"))
        want = expected[len(members)]
        need((name == want if isinstance(want, str) else name in want) and
             name not in members and size > 0)
        start = offset + 60
        end = start + size
        offset = end + (size & 1)
        need(offset <= len(raw) and (not size & 1 or raw[end:offset] == b"\n"))
        members[name] = raw[start:end]
    need(offset == len(raw) and len(members) == 3 and members["debian-binary"] == b"2.0\n")
    name = next(k for k in members if k.startswith("data.tar."))
    return name, members[name]


def stored_member(tar, target, allow_dot):
    need(1024 <= len(tar) <= MAX_ARCHIVE and len(tar) % 512 == 0)
    found, names, tail = None, set(), 0
    with tarfile.open(fileobj=io.BytesIO(tar), mode="r:", errorlevel=2, ignore_zeros=False) as ar:
        for entry in ar:
            name = entry.name
            need(len(names) < 1024 and not entry.pax_headers and entry.sparse is None and
                 isinstance(name, str) and len(name) <= 255)
            if allow_dot and entry.isdir() and name == ".":
                name = ""
            elif allow_dot and name.startswith("./"):
                name = name[2:]
            need((name == "" and entry.isdir() and allow_dot and not names) or
                 (name and all(re.fullmatch(r"[A-Za-z0-9_.+-]+", c) and c not in (".", "..")
                               for c in name.split("/"))))
            need(name not in names and entry.offset_data == entry.offset + 512 and
                 entry.offset == tail and
                 (entry.type in (tarfile.REGTYPE, tarfile.AREGTYPE) or entry.isdir()) and
                 not entry.mode & 0o7022)
            names.add(name)
            tail = entry.offset_data + ((entry.size + 511) // 512) * 512
            need(0 <= entry.size <= MAX_MEMBER and tail <= len(tar) and
                 (not entry.isdir() or entry.size == 0) and
                 not any(memoryview(tar)[entry.offset_data + entry.size:tail]))
            if name == target:
                need(entry.type in (tarfile.REGTYPE, tarfile.AREGTYPE) and 64 <= entry.size <= MAX_MEMBER)
                found = tar[entry.offset_data:entry.offset_data + entry.size]
        need(tail + 1024 <= len(tar) and not any(memoryview(tar)[tail:]))
    need(found is not None)
    return found


def elf_x64_static(raw):
    need(len(raw) >= 64 and raw[:7] == b"\x7fELF\x02\x01\x01" and raw[7] in (0, 3))
    t, machine, version = struct.unpack_from("<HHI", raw, 16)
    phoff = struct.unpack_from("<Q", raw, 32)[0]
    ehsize, phsize, phnum = struct.unpack_from("<HHH", raw, 52)
    need(t in (2, 3) and machine == 62 and version == 1 and
         ehsize == 64 and phsize == 56 and 0 < phnum <= 64 and 64 <= phoff and
         phoff + phnum * phsize <= len(raw))
    kinds = [struct.unpack_from("<I", raw, phoff + i * phsize)[0] for i in range(phnum)]
    need(1 in kinds and 2 not in kinds and 3 not in kinds)


def main():
    global PHASE
    env = os.environ
    need(env["GITHUB_ACTIONS"] == "true" and env["RUNNER_ENVIRONMENT"] == "github-hosted" and
         env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_REF"] == BRANCH and
         env["GITHUB_RUN_ATTEMPT"] == "1" and env["HUB_CANDIDATE_PARENT"] == PARENT and
         OID.fullmatch(env["GITHUB_SHA"]) and
         env["GITHUB_WORKFLOW_SHA"] == env["GITHUB_SHA"] and
         platform.system() == "Linux" and platform.machine() == "x86_64" and os.getuid() > 0)
    os.umask(0o077)
    now = int(time.time())
    deadline = time.monotonic() + 90
    PHASE = "keyring"
    key = apt_get("githubcli-archive-keyring.gpg", MAX_KEY, deadline)
    need(digest(key) == KEY_SHA)
    PHASE = "signed-release-fetch"
    raw = apt_get("dists/stable/InRelease", MAX_RELEASE, deadline)
    release, signed = verify_release(raw, key, now, deadline)
    PHASE = "index-metadata"
    size, sha = signed_index(release, signed, now)
    PHASE = "index-data"
    index = apt_get("dists/stable/" + INDEX, size, deadline)
    identity(index, size, sha)
    PHASE = "exact-package-index-gzip"
    filename = package_path(gunzip(index, MAX_INDEX_TEXT))
    PHASE = "deb"
    deb = apt_get(filename, DEB_SIZE, deadline)
    identity(deb, DEB_SIZE, DEB_SHA)
    PHASE = "release-tar"
    redirect = response(TAR_URL, "github.com", TAR_SIZE, deadline, fixed_tar_hop=True)
    tar = response(redirect, "release-assets.githubusercontent.com", TAR_SIZE, deadline)
    identity(tar, TAR_SIZE, TAR_SHA)
    PHASE = "binary-equality"
    name, raw_data = ar_data(deb)
    from_deb = stored_member(data_tar(name, raw_data), "usr/bin/gh", True)
    from_tar = stored_member(gunzip(tar, MAX_ARCHIVE), TAR_MEMBER, False)
    need(from_deb == from_tar)
    elf_x64_static(from_tar)
    need(time.monotonic() < deadline and 0 <= int(time.time()) - now <= 90)
    print("HUB_GH_CANDIDATE_VENDOR_BYTES_MATCH executable-sha256=" + digest(from_tar) +
          " executable-bytes=" + str(len(from_tar)) + " executionAllowed=false releaseAcceptance=false")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("HUB_GH_CANDIDATE_REFUSED phase=" + PHASE + " executionAllowed=false", flush=True)
        raise SystemExit(1) from None
