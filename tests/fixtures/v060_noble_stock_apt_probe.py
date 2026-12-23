"""One disposable Noble VM substrate probe. Never imports product code."""
import hashlib, io, json, os, pathlib, re, resource, selectors, shutil, signal, stat, subprocess, sys, tarfile, time

P = pathlib.Path
MIB = 1024 ** 2
BASELINE = P("/var/lib/dpkg/status")
KEY = P("/usr/share/keyrings/ubuntu-archive-keyring.gpg")
APT, CACHE, DPKG, DEB, QUERY = map(str, (P("/usr/bin/apt-get"), P("/usr/bin/apt-cache"),
    P("/usr/bin/dpkg"), P("/usr/bin/dpkg-deb"), P("/usr/bin/dpkg-query")))
SOURCES = {
    "archive.ubuntu.com": ("noble", "noble-updates"),
    "security.ubuntu.com": ("noble-security",),
}
SEEDS = ("at-spi2-core", "libxres-dev")
ALLOWED = {
    "at-spi2-core": "at-spi2-core", "at-spi2-common": "at-spi2-core",
    "gsettings-desktop-schemas": "gsettings-desktop-schemas",
    "dconf-gsettings-backend": "dconf", "dconf-service": "dconf", "libdconf1": "dconf",
    "libxres-dev": "libxres", "libxres1": "libxres",
    "libx11-dev": "libx11", "libx11-xcb-dev": "libx11", "libxext-dev": "libxext",
    "x11proto-dev": "xorgproto", "xtrans-dev": "xtrans",
    "xorg-sgml-doctools": "xorg-sgml-doctools",
    "libxcb1-dev": "libxcb", "libpthread-stubs0-dev": "libpthread-stubs",
    "libxau-dev": "libxau", "libxdmcp-dev": "libxdmcp",
}
INSTALL = ("install", "--no-install-recommends", "--no-install-suggests", "--no-remove", "--no-upgrade")
VERSION = r"[0-9][A-Za-z0-9.+~:\-]{0,79}"
NAME = r"[a-z0-9][a-z0-9+.\-]{0,79}"
PATH = r"pool/main/[a-z0-9+.\-]{1,12}/[a-z0-9+.\-]{1,80}/[A-Za-z0-9_.+~%:\-]{1,150}\.deb"
CACHE_NAME = r"[A-Za-z0-9][A-Za-z0-9_.+~%:\-]{1,150}\.deb"
ARCHES = ("amd64", "all")
KEY_ARCHIVE_MAP = {
    host.replace(".", r"\.") + "_ubuntu_dists_" + s: (host, s)
    for host, suites in SOURCES.items() for s in suites
}
SCRIPT_LIMIT = 64 * 1024
V3 = {"none", "same", "foreign", "allowed", "no"}

class Refused(Exception):
    pass

def need(ok):
    if not ok:
        raise Refused()

def sha(data):
    return hashlib.sha256(data).hexdigest()

def read(path, limit, owner=None):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC), "rb") as f:
        q = os.fstat(f.fileno())
        need(stat.S_ISREG(q.st_mode) and q.st_nlink == 1 and 0 <= q.st_size <= limit)
        need(owner is None or (q.st_uid == owner and q.st_mode & 0o022 == 0))
        data = f.read(limit + 1)
        need((q.st_dev, q.st_ino, q.st_size, q.st_mtime_ns, q.st_ctime_ns) ==
             (lambda a: (a.st_dev, a.st_ino, a.st_size, a.st_mtime_ns, a.st_ctime_ns))(os.fstat(f.fileno())))
        need(len(data) == q.st_size)
        return data

def write(path, data):
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb") as f:
        f.write(data)

def run(argv, sec=30, root=None, limit=None, cwd=None, input_bytes=None, file_cap=None):
    env = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "HOME": "/nonexistent",
           "LANG": "C", "LC_ALL": "C", "TZ": "UTC", "DEBIAN_FRONTEND": "noninteractive"}
    if root:
        env["APT_CONFIG"] = str(root / "apt.conf")
    def file_limit():
        resource.setrlimit(resource.RLIMIT_FSIZE, (file_cap, file_cap))
    deadline = time.monotonic() + sec
    with subprocess.Popen(argv, env=env, cwd=cwd,
                          stdin=(subprocess.PIPE if input_bytes is not None else subprocess.DEVNULL),
                          stdout=(subprocess.PIPE if limit else subprocess.DEVNULL),
                          stderr=subprocess.DEVNULL, start_new_session=True,
                          preexec_fn=file_limit if file_cap is not None else None) as ch:
        try:
            if input_bytes is not None:
                need(len(input_bytes) <= 4096)
                ch.stdin.write(input_bytes)
                ch.stdin.close()
            out = bytearray()
            if limit is not None:
                with selectors.DefaultSelector() as sel:
                    sel.register(ch.stdout, selectors.EVENT_READ)
                    while True:
                        remaining = deadline - time.monotonic()
                        need(remaining > 0 and sel.select(remaining))
                        part = os.read(ch.stdout.fileno(), min(65536, limit+1-len(out)))
                        if not part:
                            break
                        out.extend(part)
                        need(len(out) <= limit)
            need(ch.wait(max(0, deadline-time.monotonic())) == 0)
            if limit is not None:
                return bytes(out)
        finally:
            if ch.poll() is None:
                # Only the newly created group of this exact invoked tool; no service/GUI exists in this job.
                try:
                    os.killpg(ch.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                ch.wait()

def parse_fields(data):
    # Read only bounded ASCII control keys, retaining UTF-8 descriptive values without printing them.
    text = data.decode("utf-8", "strict")
    records = []
    for para in text.rstrip("\n").split("\n\n"):
        row = {}
        current = None
        for line in para.splitlines():
            if line.startswith((" ", "\t")):
                need(current is not None)
                row[current] += "\n" + line
                continue
            m = re.fullmatch(r"([A-Za-z0-9-]{1,40}): (.*)", line)
            need(m is not None)
            current = m[1]
            need(current not in row)
            row[current] = m[2]
        if row:
            records.append(row)
    return records

def check_host():
    need(os.uname().machine == "x86_64" and os.uname().sysname == "Linux")
    conf = P("/etc/os-release").read_text().splitlines()
    need(all(x in conf for x in ('ID=ubuntu', 'VERSION_ID="24.04"', 'VERSION_CODENAME=noble')))
    need(run([DPKG, "--print-architecture"], limit=64) == b"amd64\n")
    need(run([DPKG, "--print-foreign-architectures"], limit=64) == b"")
    version = run([APT, "--version"], limit=4096).splitlines()[0]
    need(re.fullmatch(rb"apt 2\.8\.[0-9]+(?:ubuntu[0-9]+(?:\.[0-9]+)?)? \(amd64\)", version))
    for p, pkg in ((P(APT), "apt"), (P(CACHE), "apt"), (P(DPKG), "dpkg"),
                   (P(DEB), "dpkg"), (P(QUERY), "dpkg"), (KEY, "ubuntu-keyring")):
        st = p.lstat()
        need(stat.S_ISREG(st.st_mode) and st.st_uid == 0 and st.st_mode & 0o022 == 0)
        need(run([QUERY, "-S", str(p)], limit=1024).decode().strip() == f"{pkg}: {p}")
    read(KEY, 256*1024, 0)
    need(shutil.disk_usage("/tmp").free >= 1024 * MIB and shutil.disk_usage("/").free >= 512 * MIB)

def baseline():
    exact = read(BASELINE, 8 * MIB, 0)
    rows = {}
    for r in parse_fields(exact):
        n, a, v, s = (r[k] for k in ("Package", "Architecture", "Version", "Status"))
        need(re.fullmatch(NAME, n) and a in ARCHES and re.fullmatch(VERSION, v))
        need(s in ("install ok installed", "hold ok installed", "deinstall ok config-files"))
        need(n not in rows)
        rows[n] = [a, v, s]
    need(len(rows) > 100 and len(rows) <= 6000)
    return sha(exact), rows

def config(root, install=False, methods=None, proof=False):
    paths = (
        ("Dir::Etc::parts", root / "empty"), ("Dir::Etc::main", root / "empty.conf"),
        ("Dir::Etc::sourcelist", root / "ubuntu.sources"), ("Dir::Etc::sourceparts", root / "empty"),
        ("Dir::Etc::preferences", root / "empty.conf"), ("Dir::Etc::preferencesparts", root / "empty"),
        ("Dir::Etc::netrc", root / "empty.conf"), ("Dir::Etc::netrcparts", root / "empty"),
        ("Dir::State::lists", root / "lists"), ("Dir::State::status", BASELINE),
        ("Dir::State::extended_states", root / "extended_states"),
        ("Dir::Cache::archives", root / "archives"), ("Dir::Cache::pkgcache", ""),
        ("Dir::Cache::srcpkgcache", ""), ("Dir::Log", root),
        ("APT::Architecture", "amd64"), ("Acquire::Languages", "none"),
        ("Acquire::Retries", "0"), ("Acquire::https::Timeout", "12"),
        ("Acquire::https::Proxy", "DIRECT"), ("Acquire::https::AllowRedirect", "false"),
        ("Acquire::http::AllowRedirect", "false"), ("Acquire::https::Verify-Peer", "true"),
        ("Acquire::https::Verify-Host", "true"), ("Acquire::Check-Date", "true"),
        ("Acquire::Check-Valid-Until", "true"), ("Acquire::PDiffs", "false"),
        ("Acquire::AllowInsecureRepositories", "false"),
        ("Acquire::AllowWeakRepositories", "false"),
        ("Acquire::AllowDowngradeToInsecureRepositories", "false"),
        ("Acquire::IndexTargets::deb::DEP-11::DefaultEnabled", "false"),
        ("Acquire::IndexTargets::deb::Packages::KeepCompressed", "false"),
        ("APT::Get::AllowUnauthenticated", "false"), ("APT::Install-Recommends", "false"),
        ("APT::Install-Suggests", "false"), ("Dpkg::Use-Pty", "0"),
        ("DPkg::Lock::Timeout", "0"), ("DPkg::Path", "/usr/sbin:/usr/bin:/sbin:/bin"),
    )
    s = "".join(f'{k} "{v}";\n' for k, v in paths)
    if methods is not None:
        s += f'Dir::Bin::Methods "{methods}";\n'
    if proof:
        # The live copy discarded transport compression after authentication. Force this local
        # replay to request only signed hashes for clear Packages; never rebuild the Release.
        s += 'Acquire::IndexTargets::deb::Packages::CompressionTypes "uncompressed";\n'
    if install:
        cmd = root / "guard"
        s += f'DPkg::Pre-Install-Pkgs {{ "{cmd}"; }};\nDPkg::Tools::options::{cmd}::Version "3";\n'
    return s.encode("ascii")

def sources(mirror=None):
    out = []
    for host, suits in SOURCES.items():
        for suite in suits:
            uri = f"https://{host}/ubuntu" if mirror is None else f"file:{mirror}"
            out.append(f"Types: deb\nURIs: {uri}\nSuites: {suite}\n"
                       f"Components: main\nArchitectures: amd64\nSigned-By: {KEY}\nInRelease-Path: InRelease\n"
                       + ("By-Hash: force\n" if mirror is not None else "")
                       + ("Valid-Until-Max: 604800\n" if suite != "noble" else ""))
    return "\n".join(out).encode("ascii")

def no_desktop():
    # Check only the short names of visible processes in the disposable VM, not argv, env or pid output.
    out = run(["/usr/bin/ps","-e","-o","comm="],limit=64*1024).decode("ascii").splitlines()
    denied = {"at-spi-bus-laun", "at-spi2-registr", "Xorg", "Xvfb", "Xwayland", "gnome-shell",
              "gnome-session-b", "electron", "xdg-desktop-por"}
    need(not (denied & {line.strip() for line in out}))

def init(root, install=False, methods=None, mirror=None):
    root.mkdir(mode=0o700)
    for d in ("empty", "archives", "lists"):
        (root / d).mkdir(mode=0o700)
    write(root / "empty.conf", b"")
    write(root / "apt.conf", config(root, install, methods, proof=mirror is not None))
    write(root / "ubuntu.sources", sources(mirror))

def list_files(root, owner):
    entries = {}
    pat = r"(?P<pfx>" + "|".join(KEY_ARCHIVE_MAP) + r")_(?:InRelease|main_binary-(?:amd64|all)_Packages)"
    for f in (root / "lists").iterdir():
        if f.name in ("auxfiles", "partial", "lock"):
            continue
        need(re.fullmatch(pat, f.name))
        entries[f.name] = read(f, 48 * MIB, owner)
    need(len(entries) >= 6 and len(entries) <= 9 and sum(map(len, entries.values())) <= 96 * MIB)
    for key in KEY_ARCHIVE_MAP:
        key = key.replace(r"\.", ".")
        need(key + "_InRelease" in entries)
        need(key + "_main_binary-amd64_Packages" in entries)
    return entries

def replay_inputs(files):
    # Only structured names from list_files are permitted; a wrong suite or alias is
    # refused before either public files or APT's authoritative replay are created.
    branch = {k.replace(r"\.", "."):s for k,(_host,s) in KEY_ARCHIVE_MAP.items()}
    suffixes = {
        "InRelease":"InRelease",
        "main_binary-amd64_Packages":"main/binary-amd64/Packages",
        "main_binary-all_Packages":"main/binary-all/Packages",
    }
    mapped = {}
    mandatory = {(s,x) for s in branch.values() for x in ("InRelease","main_binary-amd64_Packages")}
    for raw, data in files.items():
        c = [(s,k) for prefix,s in branch.items() for k in suffixes if raw == prefix + "_" + k]
        need(len(c) == 1 and c[0] not in mapped)
        s,k = c[0]
        need(type(data) is bytes and 0 < len(data) <= (512*1024 if k == "InRelease" else 48*MIB))
        mapped[s,k] = (suffixes[k],data)
    need(mandatory <= mapped.keys() and 6 <= len(mapped) <= 9
         and sum(len(v[1]) for v in mapped.values()) <= 96*MIB)
    return mapped

def public_copy(path,data):
    # Only public signed Ubuntu bytes are readable by the stock _apt method user.
    write(path,data)
    path.chmod(0o444)

def readonly_mirror_dir(path):
    if path.exists():
        info = path.lstat()
        need(stat.S_ISDIR(info.st_mode) and info.st_uid == 0 and info.st_mode & 0o022 == 0)
    else:
        path.mkdir(mode=0o700)
        path.chmod(0o755)

def match_replay(auth,mapped,got):
    # APT 2.8 URItoFileName removes the scheme and converts / to _. All
    # literal path characters of this file: root are safe (no underscore in the prefix).
    prefix = str(auth/"repo").replace("/","_")
    expected = {f"{prefix}_dists_{suite}_{leaf}":data for (suite,leaf),(_rel,data) in mapped.items()}
    need(got == expected)

def reauthenticate(files,auth):
    need(os.geteuid() == 0)
    mapped = replay_inputs(files)
    method_dir = auth/"methods"
    mirror = auth/"repo"
    init(auth,methods=method_dir,mirror=mirror)
    # Neither unprivileged runner state nor HTTP methods can enter this native APT replay.
    for d in (auth,auth/"lists",auth/"archives"):
        d.chmod(0o755)
    for d in (method_dir,mirror,mirror/"dists"):
        readonly_mirror_dir(d)
    for method in ("file","copy","store","gpgv"):
        original = P("/usr/lib/apt/methods")/method
        info = original.lstat()
        need(stat.S_ISREG(info.st_mode) and info.st_uid == 0 and not info.st_mode & 0o022)
        need(run([QUERY,"-S",str(original)],limit=512).decode().strip() == f"apt: {original}")
        # Literal links in an exclusive root-owned method directory, never from a package payload.
        (method_dir/method).symlink_to(original)
    for (suite,_leaf),(rel,data) in sorted(mapped.items()):
        dest = mirror/"dists"/suite/rel
        readonly_mirror_dir(mirror/"dists"/suite)
        if dest.name == "Packages":
            readonly_mirror_dir(dest.parent.parent)
            readonly_mirror_dir(dest.parent)
        public_copy(dest,data)
        if dest.name == "Packages":
            readonly_mirror_dir(dest.parent/"by-hash")
            for algo,digest in (("SHA256",sha(data)),("SHA512",hashlib.sha512(data).hexdigest())):
                digest_dir = dest.parent/"by-hash"/algo
                readonly_mirror_dir(digest_dir)
                public_copy(digest_dir/digest,data)
    # Fresh file:-only source, exact same Signed-By, APT-authenticated InRelease and uncompressed
    # Package record hashes. No fetched data, no detached fallback, no old cached Release.
    run([APT,"update","--error-on=any"],root=auth,sec=75,file_cap=48*MIB)
    result_paths = [f for f in (auth/"lists").iterdir() if f.name not in ("auxfiles","partial","lock")]
    need(len(result_paths) == len(mapped))
    got = {f.name:read(f,48*MIB,0) for f in result_paths}
    match_replay(auth,mapped,got)
    return method_dir

def verify_policy(root):
    out = run([CACHE,"policy"],root=root,limit=24*1024).decode("ascii")
    expected = {(host,s) for host,suites in SOURCES.items() for s in suites}
    seen, current = set(), None
    for line in out.splitlines():
        if line in ("Package files:", "Pinned packages:"):
            current = None
            continue
        m = re.fullmatch(r" +[0-9]{1,4} https://(archive\.ubuntu\.com|security\.ubuntu\.com)/ubuntu (noble(?:-updates|-security)?)/main (amd64|all) Packages",line)
        if m:
            host, suite, arch = m.groups()
            need((host,suite) in expected and current is None)
            current = host,suite,arch,False
            continue
        if line.startswith("     release "):
            parts = line.removeprefix("     release ").split(",")
            entries = {}
            for part in parts:
                key, equals, val = part.partition("=")
                need(equals and key not in entries)
                entries[key] = val
            if current is None:
                need(entries == {"a":"now"})
            else:
                host,suite,arch,checked = current
                need(not checked and entries == {"v":"24.04","o":"Ubuntu","a":suite,"n":"noble",
                                 "l":"Ubuntu","c":"main","b":arch})
                current = host,suite,arch,True
            continue
        if line.startswith("     origin "):
            need(current is not None and current[-1] is True and line.removeprefix("     origin ") == current[0])
            seen.add(current[:2])
            current = None
            continue
        need(current is None and re.fullmatch(r" +[0-9]{1,4} /var/lib/dpkg/status",line))
    need(seen == expected and current is None)

def plan(data):
    adds, configures = {}, {}
    for line in data.decode("ascii").splitlines():
        if not line.startswith(("Inst ", "Conf ", "Remv ", "Purg ")):
            continue
        m = re.fullmatch(fr"(Inst|Conf) ({NAME})(?::amd64)? \(({VERSION}) (.+) \[(amd64|all)\]\)", line)
        need(m is not None)
        cmd, n, v, origin, a = m.groups()
        need(re.fullmatch(r"(?:Ubuntu:24\.04/noble(?:-updates|-security)?)(?:, Ubuntu:24\.04/noble(?:-updates|-security)?){0,2}", origin))
        dest = adds if cmd == "Inst" else configures
        need(n in ALLOWED and n not in dest)
        dest[n] = (a, v)
    need(adds == configures and 0 < len(adds) <= 16)
    return adds

def seeds(root):
    return plan(run([APT, "-s", *INSTALL, "at-spi2-core:amd64", "libxres-dev:amd64"],
                    root=root, limit=128 * 1024))

def record(root, n, arch, ver):
    matches = set()
    for row in parse_fields(run([CACHE, "show", n], root=root, limit=512 * 1024)):
        if (row.get("Package"), row.get("Architecture"), row.get("Version")) != (n, arch, ver):
            continue
        if "Filename" not in row:     # a status row, not a signed archive record
            continue
        source, path, digest = row.get("Source", n), row["Filename"], row["SHA256"]
        source = source.split(" ", 1)[0]
        size, kib = int(row["Size"]), int(row["Installed-Size"])
        need(source == ALLOWED[n] and re.fullmatch(PATH, path) and path.split("/")[3] == source)
        need(re.fullmatch(r"[a-f0-9]{64}", digest) and 0 < size <= 4*MIB and 0 < kib <= 65536)
        matches.add((source, path, digest, size, kib))
    need(len(matches) == 1)
    return list(matches.pop())

def demand(root, adds):
    requested = [f"{n}:{a}={v}" if a == "amd64" else f"{n}={v}" for n, (a, v) in sorted(adds.items())]
    need(plan(run([APT, "-s", *INSTALL, *requested], root=root, limit=128*1024)) == adds)
    return requested

def cache_names(data, rows):
    result = {}
    claimed = set()
    for line in data.decode("ascii").splitlines():
        if not line.startswith("'"):
            continue
        m = re.fullmatch(fr"'https://(archive\.ubuntu\.com|security\.ubuntu\.com)/ubuntu/({PATH})' ({CACHE_NAME}) ([1-9][0-9]{{0,7}})(?: [A-Za-z0-9:]+)?", line)
        need(m is not None)
        host, path, name, size = m.groups()
        match = [n for n, row in rows.items() if row[3] == path and row[5] == int(size)]
        need(len(match) == 1 and match[0] not in result and name not in claimed and host in SOURCES)
        claimed.add(name)
        result[match[0]] = name
    need(result.keys() == rows.keys())
    return result

def tar_owner_mode(member):
    # Native dpkg must not apply arbitrary owners, writable ancestors, special types,
    # ACL/capability PAX attributes or privileged Unix mode bits from the payload.
    need(member.uid == 0 and member.gid == 0 and not member.pax_headers)
    if member.type == tarfile.SYMTYPE:
        need(member.mode == 0o777)
    else:
        need(member.type in (tarfile.REGTYPE,tarfile.AREGTYPE,tarfile.DIRTYPE)
             and member.mode & ~0o777 == 0 and member.mode & 0o022 == 0)

def checked_control(blob):
    # Only passive control data and an ordinary ldconfig trigger. Unknown code: stop, never execute.
    control = {}
    with tarfile.open(fileobj=io.BytesIO(blob), mode="r:") as tar:
        for member in tar:
            tar_owner_mode(member)
            n = member.name.removeprefix("./")
            if member.isdir() and n in ("", "."):
                continue
            need(n in ("control", "md5sums", "conffiles", "shlibs", "symbols", "triggers")
                 and n not in control and member.isreg() and member.size <= SCRIPT_LIMIT)
            control[n] = tar.extractfile(member).read(SCRIPT_LIMIT + 1)
            need(len(control[n]) == member.size)
    need("control" in control)
    need(control.get("triggers", b"") in (b"", b"activate-noawait ldconfig\n"))
    rows = parse_fields(control["control"])
    need(len(rows) == 1)
    return rows[0]

PASSIVE_ATSPI_SHA = {
    "usr/share/dbus-1/services/org.a11y.Bus.service": "73272e74cbaa6d7cff1e3ffef190c5cdc2e2060012b2ca373749fd78ad3bbf8c",
    "usr/share/dbus-1/accessibility-services/org.a11y.atspi.Registry.service": "1e3d75d456ba810e793879ea9d200dac54ff78d8b584a9506943deb95cfe1b36",
    "etc/xdg/autostart/at-spi-dbus-bus.desktop": "4b6d5834cd13bf759a3ed641916ef717ffef6f9db497f999ca4144ba3641c5b6",
    "etc/xdg/Xwayland-session.d/00-at-spi": "f6484e2febe3b767cb00710eca64de18ca2f8a2de1e679951682bcf5698beb05",
    "usr/lib/systemd/user/at-spi-dbus-bus.service": "23ebce4385cf58411c02ed79a2b612ef5985651c769835a2ed9e2b083c18f8c7",
    "usr/share/defaults/at-spi2/accessibility.conf": "898a83a8ccf0eec4c96470f23c8755b9e3a8600a0eb9b0ab7855f8fe44e05b01",
    "etc/X11/Xsession.d/90qt-a11y": "24852ad2d93d99aff475ca6cf3d16b589a768b13724cb628cd550fc44bb21eb5",
    "etc/environment.d/90qt-a11y.conf": "a37e4b5d8105326664286407f2b31124d271c688129fd35ad0074d7ea08e430a"
}
AT_SPI_PROGRAMS = {"usr/libexec/at-spi-bus-launcher","usr/libexec/at-spi2-registryd"}
LIB_DIR = "usr/lib/x86_64-linux-gnu/"
DOC_DIR = "usr/share/doc/"
XR_FILE = LIB_DIR+"libXRes.so.1.0.0"
XR_SONAME = LIB_DIR+"libXRes.so.1"
XR_DOC = DOC_DIR+"libxres1"
SAFE_SYMLINKS = {
    ("libxres1",XR_SONAME):("libXRes.so.1.0.0",),
    ("libxres-dev",LIB_DIR+"libXRes.so"):("libXRes.so.1.0.0","libXRes.so.1"),
    ("libxres-dev",DOC_DIR+"libxres-dev"):("libxres1",),
}
TRIGGER_FILE = P("/var/lib/dpkg/triggers/File")
TRIGGER_NAMED = P("/var/lib/dpkg/triggers/ldconfig")
ALLOWED_EXISTING_CACHE_TRIGGERS = {
    ("/usr/share/man","man-db"),
    ("/usr/share/glib-2.0/schemas","libglib2.0-0t64"),
}

def file_triggers(data):
    rules = set()
    for line in data.decode("ascii").splitlines():
        m = re.fullmatch(fr"(/[A-Za-z0-9_.+/-]{{1,200}}) ({NAME})(?::amd64)?(?:/noawait)?",line)
        need(m is not None and "." not in m[1].split("/") and ".." not in m[1].split("/"))
        rules.add(m.groups())
    need(len(rules) <= 1024)
    return rules

def passive_atspi(name,data):
    need(name in PASSIVE_ATSPI_SHA and sha(data) == PASSIVE_ATSPI_SHA[name])

def ordinary_data_file(n,name):
    # Deliberate positive allowlist, not a fall-through below /usr. In particular
    # no system services, trust stores, non-AT-SPI autoactivation, or generic loader hooks.
    if name.startswith(DOC_DIR+n+"/"):
        return True
    if re.fullmatch(r"usr/share/man/man[1-9]/[A-Za-z0-9_.+@%=-]+\.gz",name):
        return True
    if n=="at-spi2-common" and re.fullmatch(r"usr/share/locale/[A-Za-z0-9_@.-]+/LC_MESSAGES/at-spi2-core\.mo",name):
        return True
    if n=="gsettings-desktop-schemas" and re.fullmatch(r"usr/share/glib-2\.0/schemas/[A-Za-z0-9.-]+\.(?:gschema\.xml|gschema\.override|enums\.xml)",name):
        return True
    if n=="xorg-sgml-doctools" and name.startswith(("usr/share/sgml/X11/","usr/share/xml/X11/")):
        return True
    if n=="xtrans-dev" and name.startswith(("usr/share/aclocal/","usr/include/X11/Xtrans/","usr/share/pkgconfig/")):
        return True
    if n in {"libxres-dev","libx11-dev","libx11-xcb-dev","libxext-dev","x11proto-dev",
             "libxcb1-dev","libxau-dev","libxdmcp-dev","libpthread-stubs0-dev"}:
        if name.startswith("usr/include/"):
            return True
        if re.fullmatch(r"usr/(?:lib/x86_64-linux-gnu|share)/pkgconfig/[A-Za-z0-9.+_-]+\.pc",name):
            return True
        if re.fullmatch(r"usr/lib/x86_64-linux-gnu/lib(?:XRes|X11|X11-xcb|Xext|Xau|Xdmcp|xcb)\.a",name):
            return True
    return n=="libxres1" and name==XR_FILE

def payload_scope(blob,n,rules):
    names, files, dirs, links = set(),set(),set(),{}
    with tarfile.open(fileobj=io.BytesIO(blob),mode="r:") as tar:
        for member in tar:
            tar_owner_mode(member)
            name = member.name.removeprefix("./")
            if member.isdir() and name in ("", "."):
                continue
            need(re.fullmatch(r"[A-Za-z0-9_+.@%=-]+(?:/[A-Za-z0-9_+.@%=-]+)*",name)
                 and not ({".",".."} & set(name.split("/"))) and name not in names)
            names.add(name)
            need(len(names) <= 8192)
            if member.isdir():
                dirs.add(name)
            elif member.issym():
                need(member.linkname in SAFE_SYMLINKS.get((n,name),()))
                links[name] = member.linkname
            else:
                files.add(name)
                if n=="at-spi2-core" and name in PASSIVE_ATSPI_SHA:
                    need(0 < member.size <= 16*1024)
                    passive_atspi(name,tar.extractfile(member).read())
                elif n=="at-spi2-core" and name in AT_SPI_PROGRAMS:
                    need(0 < member.size <= 2*MIB and member.mode & 0o111)
                    need(tar.extractfile(member).read(4) == b"\x7fELF")
                else:
                    need(ordinary_data_file(n,name) and not member.mode & 0o111)
            for path,pkg in rules:
                if "/" + name == path or ("/" + name).startswith(path + "/"):
                    need((path,pkg) in ALLOWED_EXISTING_CACHE_TRIGGERS)
    need(files or links)
    permitted_dirs = {str(par) for leaf in files|links.keys() for par in P(leaf).parents}
    need(dirs <= permitted_dirs)
    need(not any(str(par) in (files|links.keys()) for leaf in files|links.keys() for par in P(leaf).parents))
    return files,dirs,links

def verify_links(inventory):
    # Disallow collisions and link-through-directory payloads across the entire plan.
    leaves = {}
    dirs = set()
    for n,(regular,actual_dirs,links) in inventory.items():
        for key in regular|links.keys():
            need(key not in leaves)
            leaves[key] = n
        dirs |= actual_dirs
    need(not (dirs & leaves.keys()))
    need(not any(str(par) in leaves for leaf in leaves for par in P(leaf).parents))
    def provider(path,kind,target=None):
        if "libxres1" in inventory:
            reg,dirs_here,links_here = inventory["libxres1"]
            need((kind=="reg" and path in reg) or (kind=="dir" and path in dirs_here)
                 or (kind=="link" and links_here.get(path)==target))
        else:
            actual = P("/"+path)
            info = actual.lstat()
            need(info.st_uid == 0 and actual.parent.resolve() == actual.parent)
            owned = run([QUERY,"-S",str(actual)],limit=512).decode().strip()
            need(owned in (f"libxres1:amd64: {actual}",f"libxres1: {actual}"))
            if kind=="link":
                need(stat.S_ISLNK(info.st_mode) and os.readlink(actual)==target)
            else:
                need(info.st_mode & 0o022 == 0 and
                     ((kind=="reg" and stat.S_ISREG(info.st_mode)) or (kind=="dir" and stat.S_ISDIR(info.st_mode))))
    for n,(_regular,_dirs,links) in inventory.items():
        for name,target in links.items():
            need(target in SAFE_SYMLINKS.get((n,name),()))
            if name==DOC_DIR+"libxres-dev":
                provider(XR_DOC,"dir")
            else:
                provider(XR_FILE,"reg")
                if target=="libXRes.so.1":
                    provider(XR_SONAME,"link","libXRes.so.1.0.0")

def archive_bytes(file,row,owner):
    n, a, v, _, digest, size, *_ = row
    buf = read(file,4*MIB,owner)
    need(len(buf)==size and sha(buf)==digest)
    return buf

def check_deb(file, row, owner):
    if os.geteuid()==0:
        need(owner == 0 and re.fullmatch(CACHE_NAME,file.name) and
             re.fullmatch(r"/tmp/v060-noble-apt-[1-9][0-9]{0,20}-sealed/archives",str(file.parent)))
        for d in (file.parent,file.parent.parent):
            info = d.lstat()
            need(stat.S_ISDIR(info.st_mode) and info.st_uid==0 and info.st_mode & 0o077==0)
    n,a,v,*_ = row
    buf = archive_bytes(file,row,owner)
    ctrl = checked_control(run([DEB, "--ctrl-tarfile", str(file)], limit=512*1024))
    need((ctrl.get("Package"), ctrl.get("Architecture"), ctrl.get("Version")) == (n, a, v))
    rules = file_triggers(read(TRIGGER_FILE,256*1024,0))
    named = read(TRIGGER_NAMED,4*1024,0)
    need(re.fullmatch(rb"libc-bin(?::amd64)?(?:/noawait)?\n",named))
    need(run([DPKG,"--audit"],limit=16*1024) == b"")
    inventory = payload_scope(run([DEB,"--fsys-tarfile",str(file)],limit=16*MIB),n,rules)
    return buf,inventory

def stage_deb(original,sealed,row,runner_owner):
    # No privileged package parser sees original. Carry only held authenticated bytes to
    # an exclusively created path below our root-private transaction stage.
    exact = archive_bytes(original,row,runner_owner)
    write(sealed,exact)
    readback,inventory = check_deb(sealed,row,0)
    need(readback == exact)
    return inventory

def make_plan(root, owner):
    b, old = baseline()
    verify_policy(root)
    adds = seeds(root)

    known_files = {"at-spi2-core": ("/usr/libexec/at-spi-bus-launcher","/usr/libexec/at-spi2-registryd"),
                   "libxres-dev": ("/usr/include/X11/extensions/XRes.h","/usr/lib/x86_64-linux-gnu/pkgconfig/xres.pc")}
    for n in SEEDS:
        if n not in adds:
            need(n in old and old[n][2].endswith(" ok installed") and old[n][0] == "amd64")
            for f in known_files[n]:
                si = P(f).lstat()
                need(stat.S_ISREG(si.st_mode) and si.st_uid == 0 and si.st_mode & 0o022 == 0)
    need(not (adds.keys() & old.keys()))
    rows = {n: [n, a, v, *record(root,n,a,v)] for n,(a,v) in adds.items()}
    # n arch version source path hash bytes installed-KiB
    need(sum(r[6] for r in rows.values()) <= 16*MIB and sum(r[7] for r in rows.values()) <= 65536)
    specs = demand(root, adds)
    names = {}
    raw = run([APT, "--print-uris", "--yes", *INSTALL, *specs], root=root, limit=160*1024)
    # Bind the APT-generated cache basename to the authenticated path and size.
    name_rows = {n: [r[0], r[1], r[2], r[4], r[5], r[6]] for n,r in rows.items()}
    names = cache_names(raw, name_rows)
    for n in rows:
        rows[n].append(names[n])
    meta = list_files(root, owner)
    return {"baseline":b, "rows":rows, "meta":{k:sha(v) for k,v in meta.items()}}

def get_archives(root, owner):
    rec = make_plan(root, owner)
    fetched = {}
    for n, row in sorted(rec["rows"].items()):
        folder = root / ("download-" + n)
        folder.mkdir(mode=0o700)
        a, v = row[1:3]
        spec = f"{n}:{a}={v}" if a == "amd64" else f"{n}={v}"
        run([APT, "download", spec], root=root, cwd=folder, sec=20, file_cap=row[6])
        found = list(folder.iterdir())
        need(len(found) == 1)
        # Use the same exact signed row; direct filenames from APT are not authority.
        n1,a1,v1,src,path,digest,size,_kib,base = row
        buf, directory = check_deb(found[0], [n1,a1,v1,path,digest,size], owner)
        write(root/"archives"/base, buf)
        fetched[n1] = directory
    verify_links(fetched)
    digest, _ = baseline()
    need(digest == rec["baseline"])
    write(root/"plan.json", json.dumps(rec,sort_keys=True,separators=(",",":")).encode())

def protocol(raw, rec, root):
    need(len(raw) <= 128*1024 and b"\r" not in raw and b"\0" not in raw)
    hdr, sep, section = raw.partition(b"\n\n")
    need(sep and hdr.startswith(b"VERSION 3\n") and section.endswith(b"\n"))
    rows = rec["rows"]
    install, conf = set(), set()
    for line in section.decode("ascii").splitlines():
        cols = line.split(" ")
        need(len(cols) == 9)
        n, old, oldarch, oldma, compare, ver, arch, ma, act = cols
        need(n in rows and (old, oldarch, oldma, compare) == ("-", "-", "none", "<") and ma in V3)
        need((ver, arch) == (rows[n][2], rows[n][1]))
        if act == "**CONFIGURE**":
            need(n in install and n not in conf)
            conf.add(n)
        else:
            need(act == str(root/"archives"/rows[n][-1]) and n not in install)
            install.add(n)
    need(install == conf == rows.keys())

def hook(root):
    need(os.geteuid() == 0 and os.environ.get("APT_HOOK_INFO_FD") == "0" and
         os.environ.get("DPKG_FRONTEND_LOCKED") == "true")
    rec = json.loads(read(root/"plan.json", 32*1024, 0))
    need(baseline()[0] == rec["baseline"])
    protocol(sys.stdin.buffer.read(128*1024+1), rec, root)
    inventory = {}
    for n, a, v, src, path, digest, size, _kib, base in rec["rows"].values():
        _buf, inventory[n] = check_deb(root/"archives"/base, [n,a,v,path,digest,size], 0)
    verify_links(inventory)

def install(root, owner):
    need(os.geteuid() == 0 and re.fullmatch(r"[1-9][0-9]{0,6}", str(owner)))
    ensure_unpriv_dir(root,owner)
    sealed = root.with_name(root.name + "-sealed")
    proposed = json.loads(read(root/"plan.json",32*1024,owner))
    files = list_files(root, owner)
    frozen_methods = reauthenticate(files,root.with_name(root.name + "-apt-auth"))
    init(sealed,True,methods=frozen_methods)
    for k,v in sorted(files.items()):
        write(sealed/"lists"/k,v)
    # The unprivileged plan is only advisory. Independently compute closure/version/archive
    # identities from the freshly stock-authenticated same retained files and real dpkg baseline.
    rec = make_plan(sealed,0)
    need(rec == proposed)
    inventory = {}
    for n, a, v, src, path, digest, size, _kib, base in rec["rows"].values():
        inventory[n] = stage_deb(root/"archives"/base,sealed/"archives"/base,
                                 [n,a,v,path,digest,size],owner)
    verify_links(inventory)
    write(sealed/"plan.json",json.dumps(rec,sort_keys=True,separators=(",",":")).encode())
    src = read(root/"probe.py",64*1024,owner)
    need(sha(src) == sys.argv[4])
    write(sealed/"probe.py",src)
    # Wrapper argv are literal, and inside the root-private slash+digit-only directory.
    cmd = ("#!/bin/sh\nexec /usr/bin/python3 -IB " + str(sealed/"probe.py") + " hook " + str(sealed) + "\n")
    write(sealed/"guard",cmd.encode("ascii"))
    (sealed/"guard").chmod(0o500)
    adds = {n:(r[1],r[2]) for n,r in rec["rows"].items()}
    specs = demand(sealed,adds)
    before, old = baseline()
    need(before == rec["baseline"])
    run([APT,"--yes","--no-download",*INSTALL,*specs], root=sealed, sec=150)
    after = baseline()[1]
    need(after == {**old, **{n:[a,v,"install ok installed"] for n,(a,v) in adds.items()}})
    no_desktop()

def ensure_unpriv_dir(root, owner):
    s = root.lstat()
    need(stat.S_ISDIR(s.st_mode) and s.st_uid == owner and s.st_mode & 0o077 == 0)
    for d in ("lists","archives"):
        s = (root/d).lstat()
        need(stat.S_ISDIR(s.st_mode) and s.st_uid == owner and s.st_mode & 0o077 == 0)

def substrate():
    for name in ("at-spi2-core", "libx11-dev", "libxres1", "libxres-dev",
                 "libgtk-3-0t64", "libatk1.0-0t64", "libatk-bridge2.0-0t64",
                 "dbus-daemon", "xvfb", "xauth"):
        need(run([QUERY,"-W","-f=${db:Status-Status}",name],limit=64) == b"installed")
    for p in ("/usr/libexec/at-spi-bus-launcher", "/usr/libexec/at-spi2-registryd",
              "/usr/bin/dbus-daemon","/usr/bin/Xvfb","/usr/bin/xauth"):
        info = P(p).lstat()
        need(stat.S_ISREG(info.st_mode) and info.st_uid == 0 and info.st_mode & 0o111 and not info.st_mode & 0o022)
    run(["/usr/bin/pkg-config","--exists","x11","xres >= 1.2"])
    flags = run(["/usr/bin/pkg-config","--cflags","x11","xres"], limit=1024).decode("ascii").split()
    need(all(re.fullmatch(r"-I/usr/include(?:/[A-Za-z0-9_.+\-]+)*",f) for f in flags))
    run(["/usr/bin/cc","-Wall","-Werror","-fsyntax-only",*flags,"-x","c","-"],
        input_bytes=b"#include <X11/Xlib.h>\n#include <X11/extensions/XRes.h>\nint f(Display *d){int a,b;XResClientIdSpec s={0};return XResQueryVersion(d,&a,&b)+s.mask+XRES_CLIENT_ID_PID_MASK;}\n")
    run(["/usr/bin/python3","-IB","-c","import gi;gi.require_version('GLib','2.0');gi.require_version('Gio','2.0');from gi.repository import GLib,Gio;assert GLib.check_version(2,80,0) is None;assert Gio.DBusConnection and Gio.UnixConnection and Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT"])

def main():
    os.umask(0o077)
    mode = sys.argv[1]
    root = P(sys.argv[2])
    need(re.fullmatch(r"/tmp/v060-noble-apt-[1-9][0-9]{0,20}(?:-sealed)?",str(root)))
    need(mode == "hook" or not root.name.endswith("-sealed"))
    if mode == "hook":
        need(root.name.endswith("-sealed"))
        hook(root)
        return
    check_host()
    no_desktop()
    if mode == "bootstrap":
        need(os.geteuid() != 0 and re.fullmatch(r"[a-f0-9]{64}",sys.argv[3]))
        src = read(P(__file__),64*1024,os.geteuid())
        need(sha(src) == sys.argv[3])
        init(root)
        write(root/"probe.py",src)
    elif mode == "fetch":
        need(os.geteuid() != 0 and root.is_dir())
        ensure_unpriv_dir(root, os.geteuid())
        run([APT, "update", "--error-on=any"], root=root, sec=100, file_cap=48*MIB)
        list_files(root, os.geteuid())
        verify_policy(root)
    elif mode == "plan":
        need(os.geteuid() != 0)
        ensure_unpriv_dir(root,os.geteuid())
        get_archives(root,os.geteuid())
    elif mode == "install":
        install(root,int(sys.argv[3]))
    elif mode == "substrate":
        need(os.geteuid() != 0)
        substrate()
    else:
        raise Refused()

if __name__ == "__main__":
    try:
        main()
    except (Refused, ValueError, KeyError, IndexError, OSError, UnicodeError, subprocess.SubprocessError, tarfile.TarError):
        sys.exit(1)
