import base64
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

from types import ModuleType

FROZEN = "25940ec4a53b9fc16b681b75ffb31ee156298476"
FROZEN_TREE = "4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9"
SELECTED = "906fe1e11394083d5239d55ac852fd754833d37f"
SELECTED_TREE = "a39e3c52242ceea837195853e8815a844208ea4a"
FINAL = b"HUB_FROZEN_CANCEL_COMPILE_ONLY_OK\n"
SUB_PREFIX = b"HUB_FROZEN_CANCEL_COMPILE_SUBSTAGE "
SUBSTAGES = frozenset((
    "compile-tool-import", "compile-entry-identity", "compile-source-taps",
    "compile-main", "compile-preload", "compile-renderer-boundary",
    "compile-renderer", "compile-renderer-readback",
))
SUB_RECORDS = {SUB_PREFIX + stage.encode("ascii") + b"\n": stage for stage in SUBSTAGES}
MAX_RESULT = max(len(FINAL), *(len(record) for record in SUB_RECORDS))
WORKSPACE = b"packages: []\n"


class CompileObservation(Exception):
    pass


def require(check):
    if not check:
        raise RuntimeError("refused")


def invoke(argv, *, cwd, env, expect_finite=False):
    # Outer hosted timeout is the only time limit; there is no force/cleanup retry.
    if not expect_finite:
        subprocess.run(argv, cwd=cwd, env=env, check=True,
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL)
        return
    with subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as child:
        received = bytearray()
        overflow = False
        assert child.stdout is not None
        for chunk in iter(lambda: child.stdout.read(4096), b""):
            if not overflow and len(received) + len(chunk) <= MAX_RESULT:
                received.extend(chunk)
            else:
                overflow = True
        status = child.wait()
        record = bytes(received)
        if status == 1 and not overflow and record in SUB_RECORDS:
            raise CompileObservation(SUB_RECORDS[record])
        require(status == 0 and not overflow and received == FINAL)


def load_checker():
    p = Path(__file__).resolve().parent / "frozen_cancel_checkout.py"
    require(p.resolve() == p and p.is_file())
    source = p.read_bytes()
    require(hashlib.sha256(source).hexdigest() ==
            "9f9b1bb104227cbdeaa5b63b96a047105db2240c621ebe3b8f4e0dbc75415bde")
    checker = ModuleType("frozen_cancel_checkout_private")
    checker.__file__ = str(p)
    sys.modules[checker.__name__] = checker
    exec(compile(source, str(p), "exec", dont_inherit=True), checker.__dict__)
    return checker.verify_frozen_cancel_materialized_stage


def verify_compiler_archives(root, records):
    expected_versions = {"esbuild": "0.28.2", "@esbuild/linux-x64": "0.28.2",
                         "vite": "8.3.2", "rolldown": "1.2.12",
                         "@rolldown/binding-linux-x64-gnu": "1.2.12",
                         "lightningcss": "1.33.0", "lightningcss-linux-x64-gnu": "1.33.0"}
    for name, version in expected_versions.items():
        dep = root / "node_modules" / name
        require(dep.resolve() == dep and dep.is_dir())
        pin = records["node_modules/" + name]
        require(pin["version"] == version)
        digest = base64.b64decode(pin["integrity"][7:], validate=True).hex()
        cache = root / "npm-cache/_cacache/content-v2/sha512" / digest[:2] / digest[2:4] / digest[4:]
        require(cache.resolve() == cache and cache.is_file() and cache.stat().st_size <= 96 * 1024 * 1024)
        with cache.open("rb") as stream:
            require(hashlib.file_digest(stream, "sha512").hexdigest() == digest)
        files = set()
        total = 0
        with tarfile.open(cache, "r:gz") as archive:
            for item in archive:
                p = Path(item.name)
                require(not p.is_absolute() and p.parts[0] == "package" and
                        all(x not in (".", "..") for x in p.parts))
                if item.isdir():
                    continue
                require(item.isfile() and len(p.parts) >= 2 and len(files) < 2500)
                rel = Path(*p.parts[1:])
                require(rel not in files)
                files.add(rel)
                total += item.size
                require(total <= 192 * 1024 * 1024)
                installed = dep / rel
                require(installed.resolve() == installed and installed.is_file() and
                        installed.stat().st_size == item.size)
                with installed.open("rb") as disk, archive.extractfile(item) as expected:
                    require(hashlib.file_digest(disk, "sha256").digest() ==
                            hashlib.file_digest(expected, "sha256").digest())
        require(files and all(p.is_dir() and not p.is_symlink() or p.relative_to(dep) in files
                              for p in dep.rglob("*")))


def main(repo: Path, temp_base: Path, tool_path: str, phase):
    os.umask(0o077)
    verify_frozen_cancel_materialized_stage = load_checker()
    require(sys.version_info >= (3, 12) and os.name == "posix")
    require(re.fullmatch(r"[0-9a-f]{40}", SELECTED))
    require(repo.is_absolute() and repo.resolve() == repo)
    require(temp_base.is_absolute() and temp_base.resolve() == temp_base)
    require(all(part.startswith("/") for part in tool_path.split(":")))
    tools = {name: shutil.which(name, path=tool_path) for name in ("git", "node", "npm")}
    require(all(value is not None and Path(value).is_absolute() for value in tools.values()))
    outer = Path(tempfile.mkdtemp(prefix="hub-frozen-cancel-", dir=temp_base))
    src, home, scratch = (outer / name for name in ("src-checkout", "home", "tmp"))
    for entry in (src, home, scratch):
        entry.mkdir(mode=0o700)
    user_config, global_config = (outer / name for name in ("npm-user.rc", "npm-global.rc"))
    for config in (user_config, global_config):
        with config.open("xb"):
            pass
    env = {"PATH": tool_path, "HOME": str(home), "TMPDIR": str(scratch),
           "CI": "true", "LANG": "C.UTF-8", "TZ": "UTC",
           "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null",
           "NPM_CONFIG_USERCONFIG": str(user_config), "NPM_CONFIG_GLOBALCONFIG": str(global_config),
           "NPM_CONFIG_REGISTRY": "https://registry.npmjs.org/",
           "NPM_CONFIG_CACHE": str(outer / "npm-cache"),
           "NPM_CONFIG_STRICT_SSL": "true", "NPM_CONFIG_FETCH_RETRIES": "0"}

    def git(*args, limit=1 << 20):
        data = subprocess.check_output([tools["git"], *args], cwd=repo, env=env,
                                       stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        require(len(data) <= limit)
        return data

    require(git("rev-parse", f"{FROZEN}^{{tree}}").decode().strip() == FROZEN_TREE)
    require(git("rev-parse", f"{SELECTED}^{{tree}}").decode().strip() == SELECTED_TREE)
    require(git("rev-list", "--parents", "-n", "1", SELECTED).decode().strip()
            == f"{SELECTED} {FROZEN}")
    fixed = ["ls-tree", "-r", "-t", "-l", "-z", "--full-tree"]
    frozen_listing = git(*fixed, FROZEN_TREE)
    selected_listing = git(*fixed, SELECTED_TREE)
    phase("materialize")
    archive = outer / "selected.tar"
    with archive.open("xb") as out:
        subprocess.run([tools["git"], "archive", "--format=tar", SELECTED], cwd=repo, env=env,
                       check=True, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.DEVNULL)
    require(archive.stat().st_size <= 32 * 1024 * 1024)
    with tarfile.open(archive, "r:") as tar:
        members = tar.getmembers()
        require(len(members) == 1411 and all(x.isdir() or x.isfile() for x in members))
        tar.extractall(src, members=members, filter="data")
    src_fd = os.open(src, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)

    def verify():
        fd_stat, path_stat = os.fstat(src_fd), os.stat(src, follow_symlinks=False)
        require((fd_stat.st_dev, fd_stat.st_ino) == (path_stat.st_dev, path_stat.st_ino))
        verify_frozen_cancel_materialized_stage(src_fd, frozen_listing, selected_listing)

    try:
        phase("source-preflight")
        verify()
        import json
        package = ["package.json", "package-lock.json"]
        original = {part: (src / part).read_bytes() for part in package}
        dormant = src / "tests/fixtures/memory-product-frozen-native-cancel-local-plan.ts"
        require(hashlib.sha256(dormant.read_bytes()).hexdigest() ==
                "06952ecddcfccd2dafa17d89c58b99844aa8a485d62e73f37e6f42feceb680c7")
        records = json.loads(original["package-lock.json"])["packages"]
        require(len(records) == 416)
        for name, meta in records.items():
            if not name:
                continue
            require(re.fullmatch(r"https://registry\.npmjs\.org/[^\s?#]+", meta.get("resolved", "")))
            require(re.fullmatch(r"sha512-[A-Za-z0-9+/]{86}==", meta.get("integrity", "")))
        for name, data in original.items():
            with (outer / name).open("xb") as out:
                out.write(data)
        phase("tool-preparation")
        node_version = subprocess.check_output([tools["node"], "--version"], env=env,
                                               cwd=outer, stderr=subprocess.DEVNULL)
        require(node_version == b"v24.22.0\n")
        invoke([tools["npm"], "ci", "--include=dev", "--include=optional", "--ignore-scripts",
                "--no-audit", "--no-fund"], cwd=outer, env=env)
        require(all((outer / name).read_bytes() == data for name, data in original.items()))
        verify()
        verify_compiler_archives(outer, records)
        phase("compile-inputs")
        workspace_marker = outer / "pnpm-workspace.yaml"
        with workspace_marker.open("xb") as marker:
            marker.write(WORKSPACE)
        here = Path(__file__).resolve().parent
        # Driver/core are exact child overlay pins; copy the driver, not build products.
        build_inputs = outer / "compiler-inputs"
        build_inputs.mkdir(mode=0o700)
        pins = ("source", "pins", "supplement", "main-transform", "tap-transform")
        for part in pins:
            name = f"memory-product-frozen-native-cancel-{part}.ts"
            with (build_inputs / name).open("xb") as out:
                out.write((src / "tests/fixtures" / name).read_bytes())
        for name in ("compile-entry.ts", "desktop-compiler.ts"):
            with (build_inputs / name).open("xb") as out:
                out.write((here / name).read_bytes())
        bootstrap = outer / "compile-entry.mjs"
        require((outer / "node_modules/@esbuild/linux-x64/bin/esbuild").is_file())
        phase("compile-bootstrap")
        invoke([str(outer / "node_modules/@esbuild/linux-x64/bin/esbuild"),
                str(build_inputs / "compile-entry.ts"),
                "--bundle", "--packages=external", "--platform=node", "--format=esm",
                "--outfile=" + str(bootstrap)], cwd=outer, env=env)
        verify()
        phase("compile")
        invoke([tools["node"], "--permission", "--allow-fs-read=" + str(outer),
                "--allow-child-process",
                "--allow-addons", str(bootstrap), str(src), str(outer)],
               cwd=src, env=env, expect_finite=True)
        phase("source-readback")
        require(workspace_marker.resolve() == workspace_marker and workspace_marker.is_file() and
                workspace_marker.stat().st_nlink == 1 and workspace_marker.read_bytes() == WORKSPACE)
        verify()
        verify_compiler_archives(outer, records)
        require(all((outer / name).read_bytes() == data for name, data in original.items()))
    finally:
        os.close(src_fd)


if __name__ == "__main__":
    phases = {"guard", "materialize", "source-preflight", "tool-preparation", "compile",
              "compile-inputs", "compile-bootstrap", "source-readback"}
    state = "guard"
    def phase(value):
        global state
        require(value in phases)
        state = value
    try:
        require(len(sys.argv) == 4)
        main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], phase)
    except CompileObservation as fault:
        require(state == "compile" and len(fault.args) == 1 and fault.args[0] in SUBSTAGES)
        print("HUB_FROZEN_CANCEL_COMPILE_ONLY_REFUSED phase=compile substage=" + fault.args[0], file=sys.stderr)
        raise SystemExit(1) from None
    except Exception:
        print("HUB_FROZEN_CANCEL_COMPILE_ONLY_REFUSED phase=" + state, file=sys.stderr)
        raise SystemExit(1) from None
    print(FINAL.decode().strip())
