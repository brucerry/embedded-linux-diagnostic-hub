"""Observe a real SIGKILL in the exact f33 helper's two-rename Repair path."""

import errno
import hashlib
import json
import os
import platform
import pty
import re
import select
import shlex
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path

SOURCE = "f33f464ee337ca154630480a07977384198769ce"
TREE = "c1bf6acdce3472f6ccb89240edd70b986d13d7b6"
HELPER_SHA = "2e9b85232eef7852542fb449da0eb0679be572bdf9eb460665922466ef729259"
REPOSITORY = "brucerry/embedded-linux-diagnostic-hub"
REF = "refs/heads/ci/v060-macos-crash-gap-retake-f33"
DIAGNOSTIC_PARENT = "944dba76f11995fabe0709928fdc0eb455fea914"
TAG = "v0.6.0"
APP = "Diagnostic Hub.app"
STAGE = re.compile(r"\.DiagnosticHub-stage\.[A-Za-z0-9]{8}")
DOWNLOAD = re.compile(r"DiagnosticHub-download\.[A-Za-z0-9]{8}")
OS_PATH = "/usr/bin:/bin:/usr/sbin:/sbin"
FILES = {
    "infoPlist": "Contents/Info.plist",
    "mainExecutable": "Contents/MacOS/Diagnostic Hub",
    "appAsar": "Contents/Resources/app.asar",
}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def write_json(path, obj):
    with path.open("x", encoding="utf-8") as output:
        json.dump(obj, output, indent=2, sort_keys=True)
        output.write("\n")


def owned_dir(path):
    st = path.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid == os.getuid() and
            path.resolve(strict=True) == path, "Expected an owned physical directory")
    return [st.st_dev, st.st_ino]


def missing(path):
    try:
        path.lstat()
    except FileNotFoundError:
        return True
    return False


def bounded_file(path, limit):
    st = path.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and 0 < st.st_size <= limit
            and path.resolve(strict=True) == path, "Unexpected file type, alias or size")
    return st


def digest(path, limit=512 * 1024**2):
    before = bounded_file(path, limit)
    sha256 = hashlib.sha256()
    with path.open("rb") as source:
        remaining = before.st_size
        while remaining:
            part = source.read(min(remaining, 1024**2))
            require(part, "File ended before the observed size")
            sha256.update(part)
            remaining -= len(part)
        require(not source.read(1), "File grew during hashing")
        after = os.fstat(source.fileno())
    fields = ("st_dev", "st_ino", "st_size", "st_mtime_ns", "st_ctime_ns")
    require(all(getattr(before, key) == getattr(after, key) for key in fields),
            "File changed during hashing")
    return {"bytes": before.st_size, "sha256": sha256.hexdigest()}


def snapshot(bundle):
    return {"identity": owned_dir(bundle),
            "files": {key: digest(bundle / suffix) for key, suffix in FILES.items()}}


def stage_from_source(directory, source):
    stage = source.parent.parent
    require(source.name == APP and source.parent.name == "extracted" and
            stage.parent == directory and STAGE.fullmatch(stage.name),
            "Unexpected activation argument")
    return stage


def mirror_asset_name(arch):
    return f"Diagnostic-Hub-macos-{arch}.zip"


def curl_shim(root, argv):
    require(len(argv) == 11 and argv[:8] == [
        "--fail", "--silent", "--show-error", "--location", "--proto", "=https",
        "--proto-redir", "=https",
    ] and argv[9] == "-o", "Unexpected download arguments")
    arch = os.environ["HUB_CRASH_ARCH"]
    release = Path(os.environ["HUB_CRASH_RELEASE"])
    asset = mirror_asset_name(arch)
    manifest = f"macos-build-info-{arch}.json"
    base = f"https://github.com/{REPOSITORY}/releases/download/{TAG}"
    routes = {
        f"https://api.github.com/repos/{REPOSITORY}/releases/tags/{TAG}":
            (root / "release-fixture.json", "release.json"),
        f"{base}/{asset}": (release / asset, "app.zip"),
        f"{base}/{asset}.sha256": (release / (asset + ".sha256"), "checksum"),
        f"{base}/{manifest}": (release / manifest, "manifest.json"),
    }
    require(argv[8] in routes, "Unexpected network URL")
    src, name = routes[argv[8]]
    dst = Path(argv[10])
    require(dst.name == name and dst.parent.parent == Path(os.environ["TMPDIR"])
            and DOWNLOAD.fullmatch(dst.parent.name), "Unexpected download destination")
    owned_dir(root)
    owned_dir(dst.parent.parent)
    owned_dir(dst.parent)
    with src.open("rb") as source, dst.open("xb") as target:
        shutil.copyfileobj(source, target, 1024**2)


def mv_shim(root, argv):
    require(len(argv) == 2, "Unexpected move arguments")
    source, dest = map(Path, argv)
    directory = root / "Applications"
    target = directory / APP
    owned_dir(directory)
    require(source.is_relative_to(directory) and dest.is_relative_to(directory)
            and ".." not in source.parts + dest.parts, "Move outside the disposable install")
    if dest == target and source.name == APP:
        stage = stage_from_source(directory, source)
        owned_dir(stage)
        owned_dir(source)
        owned_dir(stage / "previous.app")
        require(missing(target), "Active target still exists at activation")
        # The first move ran real /bin/mv. Do not invoke the second move. Park until
        # the observer verifies the actual filesystem state and kills this session.
        marker = root / "activation-ready.json"
        pending = marker.with_suffix(".pending")
        require(missing(marker), "Duplicate activation barrier")
        write_json(pending, {"stage": stage.name, "pid": os.getpid(), "ppid": os.getppid()})
        os.rename(pending, marker)
        signal.alarm(120)
        while True:
            signal.pause()
    predecessor = dest if source == target else source
    stage = predecessor.parent
    require(predecessor.name == "previous.app" and stage.parent == directory and
            STAGE.fullmatch(stage.name) and target in (source, dest),
            "Unrecognized native move at the repair boundary")
    owned_dir(stage)
    os.execv("/bin/mv", ["/bin/mv", *argv])


def install_shim(directory, name):
    executable = shlex.quote(sys.executable)
    script = shlex.quote(str(Path(__file__).resolve(strict=True)))
    path = directory / name
    with path.open("x", encoding="ascii") as wrapper:
        wrapper.write(f'#!/bin/sh\nexec {executable} -I -B {script} {name} "$@"\n')
    path.chmod(0o700)


def wait_for_group_retirement(pid):
    deadline = time.monotonic() + 10
    absent = False
    while time.monotonic() < deadline:
        listing = subprocess.check_output(["/bin/ps", "-ax", "-o", "pgid="], timeout=3)
        groups = listing.split()
        require(0 < len(groups) <= 32768 and all(value.isdigit() for value in groups),
                "Could not read a bounded native process-group census")
        missing_now = str(pid).encode("ascii") not in groups
        if absent and missing_now:
            return
        absent = missing_now
        time.sleep(0.025)
    raise RuntimeError("Owned process group retirement was not observed")


class Installer:
    def __init__(self, helper, env, root, log, action):
        self.action = action
        self.log = log
        self.output = bytearray()
        self.confirmed = False
        self.status = None
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            try:
                os.chdir(root)
                os.execve("/bin/bash", ["/bin/bash", str(helper), "--version", TAG,
                                       "--directory", str(root / "Applications"),
                                       "--terminal", "--no-launch"], env)
            finally:
                os._exit(127)
        self.deadline = time.monotonic() + 180
        os.set_blocking(self.fd, False)

    def __enter__(self):
        return self

    def poll(self):
        if self.status is None:
            pid, status = os.waitpid(self.pid, os.WNOHANG)
            if pid:
                self.status = status

    def tick(self):
        require(time.monotonic() < self.deadline, "Installer observation exceeded its deadline")
        if select.select([self.fd], [], [], 0.05)[0]:
            try:
                part = os.read(self.fd, 4096)
            except OSError as error:
                if error.errno != errno.EIO:
                    raise
                part = b""
            require(len(self.output) + len(part) <= 32768, "Installer PTY output exceeded its limit")
            self.output.extend(part)
        else:
            part = b""
        self.poll()
        if not self.confirmed:
            match = re.search(rb"(Install|Repair|Replace) \[i\], or cancel \[c, default\]"
                              rb" \(launch disabled by --no-launch\): ", self.output)
            if match:
                require(match[1].decode("ascii") == self.action, "Unexpected installer review action")
                require(self.status is None, "Installer exited before consent")
                require(os.write(self.fd, b"i\n") == 2, "Could not submit fixture consent")
                self.confirmed = True
        return bool(part)

    def wait_for_marker(self, marker):
        while self.status is None and missing(marker):
            self.tick()
        require(self.confirmed and self.status is None, "Installer did not reach the activation barrier")
        bounded_file(marker, 1024)
        return json.loads(marker.read_bytes())

    def kill_at_barrier(self, marker):
        child = marker["pid"]
        self.poll()
        require(self.status is None and marker["ppid"] == self.pid and child != self.pid and child > 1,
                "Activation barrier is not a child of the active installer")
        ppid = subprocess.check_output(["/bin/ps", "-p", str(child), "-o", "ppid="], timeout=5)
        require(int(ppid) == self.pid and os.getpgid(child) == self.pid and
                os.getsid(child) == self.pid and os.getpgid(self.pid) == self.pid and
                os.getsid(self.pid) == self.pid, "The activation barrier escaped the owned PTY session")
        os.killpg(self.pid, signal.SIGKILL)
        while self.status is None:
            self.tick()
        require(os.WIFSIGNALED(self.status) and os.WTERMSIG(self.status) == signal.SIGKILL,
                "Native wait status did not report SIGKILL")
        wait_for_group_retirement(self.pid)
        return {"pid": self.pid, "shimPid": child, "directParent": int(ppid),
                "processGroup": self.pid, "session": self.pid, "waitStatus": self.status,
                "terminatingSignal": int(signal.SIGKILL), "ownedProcessGroupRetired": True}

    def wait_for_install(self):
        while self.status is None:
            self.tick()
        # After waitpid there may still be bounded terminal output to read.
        while self.tick():
            pass
        require(self.confirmed and os.waitstatus_to_exitcode(self.status) == 0 and
                b"No launch requested." in self.output and b"Installed Diagnostic Hub 0.6.0" in self.output,
                "Installer did not finish the agreed, launch-disabled operation")
        wait_for_group_retirement(self.pid)

    def __exit__(self, _kind, _error, _trace):
        try:
            self.poll()
            if self.status is None:
                try:
                    if os.getpgid(self.pid) == self.pid and os.getsid(self.pid) == self.pid:
                        os.killpg(self.pid, signal.SIGKILL)
                    else:
                        os.kill(self.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                _, self.status = os.waitpid(self.pid, 0)
                wait_for_group_retirement(self.pid)
        finally:
            os.close(self.fd)
            self.log.write_bytes(self.output)


def gap(directory, stage):
    require(STAGE.fullmatch(stage.name) and stage.parent == directory, "Unknown stage")
    require(set(directory.iterdir()) == {stage}, "Active bundle exists or an unexpected stage appeared")
    require(set(stage.iterdir()) == {stage / "previous.app", stage / "extracted", stage / "signature"},
            "Unexpected entries in the parked installation stage")
    return {"activeTargetAbsent": missing(directory / APP), "stage": stage.name,
            "stageIdentity": owned_dir(stage), "predecessor": snapshot(stage / "previous.app"),
            "unactivatedCandidate": snapshot(stage / "extracted" / APP),
            "stockSignatureReadback": digest(stage / "signature", 65536)}


def git(source, *args):
    return subprocess.check_output(["/usr/bin/git", "-C", str(source), *args],
                                   timeout=10, text=True).strip()


def exercise(source, output, arch, report):
    release = source / "release"
    version = TAG[1:]
    asset = mirror_asset_name(arch)
    helper = release / "download-run-macos.sh"
    info = release / f"macos-build-info-{arch}.json"
    archive = release / asset
    code = digest(helper, 64 * 1024)
    package = digest(archive)
    manifest_file = digest(info, 64 * 1024)
    manifest = json.loads(info.read_bytes())
    require(code["sha256"] == HELPER_SHA and code == digest(source / "public" / helper.name),
            "Staged helper differs from the frozen source")
    require(all(manifest.get(key) == value for key, value in {
        "platform": "darwin", "arch": arch, "version": version, "commit": SOURCE,
        "sha256": package["sha256"], "asset": asset,
    }.items()), "Staged package manifest differs from the package or pinned source")
    for file, stamp in [(helper, code), (archive, package)]:
        checksum = file.with_suffix(file.suffix + ".sha256")
        bounded_file(checksum, 4096)
        require(checksum.read_bytes() == f'{stamp["sha256"]}  {file.name}\n'.encode("ascii"),
                "Staged checksum disagrees")
    report["package"] = {archive.name: package, info.name: manifest_file, helper.name: code,
                         "nativeBash": digest(Path("/bin/bash")), "nativeMv": digest(Path("/bin/mv"))}
    runner_temp = output.parent
    with tempfile.TemporaryDirectory(prefix="hub-mac-crash-gap.", dir=runner_temp) as fixture:
        root = Path(fixture)
        home, directory = root / "home", root / "Applications"
        mirror, cut = root / "mirror", root / "cut"
        for folder in (home, directory, mirror, cut):
            folder.mkdir(mode=0o700)
        for shim in (mirror, cut):
            install_shim(shim, "curl")
        install_shim(cut, "mv")
        fixture_release = {"tag_name": TAG, "target_commitish": SOURCE, "draft": False}
        write_json(root / "release-fixture.json", fixture_release)
        report["offlineReleaseMetadataFixture"] = fixture_release

        def installer(name, action, shims):
            temp = root / (name + "-downloads")
            temp.mkdir(mode=0o700)
            env = {"PATH": f"{shims}:{OS_PATH}", "HOME": str(home), "TMPDIR": str(temp),
                   "HUB_CRASH_ROOT": str(root), "HUB_CRASH_RELEASE": str(release),
                   "HUB_CRASH_ARCH": arch, "TERM": "dumb"}
            return Installer(helper, env, root, output / (name + ".pty.log"), action)

        report["phase"] = "baseline-install"
        with installer("baseline", "Install", mirror) as child:
            child.wait_for_install()
        target = directory / APP
        before = snapshot(target)
        require(before["files"]["appAsar"]["sha256"] == manifest["asarSHA256"] and
                set(directory.iterdir()) == {target}, "The baseline is not the exact staged app")
        report["originalActive"] = before
        report["phase"] = "repair-activation-barrier"
        with installer("repair", "Repair", cut) as child:
            marker = child.wait_for_marker(root / "activation-ready.json")
            require(type(marker["stage"]) is str and STAGE.fullmatch(marker["stage"]),
                    "Unexpected stage identity in activation barrier")
            stage = directory / marker["stage"]
            paused = gap(directory, stage)
            require(paused["activeTargetAbsent"] and paused["predecessor"] == before and
                    paused["unactivatedCandidate"]["files"] == before["files"] and
                    paused["unactivatedCandidate"]["identity"] != before["identity"],
                    "The real two-rename state was not observed")
            report["beforeSignal"] = paused
            report["phase"] = "macos-sigkill"
            report["signal"] = child.kill_at_barrier(marker)
        report["phase"] = "post-sigkill-filesystem"
        report["afterSignal"] = gap(directory, stage)
        require(report["afterSignal"] == paused, "The actual on-disk gap did not survive SIGKILL")
        report["phase"] = "fresh-helper-invocation"
        with installer("restart", "Install", mirror) as child:
            child.wait_for_install()
        installed = snapshot(target)
        require(installed["files"] == before["files"] and
                installed["identity"] not in (before["identity"], paused["unactivatedCandidate"]["identity"])
                and owned_dir(stage) == paused["stageIdentity"]
                and snapshot(stage / "previous.app") == paused["predecessor"]
                and snapshot(stage / "extracted" / APP) == paused["unactivatedCandidate"]
                and digest(stage / "signature", 65536) == paused["stockSignatureReadback"]
                and set(directory.iterdir()) == {target, stage}, "Fresh install adopted or changed the orphan stage")
        report["restart"] = {"reviewAction": "Install", "newActive": installed,
                             "originalStageAndBundlesRetained": True}
        require(digest(helper) == code and digest(archive) == package and digest(info) == manifest_file,
                "The tested installer inputs changed")


def main():
    os.umask(0o077)
    require(sys.platform == "darwin" and os.getuid() != 0 and
            os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted" and
            os.environ.get("GITHUB_REPOSITORY") == REPOSITORY and
            os.environ.get("GITHUB_REF") == REF and os.environ.get("GITHUB_RUN_ATTEMPT") == "1",
            "This diagnostic requires its dedicated hosted native run")
    runner_temp = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    owned_dir(runner_temp)
    workspace = Path(os.environ["GITHUB_WORKSPACE"]).resolve(strict=True)
    source = workspace / "candidate"
    owned_dir(source)
    require(git(source, "rev-parse", "HEAD") == SOURCE and
            git(source, "rev-parse", "HEAD^{tree}") == TREE and
            git(source, "status", "--porcelain", "--untracked-files=no") == "",
            "Candidate source or tracked bytes differ")
    diagnostic_sha, run = os.environ["GITHUB_SHA"], os.environ["GITHUB_RUN_ID"]
    require(re.fullmatch(r"[0-9a-f]{40}", diagnostic_sha) and re.fullmatch(r"[1-9][0-9]{0,31}", run)
            and git(workspace, "rev-parse", "HEAD") == diagnostic_sha
            and git(workspace, "rev-parse", "HEAD^") == DIAGNOSTIC_PARENT
            and git(workspace, "rev-parse", "HEAD^^") == SOURCE, "Unexpected Actions context")
    arch = os.environ["HUB_MAC_ARCH"]
    require({"arm64": "arm64", "x64": "x86_64"}.get(arch) == platform.machine(),
            "Native lane architecture differs")
    output = runner_temp / "hub-macos-crash-gap-evidence"
    output.mkdir(mode=0o700)
    report = {"kind": "macos-f33-native-sigkill-repair-gap", "releaseAcceptance": False,
              "candidateCommit": SOURCE, "candidateTree": TREE, "diagnosticCommit": diagnostic_sha,
              "runId": run, "runAttempt": "1", "architecture": arch, "macOS": platform.mac_ver()[0],
              "phase": "package-binding", "status": "refused"}
    try:
        exercise(source, output, arch, report)
        report["phase"] = "completed"
        report["status"] = "persistent-gap-observed"
    finally:
        write_json(output / "result.json", report)


if __name__ == "__main__":
    if len(sys.argv) > 1:
        name = sys.argv[1]
        root = Path(os.environ["HUB_CRASH_ROOT"])
        require(name in ("curl", "mv") and sys.platform == "darwin", "Unknown fixture shim")
        {"curl": curl_shim, "mv": mv_shim}[name](root, sys.argv[2:])
    else:
        main()
