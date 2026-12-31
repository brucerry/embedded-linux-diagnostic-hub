"""Observe recovery from SIGKILL after the exact macOS installer atomically activates Repair."""

import ctypes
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
import struct
import subprocess
import sys
import tempfile
import time
from pathlib import Path

REPOSITORY = "brucerry/embedded-linux-diagnostic-hub"
TAG = "v0.6.0"
APP = "Diagnostic Hub.app"
STATE = ".DiagnosticHub-activation-v1"
ACTIVATOR = "Contents/MacOS/diagnostic-hub-macos-activate"
STAGE = re.compile(r"\.DiagnosticHub-stage\.[A-Za-z0-9]{8}")
DOWNLOAD = re.compile(r"DiagnosticHub-download\.[A-Za-z0-9]{8}")
OS_PATH = "/usr/bin:/bin:/usr/sbin:/sbin"
FILES = {
    "infoPlist": "Contents/Info.plist",
    "mainExecutable": "Contents/MacOS/Diagnostic Hub",
    "appAsar": "Contents/Resources/app.asar",
    "nativeActivator": ACTIVATOR,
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
    return [str(st.st_dev), str(st.st_ino)]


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


def open_shim(root, argv):
    directory = root / "Applications"
    require(argv == ["-n", "-a", str(directory / APP)], "Unexpected launch arguments")
    owned_dir(directory)
    stages = [path for path in directory.iterdir() if STAGE.fullmatch(path.name)]
    require(len(stages) == 1, "Expected one owned activation stage")
    owned_dir(stages[0])
    owned_dir(directory / STATE)
    bounded_file(directory / STATE / "pending", 1024)
    # The packaged activator has already swapped the bundles. Hold only its
    # launch request while the observer reads the real transaction and kills its session.
    marker = root / "activation-ready.json"
    pending = marker.with_suffix(".pending")
    require(missing(marker), "Duplicate activation barrier")
    write_json(pending, {"stage": stages[0].name, "pid": os.getpid(), "ppid": os.getppid()})
    os.rename(pending, marker)
    signal.alarm(120)
    while True:
        signal.pause()


def native_parent(pid):
    return int(subprocess.check_output(["/bin/ps", "-p", str(pid), "-o", "ppid="], timeout=5))


def native_executable(pid):
    proc_pidpath = ctypes.CDLL("/usr/lib/libproc.dylib", use_errno=True).proc_pidpath
    proc_pidpath.argtypes = [ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32]
    proc_pidpath.restype = ctypes.c_int
    value = ctypes.create_string_buffer(4096)
    require(proc_pidpath(pid, value, len(value)) > 0, "Could not observe active native executable")
    return Path(os.fsdecode(value.value))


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
    def __init__(self, helper, env, root, log, action, launch):
        self.action = action
        self.launch = launch
        self.log = log
        self.output = bytearray()
        self.confirmed = False
        self.status = None
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            try:
                os.chdir(root)
                arguments = ["/bin/bash", str(helper), "--version", TAG,
                             "--directory", str(root / "Applications"), "--terminal"]
                if not launch:
                    arguments.append("--no-launch")
                os.execve("/bin/bash", arguments, env)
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
            action = rb"(Install|Repair|Replace)"
            suffix = (rb" and open \[o\], or cancel \[c, default\]: " if self.launch else
                      rb" \(launch disabled by --no-launch\): ")
            prompt = (action + rb" \[i\], " + rb"\1" + suffix if self.launch else
                      action + rb" \[i\], or cancel \[c, default\]" + suffix)
            match = re.search(prompt, self.output)
            if match:
                require(match[1].decode("ascii") == self.action, "Unexpected installer review action")
                require(self.status is None, "Installer exited before consent")
                require(os.write(self.fd, b"o\n" if self.launch else b"i\n") == 2, "Could not submit fixture consent")
                self.confirmed = True
        return bool(part)

    def wait_for_marker(self, marker):
        while self.status is None and missing(marker):
            self.tick()
        require(self.confirmed and self.status is None, "Installer did not reach the activation barrier")
        bounded_file(marker, 1024)
        return json.loads(marker.read_bytes())

    def kill_at_barrier(self, marker, downloads, activator):
        child, parent = marker["pid"], marker["ppid"]
        self.poll()
        require(self.status is None and all(type(pid) is int and pid > 1 for pid in (child, parent))
                and len({self.pid, child, parent}) == 3
                and native_parent(child) == parent and native_parent(parent) == self.pid
                and all(os.getpgid(pid) == self.pid and os.getsid(pid) == self.pid
                        for pid in (self.pid, child, parent)),
                "The activation barrier did not belong to the owned PTY session")
        executable = native_executable(parent)
        sources = [path for path in downloads.iterdir() if DOWNLOAD.fullmatch(path.name)]
        require(len(sources) == 1 and executable == sources[0] / "extracted" / APP / ACTIVATOR
                and digest(executable) == activator, "The observed parent is not the exact packaged activator")
        os.killpg(self.pid, signal.SIGKILL)
        while self.status is None:
            self.tick()
        require(os.WIFSIGNALED(self.status) and os.WTERMSIG(self.status) == signal.SIGKILL,
                "Native wait status did not report SIGKILL")
        wait_for_group_retirement(self.pid)
        return {"pid": self.pid, "activatorPid": parent, "launchFixturePid": child,
                "processGroup": self.pid, "session": self.pid, "waitStatus": self.status,
                "activatorExecutable": activator, "terminatingSignal": int(signal.SIGKILL),
                "ownedProcessGroupRetired": True}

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
        return {"waitStatus": self.status, "processGroup": self.pid,
                "ownedProcessGroupRetired": True}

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


def lock_identity(directory):
    state = directory / STATE
    state_identity = owned_dir(state)
    status = (state / "lock").lstat()
    require(stat.S_ISREG(status.st_mode) and stat.S_IMODE(status.st_mode) == 0o600 and
            status.st_nlink == 1 and status.st_uid == os.getuid(), "Unexpected installer lock")
    return {"state": state_identity, "lock": [str(status.st_dev), str(status.st_ino)]}


def pending_transaction(directory, stage):
    state = directory / STATE
    require(STAGE.fullmatch(stage.name) and stage.parent == directory, "Unknown stage")
    require(set(directory.iterdir()) == {stage, directory / APP, state}, "Unexpected activation layout")
    require(set(state.iterdir()) == {state / "lock", state / "pending"}, "Unexpected transaction state")
    require(set(stage.iterdir()) == {stage / "extracted", stage / "signature"}, "Unexpected stage entries")
    active = snapshot(directory / APP)
    previous = snapshot(stage / "extracted" / APP)
    stage_identity = owned_dir(stage)
    extracted = owned_dir(stage / "extracted")
    record = state / "pending"
    stamp = digest(record, 1024)
    data = record.read_bytes()
    leaf = stage.name.encode("ascii") + b"\0"
    directory_identity = owned_dir(directory)
    slots = (1, *map(int, (*directory_identity, *stage_identity, *extracted,
                          *previous["identity"], *active["identity"])))
    require(len(data) == (88 + len(leaf) + 7) // 8 * 8 and struct.unpack_from("<11Q", data) == slots
            and data[88:88 + len(leaf)] == leaf and hashlib.sha256(data).hexdigest() == stamp["sha256"],
            "Activation record does not bind the observed before/after bundle identities")
    return {"stage": stage.name, "directoryIdentity": directory_identity,
            "stageIdentity": stage_identity, "extractedIdentity": extracted,
            "active": active, "inactive": previous, "pendingRecord": stamp, "lock": lock_identity(directory),
            "stockSignatureReadback": digest(stage / "signature", 65536)}, data


def git(source, *args):
    return subprocess.check_output(["/usr/bin/git", "-C", str(source), *args],
                                   timeout=10, text=True).strip()


def exercise(source, output, runner_temp, arch, report):
    release = source / "release"
    version = TAG[1:]
    commit = report["candidateCommit"]
    asset = mirror_asset_name(arch)
    helper = release / "download-run-macos.sh"
    info = release / f"macos-build-info-{arch}.json"
    archive = release / asset
    code = digest(helper, 64 * 1024)
    package = digest(archive)
    manifest_file = digest(info, 64 * 1024)
    manifest_bytes = info.read_bytes()
    require(len(manifest_bytes) == manifest_file["bytes"] and
            hashlib.sha256(manifest_bytes).hexdigest() == manifest_file["sha256"],
            "The staged build-info changed while reading it")
    manifest = json.loads(manifest_bytes)
    (output / info.name).write_bytes(manifest_bytes)
    require(code == digest(source / "public" / helper.name), "Staged helper differs from source")
    require(all(manifest.get(key) == value for key, value in {
        "platform": "darwin", "arch": arch, "version": version, "commit": commit,
        "sha256": package["sha256"], "asset": asset,
    }.items()), "Staged package manifest differs from the package or pinned source")
    for file, stamp in [(helper, code), (archive, package)]:
        checksum = file.with_suffix(file.suffix + ".sha256")
        bounded_file(checksum, 4096)
        require(checksum.read_bytes() == f'{stamp["sha256"]}  {file.name}\n'.encode("ascii"),
                "Staged checksum disagrees")
    report["package"] = {archive.name: package, info.name: manifest_file, helper.name: code,
                         "nativeBash": digest(Path("/bin/bash"))}
    with tempfile.TemporaryDirectory(prefix="hub-mac-hard-interruption.", dir=runner_temp) as fixture:
        root = Path(fixture)
        home, directory = root / "home", root / "Applications"
        mirror, cut = root / "mirror", root / "cut"
        for folder in (home, directory, mirror, cut):
            folder.mkdir(mode=0o700)
        for shim in (mirror, cut):
            install_shim(shim, "curl")
        install_shim(cut, "open")
        fixture_release = {"tag_name": TAG, "target_commitish": commit, "draft": False}
        write_json(root / "release-fixture.json", fixture_release)
        report["offlineReleaseMetadataFixture"] = fixture_release

        def installer(name, action, shims, launch=False):
            temp = root / (name + "-downloads")
            temp.mkdir(mode=0o700)
            env = {"PATH": f"{shims}:{OS_PATH}", "HOME": str(home), "TMPDIR": str(temp),
                   "HUB_CRASH_ROOT": str(root), "HUB_CRASH_RELEASE": str(release),
                   "HUB_CRASH_ARCH": arch, "TERM": "dumb"}
            return Installer(helper, env, root, output / (name + ".pty.log"), action, launch)

        canary = home / "installer-data-canary"
        canary.write_bytes(b"isolated installer recovery fixture\n")
        data_stamp = digest(canary)
        report["phase"] = "baseline-install"
        with installer("baseline", "Install", mirror) as child:
            report["baselineExit"] = child.wait_for_install()
        target = directory / APP
        state = directory / STATE
        before = snapshot(target)
        stable_lock = lock_identity(directory)
        require(before["files"]["appAsar"]["sha256"] == manifest["asarSHA256"] and
                before["files"]["mainExecutable"]["sha256"] ==
                manifest["payloadIdentity"]["executableSHA256"] and
                set(directory.iterdir()) == {target, state} and set(state.iterdir()) == {state / "lock"},
                "The baseline is not the exact staged app with a closed transaction")
        report["originalActive"] = before
        report["profileBefore"] = data_stamp
        report["phase"] = "repair-activation-barrier"
        with installer("repair", "Repair", cut, launch=True) as child:
            marker = child.wait_for_marker(root / "activation-ready.json")
            require(type(marker["stage"]) is str and STAGE.fullmatch(marker["stage"]),
                    "Unexpected stage identity in activation barrier")
            stage = directory / marker["stage"]
            paused, pending_bytes = pending_transaction(directory, stage)
            require(paused["inactive"] == before and paused["active"]["files"] == before["files"] and
                    paused["active"]["identity"] != before["identity"] and paused["lock"] == stable_lock,
                    "The real atomic Repair state was not observed")
            (output / "pending-native-record.bin").write_bytes(pending_bytes)
            report["beforeSignal"] = paused
            report["phase"] = "macos-sigkill"
            report["signal"] = child.kill_at_barrier(marker, root / "repair-downloads",
                                                      before["files"]["nativeActivator"])
        report["phase"] = "post-sigkill-filesystem"
        report["afterSignal"], after_bytes = pending_transaction(directory, stage)
        require(report["afterSignal"] == paused and after_bytes == pending_bytes,
                "The observed native transaction changed after SIGKILL")
        report["phase"] = "fresh-helper-repair"
        with installer("restart", "Repair", mirror) as child:
            exit_observation = child.wait_for_install()
            require(b"Recovered an interrupted installation stage." in child.output,
                    "A fresh native activation did not report recovery")
        installed = snapshot(target)
        require(installed["files"] == before["files"] and installed["identity"] != paused["active"]["identity"]
                and missing(stage) and set(directory.iterdir()) == {target, state}
                and set(state.iterdir()) == {state / "lock"} and lock_identity(directory) == stable_lock
                and digest(canary) == data_stamp, "Repair did not finish with clean state and intact data")
        report["restart"] = {"reviewAction": "Repair", "newActive": installed, "lock": stable_lock,
                             "termination": exit_observation,
                             "interruptedStageRetired": True, "profileFixture": digest(canary)}
        require(digest(helper) == code and digest(archive) == package and digest(info) == manifest_file,
                "The tested installer inputs changed")


def main():
    os.umask(0o077)
    require(sys.platform == "darwin" and os.getuid() != 0 and
            os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted" and
            os.environ.get("GITHUB_ACTIONS") == "true" and
            os.environ.get("GITHUB_REPOSITORY") == REPOSITORY and
            os.environ.get("GITHUB_EVENT_NAME") in ("push", "workflow_dispatch"),
            "Expected a trusted hosted native workflow")
    runner_temp = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    owned_dir(runner_temp)
    source = Path(os.environ["GITHUB_WORKSPACE"]).resolve(strict=True)
    owned_dir(source)
    commit = git(source, "rev-parse", "HEAD")
    tree = git(source, "rev-parse", "HEAD^{tree}")
    require(Path.cwd() == source and commit == os.environ["GITHUB_SHA"] and
            all(re.fullmatch(r"[0-9a-f]{40}", value) for value in (commit, tree)) and
            git(source, "status", "--porcelain", "--untracked-files=no") == "",
            "Candidate source or tracked bytes differ")
    require(json.loads((source / "package.json").read_bytes())["version"] == TAG[1:],
            "This interrupted Repair fixture requires v0.6.0")
    run, attempt = os.environ["GITHUB_RUN_ID"], os.environ["GITHUB_RUN_ATTEMPT"]
    require(all(re.fullmatch(r"[1-9][0-9]{0,31}", value) for value in (run, attempt)),
            "Unexpected Actions context")
    arch = os.environ["HUB_MAC_ARCH"]
    require({"arm64": "arm64", "x64": "x86_64"}.get(arch) == platform.machine(),
            "Native lane architecture differs")
    output = source / "validation/macos-installer/interrupted-recovery/native-activation"
    output.mkdir(mode=0o700, parents=True)
    owned_dir(output)
    report = {"schemaVersion": 2, "kind": "macos-stock-native-sigkill-repair-recovery",
              "releaseAcceptance": False, "candidateCommit": commit, "candidateTree": tree,
              "runId": run, "runAttempt": attempt, "architecture": arch, "macOS": platform.mac_ver()[0],
              "phase": "package-binding", "status": "refused"}
    try:
        exercise(source, output, runner_temp, arch, report)
        report["phase"] = "completed"
        report["status"] = "recovered"
    finally:
        write_json(output / "result.json", report)


if __name__ == "__main__":
    if len(sys.argv) > 1:
        name = sys.argv[1]
        root = Path(os.environ["HUB_CRASH_ROOT"])
        require(name in ("curl", "open") and sys.platform == "darwin", "Unknown fixture shim")
        {"curl": curl_shim, "open": open_shim}[name](root, sys.argv[2:])
    else:
        main()
