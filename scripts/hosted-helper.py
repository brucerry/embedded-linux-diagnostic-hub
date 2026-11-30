import hashlib
import os
import pathlib
import platform
import stat
import subprocess
import sys
import time

def query(*argv, timeout=5):
    return subprocess.check_output(argv, env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"},
                                   stdin=subprocess.DEVNULL, text=True, timeout=timeout).strip()

import json
import re
import tarfile

def verify_stock(raw, expected_package=None, through="bytes"):
    p = pathlib.Path(raw).resolve(strict=True)
    desc = str(p)
    assert desc.startswith(("/usr/bin/", "/usr/lib/gcc/", "/usr/libexec/gcc/"))
    meta = p.lstat()
    assert stat.S_ISREG(meta.st_mode) and meta.st_uid == 0 and not meta.st_mode & 0o7022
    assert 0 < meta.st_size <= 128 * 1024 * 1024
    if through == "path":
        return p
    output = query("/usr/bin/dpkg-query", "-S", desc, timeout=15)
    if through == "lookup":
        return p
    owners = output.splitlines()
    assert len(owners) == 1
    name, recorded = owners[0].rsplit(": ", 1)
    assert recorded == desc
    if expected_package:
        assert name.split(":")[0] == expected_package
    if through == "owner":
        return p
    assert query("/usr/bin/dpkg-query", "-W", "-f=${Status}", name) == "install ok installed"
    if through == "package":
        return p
    db = query("/usr/bin/dpkg-query", "--control-path", name, "md5sums")
    matches = [l.split(maxsplit=1)[0] for l in pathlib.Path(db).read_text(encoding="ascii").splitlines()
               if l.split(maxsplit=1)[-1] == desc.lstrip("/")]
    st = lambda i: (i.st_dev, i.st_ino, i.st_uid, i.st_mode, i.st_size, i.st_mtime_ns, i.st_ctime_ns)
    with os.fdopen(os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        data = f.read(meta.st_size + 1)
        assert len(data) == meta.st_size and st(os.fstat(f.fileno())) == st(meta) == st(p.lstat())
    assert matches == [hashlib.md5(data, usedforsecurity=False).hexdigest()]
    return p, hashlib.sha256(data).hexdigest()


GCC = "/usr/bin/x86_64-linux-gnu-gcc-15"
GCC_PACKAGE = "gcc-15-x86-64-linux-gnu"


def gcc_lookup(_root):
    desc = str(verify_stock(GCC, GCC_PACKAGE, through="path"))
    started = time.monotonic()
    try:
        output = query("/usr/bin/dpkg-query", "-S", desc, timeout=15)
        result = ("record-within-five-seconds" if time.monotonic() - started <= 5
                  else "record-after-five-seconds") if output else "empty-output"
    except subprocess.TimeoutExpired:
        result = "timed-out"
    except subprocess.CalledProcessError as error:
        result = "not-found-or-query-error" if error.returncode == 1 else "query-error"
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="ascii") as out:
        out.write("result=" + result + "\n")


def gcc_path(name):
    cc, _ = verify_stock(GCC, GCC_PACKAGE)
    p = query(str(cc), "-print-prog-name=" + name)
    return p if "/" in p else "/usr/bin/" + p


def check_host(_root):
    assert 'VERSION_ID="26.04"' in pathlib.Path("/etc/os-release").read_text().splitlines()
    assert platform.system() == "Linux" and platform.machine() == "x86_64" and os.getuid() > 0


def check_compiler(_root):
    cc, _ = verify_stock(GCC, GCC_PACKAGE)
    assert query(str(cc), "-dumpmachine") == "x86_64-linux-gnu"


def check_bfd():
    ld, digest = verify_stock("/usr/bin/x86_64-linux-gnu-ld.bfd", "binutils-x86-64-linux-gnu")
    assert query(str(ld), "--version").startswith("GNU ld")
    return ld, digest


def toolchain(root):
    cc, cc_digest = verify_stock(GCC, GCC_PACKAGE)
    ld, digest = check_bfd()
    tool = root/"tools"
    tool.mkdir(mode=0o700)
    # This one closed wrapper is only on this command's private -B search path.
    wrapper = tool/"ld.bfd"
    stamp = root/"bfd-invoked"
    assert re.fullmatch(r"/[A-Za-z0-9/_.-]+", str(stamp))
    wrapper.write_text(f"#!/bin/sh\nset -euC\nprintf 'bfd\\n' > '{stamp}'\nexec '{ld}' \"$@\"\n")
    wrapper.chmod(0o700)
    flags = ["-B" + str(tool) + "/", "-fuse-ld=bfd"]
    assert pathlib.Path(query(str(cc), *flags, "-print-prog-name=ld.bfd")) == wrapper
    (root/"selection.json").write_text(json.dumps({"cc":str(cc),"ccSha256":cc_digest,"ld":str(ld),"ldSha256":digest,
        "wrapperSha256":hashlib.sha256(wrapper.read_bytes()).hexdigest()}))
    print("Compiled test will select the verified GNU BFD linker through the private prefix")


PINS = {"node_api.h":"2d4560831e525b47b060ec8a0864ab73993df9e20215ce9f0fe7b24cd31af32a",
        "node_api_types.h":"a25356630d3058f0a0c8937d9f297e9471e037fda58c2696d8a505c2bd99cb00",
        "js_native_api.h":"82d3708ce120f8000ec34d72e1aa70b0d7d8a43027986293681374a71b2cb840",
        "js_native_api_types.h":"4f19cb90d240765cc0961d92a1ee20f65fdc50db7de1ab0a5cb6bc227224e1a0"}


def acquire(root):
    def fetch(url, fn, cap, exact):
        subprocess.run(["/usr/bin/curl","--fail","--silent","--show-error","--proto","=https",
                        "--max-time","30","--max-filesize",str(cap),"--output",str(fn),url],
                       check=True, timeout=35)
        assert 0 < fn.stat().st_size <= cap and hashlib.sha256(fn.read_bytes()).hexdigest() == exact
    commit = "8078fb5f83b4d87c70e9806b1f90881a5c26da05"
    source = root/"rename-noreplace.c"
    fetch("https://raw.githubusercontent.com/brucerry/embedded-linux-diagnostic-hub/"+commit+
          "/native/linux-rename-noreplace/rename-noreplace.c",source,1024*1024,
          "532a20aa6d5af4c651bf393220a0a221565818a74b33eb9356a01ce8b79edf01")
    sdk = root/"node.tar.gz"
    fetch("https://nodejs.org/dist/v24.22.0/node-v24.22.0-linux-x64.tar.gz",sdk,58256361,
          "28ea0a438de9a13bd7891fd758eee6c7819ee8af5442dfd8d45bd65e56d4228c")
    assert sdk.stat().st_size == 58256361
    incl=root/"include"
    incl.mkdir(mode=0o700)
    prefix="node-v24.22.0-linux-x64/include/node/"
    seen=set()
    with tarfile.open(sdk,"r|gz") as items:
        for member in items:
            if member.name.startswith(prefix) and member.name[len(prefix):] in PINS:
                name=member.name[len(prefix):]
                assert member.isfile() and name not in seen and 0 < member.size <= 65536
                data=items.extractfile(member).read()
                assert hashlib.sha256(data).hexdigest()==PINS[name]
                (incl/name).write_bytes(data)
                seen.add(name)
    assert seen==set(PINS)
    print("Frozen native source and all four Node API header bytes match")


def build(root):
    s=json.loads((root/"selection.json").read_text())
    cc, digest = verify_stock(GCC, GCC_PACKAGE)
    assert str(cc) == s["cc"] and digest == s["ccSha256"]
    assert query(str(cc), "-dumpmachine") == "x86_64-linux-gnu"
    tools=root/"tools"
    wrapper=tools/"ld.bfd"
    assert hashlib.sha256(wrapper.read_bytes()).hexdigest()==s["wrapperSha256"]
    assert verify_stock("/usr/bin/x86_64-linux-gnu-ld.bfd","binutils-x86-64-linux-gnu")[1]==s["ldSha256"]
    assert not (root/"bfd-invoked").exists()
    binary=root/"diagnostic_hub_rename_noreplace.node"
    src=root/"rename-noreplace.c"
    includes=root/"include"
    argv=[s["cc"],"-B"+str(tools)+"/","-fuse-ld=bfd","-std=c17","-shared","-fPIC","-Wall","-Wextra",
          "-Werror","-fvisibility=hidden","-DNAPI_VERSION=8","-I",str(includes),str(src),"-o",str(binary)]
    subprocess.run(argv,cwd=root,env={"PATH":"/usr/bin:/bin","LC_ALL":"C","TMPDIR":str(root)},
                   stdin=subprocess.DEVNULL,check=True,timeout=30)
    assert (root/"bfd-invoked").read_bytes()==b"bfd\n"
    elf=binary.read_bytes()
    assert 64<=len(elf)<=1024*1024 and elf[:6]==b"\x7fELF\x02\x01"
    assert int.from_bytes(elf[16:18],"little")==3 and int.from_bytes(elf[18:20],"little")==62
    output=query("/usr/bin/readelf","--dyn-syms","--wide",str(binary))
    assert re.search(r"\bGLOBAL\s+DEFAULT\s+[0-9]+\s+napi_register_module_v1\b",output)
    print("Diagnostic helper built with verified GNU linker; ELF64 x86-64 and Node registration export verified")
    with (root/"helper-build.sha256").open("x", encoding="ascii") as f:
        f.write(hashlib.sha256(elf).hexdigest() + "\n")
    print("Recorded exact same-job helper SHA-256")


checks = {
    "host": check_host,
    "gcc-path": lambda _root: verify_stock(GCC, GCC_PACKAGE, through="path"),
    "gcc-lookup": gcc_lookup,
    "gcc-owner": lambda _root: verify_stock(GCC, GCC_PACKAGE, through="owner"),
    "gcc-package": lambda _root: verify_stock(GCC, GCC_PACKAGE, through="package"),
    "gcc-bytes": lambda _root: verify_stock(GCC, GCC_PACKAGE),
    "compiler": check_compiler,
    "cc1": lambda _root: verify_stock(gcc_path("cc1")),
    "collect2": lambda _root: verify_stock(gcc_path("collect2")),
    "assembler": lambda _root: verify_stock(gcc_path("as")),
    "bfd": lambda _root: check_bfd(),
    "toolchain": toolchain,
    "acquire": acquire,
    "build": build,
}
assert len(sys.argv) == 3 and sys.argv[1] in checks
r=pathlib.Path(sys.argv[2]).resolve(strict=True)
assert r.parent==pathlib.Path(os.environ["RUNNER_TEMP"]).resolve() and r.name=="helper-only"
assert r.stat().st_uid==os.getuid() and r.stat().st_mode&0o777==0o700
checks[sys.argv[1]](r)
