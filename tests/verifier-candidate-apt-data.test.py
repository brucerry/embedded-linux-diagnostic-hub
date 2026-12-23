"""Pure fixture tests only. No download or GPG/CLI/ELF execution."""
import datetime as dt
import gzip
import io
import lzma
from pathlib import Path
import runpy
import signal
import struct
import tarfile

D = runpy.run_path(str(Path(__file__).resolve().with_name("verifier-candidate-apt-data.diagnostic.py")))
passed = 0


def ok(cond):
    global passed
    assert cond
    passed += 1


def refuse(fn, *args):
    global passed
    try:
        fn(*args)
    except (ValueError, KeyError, IndexError, OSError, tarfile.TarError):
        passed += 1
    else:
        raise AssertionError("fixture did not refuse")


now = int(dt.datetime(2026, 12, 23, 10, tzinfo=dt.timezone.utc).timestamp())
signed = now - 60
finger = "1" * 40
root = D["PRIMARY"]
plaintext = b"[GNUPG:] PLAINTEXT 74 0 \n"
compliance = b"[GNUPG:] VERIFICATION_COMPLIANCE_MODE 23\n"
status = (plaintext + (f"[GNUPG:] NEWSIG\n[GNUPG:] GOODSIG {finger[-16:]} test\n"
                       f"[GNUPG:] VALIDSIG {finger} 2026-12-23 {signed} 0 4 0 1 10 01 {root}\n").encode())
ok(D["fingerprint_signature"](status, now) == signed)
for t in (status.replace(root.encode(), b"2" * 40), status.replace(b"1 10 01", b"1 02 01"),
          status.replace(b"GOODSIG", b"BADSIG"), status + b"raw stderr\n", status[:-1],
          status + status.splitlines()[3] + b"\n", status.replace(f"{signed} ".encode(), b"0 ")):
    refuse(D["fingerprint_signature"], t, now)

meta = ("Origin: gh\nLabel: gh\nCodename: stable\nArchitectures: i386 amd64 armhf arm64\n"
        "Components: main\nDate: Wed, 23 Dec 2026 09:59:00 UTC\nSHA256:\n"
        " " + "a" * 64 + " 239 main/binary-amd64/Packages.gz\n").encode()
ok(D["signed_index"](meta, signed, now) == (239, "a" * 64))
for b in (meta.replace(b"stable\n", b"testing\n"), meta.replace(b"amd64 armhf", b"armhf"),
          meta.replace(b"239", b"9999999"), meta.replace(b"09:59:00", b"07:00:00"),
          meta + b" " + b"a" * 64 + b" 239 main/binary-amd64/Packages.gz\n",
          meta.replace(b"SHA256:\n", b"SHA256: unknown\n"),
          meta.replace(b"SHA256:\n", b"Valid-Until: Wed, 23 Dec 2026 09:59:01 UTC\nSHA256:\n")):
    refuse(D["signed_index"], b, signed, now)

deb_path = "pool/main/g/gh/gh_2.108.0_amd64.deb"
package = (f"Package: gh\nVersion: 2.108.0\nArchitecture: amd64\n"
           f"Filename: {deb_path}\nSize: {D['DEB_SIZE']}\nSHA256: {D['DEB_SHA']}\n"
           f"Description: Test description\n long description\n\n").encode()
ok(D["package_path"](package) == deb_path)
for v in (package + package, package.replace(b"Version: 2.108.0", b"Version: 2.108.1"),
          package.replace(b"Architecture: amd64", b"Architecture: arm64"),
          package.replace(b"pool/main/g", b"pool/../g"),
          package.replace(b"SHA256:", b"SHA256: x\nSHA256:"),
          package.replace(b"15327042", b"15327041")):
    refuse(D["package_path"], v)

z = gzip.compress(b"0123456789")
ok(D["gunzip"](z, 10) == b"0123456789")
for raw, cap in ((z, 9), (z + b"\0", 10), (z + gzip.compress(b""), 10), (z[:-1], 10)):
    refuse(D["gunzip"], raw, cap)
ok(D["data_tar"]("data.tar.xz", lzma.compress(b"x")) == b"x")
refuse(D["data_tar"], "data.tar.zst", b"not reviewed")


def ar_record(name, value):
    a = (name + "/").ljust(16) + "0".ljust(12) + "0".ljust(6) + "0".ljust(6)
    a += "100644".ljust(8) + str(len(value)).ljust(10) + "\x60\n"
    return a.encode() + value + (b"\n" if len(value) & 1 else b"")


deb = b"!<arch>\n" + ar_record("debian-binary", b"2.0\n")
control = ar_record("control.tar.gz", b"c")
data = ar_record("data.tar.gz", b"data")
ok(D["ar_data"](deb + control + data) == ("data.tar.gz", b"data"))
for v in (deb + data + control, deb + control + data + b"!",
          deb + control + ar_record("data.tar.gz", b"x")[:-1],
          deb.replace(b"2.0\n", b"1.0\n") + control + data, deb + control + ar_record("data.tar.zst", b"x")):
    refuse(D["ar_data"], v)

payload = bytearray(128)
payload[:8] = b"\x7fELF\x02\x01\x01\x00"
struct.pack_into("<HHI", payload, 16, 2, 62, 1)
struct.pack_into("<Q", payload, 32, 64)
struct.pack_into("<HHH", payload, 52, 64, 56, 1)
struct.pack_into("<I", payload, 64, 1)
payload = bytes(payload)
D["elf_x64_static"](payload)
ok(True)
for offset, value in ((4, 1), (18, 1), (64, 2), (64, 3)):
    cut = bytearray(payload)
    cut[offset] = value
    refuse(D["elf_x64_static"], bytes(cut))


def tar_build(members, fmt=tarfile.USTAR_FORMAT):
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w", format=fmt) as ar:
        for path, kind, content, mode in members:
            ent = tarfile.TarInfo(path)
            ent.type = kind
            ent.mode = mode
            if kind == tarfile.REGTYPE:
                ent.size = len(content)
                ar.addfile(ent, io.BytesIO(content))
            else:
                ent.linkname = "target"
                ar.addfile(ent)
    return out.getvalue()


tarname = D["TAR_MEMBER"]
entry = (tarname, tarfile.REGTYPE, payload, 0o755)
rt = tar_build([entry])
ok(D["stored_member"](rt, tarname, False) == payload)
ok(D["stored_member"](tar_build([("./usr/bin/gh", tarfile.REGTYPE, payload, 0o755)]),
                       "usr/bin/gh", True) == payload)
for m in ([entry, entry], [(tarname, tarfile.SYMTYPE, b"", 0o755)], [("../" + tarname, *entry[1:])],
          [("a//b", tarfile.REGTYPE, b"x", 0o755), entry], [(tarname, tarfile.REGTYPE, payload, 0o777)],
          [("./" + tarname, *entry[1:])], [("a" * 130, tarfile.REGTYPE, b"x", 0o755), entry]):
    fmt = tarfile.PAX_FORMAT if len(m[0][0]) > 100 else tarfile.USTAR_FORMAT
    refuse(D["stored_member"], tar_build(m, fmt), tarname, False)
refuse(D["stored_member"], rt[:-512] + b"x" * 512, tarname, False)

same = D["https_parts"]("https://release-assets.githubusercontent.com/a?b=c",
                        "release-assets.githubusercontent.com")
ok(same.path == "/a")
for url in ("http://release-assets.githubusercontent.com/a",
            "https://release-assets.githubusercontent.com.evil/a",
            "https://user@release-assets.githubusercontent.com/a",
            "https://release-assets.githubusercontent.com/a#fragment",
            "https://release-assets.githubusercontent.com/a\r\nb"):
    refuse(D["https_parts"], url, "release-assets.githubusercontent.com")
# Exercise only pure process responses; no child, signal disposition, or file is created.
GpgCustody = D["GpgCustody"]
await_exit = D["await_gpgv_exit"]
observe_gpgv = D["observe_gpgv"]


class Child:
    def __init__(self, pid=104):
        self.pid = pid
        self.returncode = None

    def poll(self):
        raise AssertionError("never use synthesized Popen status")

    def wait(self, *args, **kwargs):
        raise AssertionError("never use synthesized Popen status")

    def communicate(self, *args, **kwargs):
        raise AssertionError("never use a signaling wrapper")

    def kill(self):
        raise AssertionError("never signal")

    terminate = kill


class Clock:
    def __init__(self):
        self.t = 0
        self.sleeps = []

    def now(self):
        return self.t

    def sleep(self, s):
        assert 0 < s <= .025
        self.sleeps.append(s)
        self.t += s


def exit_case(replies, child=None, deadline=1, latch=lambda: False):
    child = Child() if child is None else child
    clock = Clock()
    replies = iter(replies)
    calls = []

    def wait_pid(pid, flags):
        assert (pid, flags) == (child.pid, D["os"].WNOHANG)
        calls.append((pid, flags))
        r = next(replies)
        if isinstance(r, BaseException):
            raise r
        if callable(r):
            return r(clock)
        return r

    try:
        result = await_exit(child, deadline, latch, wait_pid, clock.now, clock.sleep)
    except (ValueError, OSError, KeyboardInterrupt) as e:
        return type(e).__name__, child, clock, calls
    return result, child, clock, calls


rc, child, clock, calls = exit_case([(0, 0), (104, 0)])
ok(rc == child.returncode == 0 and len(calls) == 2 and len(clock.sleeps) == 1)
rc, child, clock, calls = exit_case([(104, 7 << 8)])
ok(rc == child.returncode == 7 and len(calls) == 1 and not clock.sleeps)
for row in ((105, 0), (0, 1), (104, signal.SIGTERM), (104, 0x137f), (104, 0x10000),
            ChildProcessError(), InterruptedError(), KeyboardInterrupt()):
    rc, child, clock, calls = exit_case([row])
    ok(isinstance(rc, str) and child.returncode is None and len(calls) == 1 and not clock.sleeps)
rc, child, clock, calls = exit_case([(0, 0)], deadline=.001)
ok(rc == "ValueError" and child.returncode is None and len(calls) == 1 and clock.t == .001)
rc, child, clock, calls = exit_case([], latch=lambda: True)
ok(rc == "ValueError" and child.returncode is None and not calls)
rc, child, clock, calls = exit_case([], child=Child(1))
ok(rc == "ValueError" and child.returncode is None and not calls)


def late_exit(clock):
    clock.t += 2
    return 104, 0


rc, child, clock, calls = exit_case([late_exit])
ok(rc == "ValueError" and child.returncode == 0 and len(calls) == 1)


class ParkObserved(BaseException):
    pass


def custody_case(start_error=None, observe_error=None, collide=False, code=0, arm=False):
    custody = GpgCustody()
    custody.exe_fd = 41
    custody.inputs = [object(), object()]
    custody.files = [object(), object()]
    expected = (custody.exe_fd, tuple(custody.inputs), tuple(custody.files))
    custody.signal_latched = arm
    expected_command = ["/usr/bin/gpgv", "--fixed-test"]
    expected_opts = {"executable": "/proc/self/fd/41"}
    observed = []

    def start(c, cmd, **options):
        assert c is custody and not c.closure_allowed
        assert cmd == expected_command and options == expected_opts
        assert c.child is None
        observed.append("start")
        c.child = Child()
        if start_error:
            raise start_error
        return Child() if collide else c.child

    def observe(ch, deadline, interrupted):
        assert ch is custody.child and deadline == 3 and not interrupted()
        observed.append("observe")
        if observe_error:
            raise observe_error
        ch.returncode = code
        return code

    def park(c):
        assert c is custody and isinstance(c.child, Child) and not c.closure_allowed
        assert expected == (c.exe_fd, tuple(c.inputs), tuple(c.files))
        observed.append("park")
        raise ParkObserved

    try:
        result = observe_gpgv(custody, expected_command, expected_opts, 3, start, observe, park, lambda: 1)
    except ParkObserved:
        result = "park"
    except ValueError:
        result = "refusal"
    return result, custody.closure_allowed, observed


for code in (0, 7):
    ok(custody_case(code=code) == (code, True, ["start", "observe"]))
for bad in (OSError(), KeyboardInterrupt()):
    ok(custody_case(start_error=bad) == ("park", False, ["start", "park"]))
for bad in (ChildProcessError(), InterruptedError(), ValueError(), KeyboardInterrupt()):
    ok(custody_case(observe_error=bad) == ("park", False, ["start", "observe", "park"]))
ok(custody_case(collide=True) == ("park", False, ["start", "park"]))
ok(custody_case(arm=True) == ("refusal", True, []))

# Finite status and gpgv-admission attribution; mocks never open a real file.
def phase_refusal(fn, expected, *args):
    refuse(fn, *args)
    assert fn.__globals__["PHASE"] == "signed-release-" + expected


for broken, expected_phase in (
        (status[:-1], "status-frame"),
        (status.replace(b"test", b"\xff"), "status-ascii"),
        (status.replace(b"GOODSIG", b"BADSIG"), "status-records"),
        (status + status.splitlines()[3] + b"\n", "status-count"),
        (status.replace(b"GOODSIG " + finger[-16:].encode() + b" test", b"GOODSIG"), "status-count"),
        (status.replace(root.encode(), b"2" * 40), "status-primary"),
        (status.replace(finger[-16:].encode() + b" test", b"2" * 16 + b" test"), "status-signer"),
        (status.replace(b"1 10 01", b"1 02 01"), "status-signature"),
        (status.replace(f"{signed} ".encode(), b"0 "), "status-time"),
):
    phase_refusal(D["fingerprint_signature"], expected_phase, broken, now)

# Exact cleartext --output metadata is separate from trust and cannot rescue a refusal.
with_lookup = status.replace(b"[GNUPG:] GOODSIG", (
    f"[GNUPG:] KEY_CONSIDERED {root} 0\n"
    f"[GNUPG:] KEY_CONSIDERED {root} 0\n"
    f"[GNUPG:] SIG_ID TestFixtureAAAAAAAAAAAAAAA 2026-12-23 {signed}\n"
    "[GNUPG:] GOODSIG").encode())
ok(D["fingerprint_signature"](with_lookup, now) == signed)
ok(D["fingerprint_signature"](with_lookup + compliance, now) == signed)
newsig, goodsig, validsig = status.splitlines(keepends=True)[1:]
for broken, expected_phase in (
        (status[len(plaintext):], "status-count"),
        (plaintext + status, "status-count"),
        (newsig + plaintext + goodsig + validsig, "status-plaintext"),
        (status.replace(b"74 0 ", b"62 0 "), "status-plaintext"),
        (status.replace(b"74 0 ", b"74 1 "), "status-plaintext"),
        (status.replace(b"74 0 ", b"74 0 unrelated"), "status-plaintext"),
        (status.replace(plaintext, plaintext + b"[GNUPG:] PLAINTEXT_LENGTH 86\n"), "status-records"),
        (plaintext + goodsig + newsig + validsig, "status-order"),
        (plaintext + newsig + validsig + goodsig, "status-order"),
        (status + b"[GNUPG:] SIG_ID misplaced 2026-12-23 1\n", "status-order"),
        (with_lookup.replace(b"[GNUPG:] GOODSIG",
            b"[GNUPG:] SIG_ID duplicate 2026-12-23 1\n[GNUPG:] GOODSIG"), "status-count"),
        (status + compliance + compliance, "status-count"),
        (plaintext + newsig + goodsig + compliance + validsig, "status-compliance"),
        (status + compliance.replace(b"23", b"22"), "status-compliance"),
        (status + compliance.replace(b"23", b"23 23"), "status-compliance"),
        (status + b"[GNUPG:] TRUST_FULLY 0 pgp\n", "status-records"),
        (status + b"[GNUPG:] POLICY_URL unrelated\n", "status-records"),
        (status + b"[GNUPG:] KEYEXPIRED 1\n", "status-records"),
        (status + b"[GNUPG:] EXPKEYSIG key\n", "status-records"),
        (status + b"[GNUPG:] REVKEYSIG key\n", "status-records"),
        (status.replace(b"\n[GNUPG:] NEWSIG", b"\x0b[GNUPG:] NEWSIG"), "status-ascii"),
        (status.replace(b"\n[GNUPG:] NEWSIG", b"\r\n[GNUPG:] NEWSIG"), "status-ascii"),
        (status.replace(root.encode(), b"2" * 40) + compliance, "status-primary"),
        (status.replace(b"1 10 01", b"1 02 01") + compliance, "status-signature"),
        (status.replace(f"{signed} ".encode(), b"0 ") + compliance, "status-time"),
):
    phase_refusal(D["fingerprint_signature"], expected_phase, broken, now)


def mock_pin_case(fault=None):
    import types
    import stat
    actual_os = D["pin_gpgv"].__globals__["os"]
    g = D["pin_gpgv"].__globals__
    previous = {key:g[key] for key in ("os","Path")}
    closed = []
    def stop_if(phase):
        if fault == phase:
            raise OSError("mock")
    def inode(directory=False, **changes):
        base = dict(st_dev=1,st_ino=2,st_uid=0,st_mode=stat.S_IFDIR|0o755 if directory else stat.S_IFREG|0o755,
                    st_nlink=1,st_size=1024,st_mtime_ns=1,st_ctime_ns=2)
        base.update(changes)
        return types.SimpleNamespace(**base)
    class P:
        def __init__(self,path): self.path=path
        @property
        def parents(self): return [P("/usr/bin"),P("/usr"),P("/")]
        def __eq__(self,other): return isinstance(other,P) and self.path==other.path
        def lstat(self):
            stop_if("gpgv-path-stat")
            if fault=="gpgv-path-type":return inode(True)
            if fault=="gpgv-path-owner":return inode(st_uid=1)
            if fault=="gpgv-path-mode":return inode(st_mode=stat.S_IFREG|0o775)
            if fault=="gpgv-fd-name" and g["PHASE"]=="signed-release-gpgv-fd-name":return inode(st_ino=9)
            return inode(self.path!="/usr/bin/gpgv")
        def resolve(self,strict):
            return P("/other") if fault=="gpgv-canonical" else self
    def opened(*args):
        stop_if("gpgv-open")
        return 41
    def fstat(fd):
        assert fd==41
        stop_if("gpgv-fstat")
        if fault=="gpgv-fd-type":return inode(True)
        if fault=="gpgv-fd-mode":return inode(st_mode=stat.S_IFREG|0o775)
        if fault=="gpgv-fd-size":return inode(st_size=0)
        return inode()
    fake=types.SimpleNamespace(open=opened,fstat=fstat,pread=lambda *args:b"bad!" if fault=="gpgv-fd-elf" else b"\x7fELF",
        close=lambda fd:closed.append(fd))
    for key in ("O_RDONLY","O_NOFOLLOW","O_NONBLOCK","O_CLOEXEC"):
        setattr(fake,key,getattr(actual_os,key))
    g.update(Path=P,os=fake)
    try:
        if fault:
            phase_refusal(D["pin_gpgv"],fault)
            assert closed==([41] if fault.startswith("gpgv-fd-") or fault=="gpgv-fstat" else [])
        else:
            result=D["pin_gpgv"]()
            ok(result[1]==41 and not closed)
    finally:
        g.update(previous)

for fault in ("gpgv-path-stat","gpgv-path-type","gpgv-path-owner","gpgv-path-mode",
              "gpgv-canonical","gpgv-open","gpgv-fstat","gpgv-fd-type","gpgv-fd-mode",
              "gpgv-fd-size","gpgv-fd-name","gpgv-fd-elf"):
    mock_pin_case(fault)
mock_pin_case()

# The exact vendor UTF-8 description is informational; no other non-ASCII
# metadata or selection fields are admitted and no pinned bytes can change.
known_description = "Description: GitHub\u2019s official command line tool.".encode("utf-8")
utf8_package = package.replace(b"Description: Test description", known_description)
ok(D["package_path"](utf8_package) == deb_path)
ok(D["package_path"](utf8_package.replace(b" long description\n", b"")) == deb_path)
for bad, reason in (
        (utf8_package.replace(b"Package: gh", b"Package: something"), "description-context"),
        (utf8_package.replace(b"Package: gh", b"Package: g\xe2\x80\x99h"), "encoding"),
        (utf8_package.replace(b"Architecture: amd64", b"Architecture: arm64"), "architecture"),
        (utf8_package.replace(b"Version: 2.108.0", b"Version: 2.108.1"), "version"),
        (utf8_package.replace(b"Version: 2.108.0", b"Version: 2.108.\xff"), "encoding"),
        (utf8_package.replace(known_description, known_description+b"\xe2\x80\x99"), "description"),
        (utf8_package.replace(known_description, b"Description: Other\xe2\x80\x99text"), "description"),
        (utf8_package.replace(known_description, b"Description: GitHub\xffs official command line tool."), "description"),
        (utf8_package.replace(known_description, b"Homepage: "+known_description), "encoding"),
        (utf8_package.replace(known_description, b" Description: "+known_description), "encoding"),
        (utf8_package.replace(known_description, known_description+b"\n"+known_description), "field-unique"),
        (utf8_package + utf8_package, "match-count"),
        (utf8_package.replace(b"15327042", b"15327041"), "size"),
        (utf8_package.replace(D["DEB_SHA"].encode(), b"0"*64), "sha256"),
        (utf8_package.replace(b"pool/main/g/gh", b"pool/other/g/gh"), "filename"),
        (utf8_package.replace(b"pool/main/g/gh", b"pool/ma\xe2\x80\x99in/g/gh"), "encoding"),
        (utf8_package.replace(b"Version: 2.108.0", b"Other field: 2.108.0"), "field"),
        (utf8_package.replace(b"Version: 2.108.0", b" continuation"), "continuation"),
        (utf8_package[:-2], "frame"),
):
    refuse(D["package_path"], bad)
    assert D["package_path"].__globals__["PHASE"] == "exact-package-" + reason

print(f"PASS {passed} data-only fixture cases (no network, GPG, or candidate execution).")
