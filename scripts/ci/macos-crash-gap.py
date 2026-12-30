"""Observe native atomic Repair recovery with a cut at the stock launch seam."""

import errno
import fcntl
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
import zipfile
from pathlib import Path

REPOSITORY = "brucerry/embedded-linux-diagnostic-hub"
REF = "refs/heads/ci/v060-macos-atomic-repair-format-retest"
DIAGNOSTIC_PARENT = "c8537b45c6488008a0853be937720e663b181d4d"
FROZEN_BASE = "f33f464ee337ca154630480a07977384198769ce"
TAG = "v0.6.0"
APP = "Diagnostic Hub.app"
STATE = ".DiagnosticHub-activation-v1"
STAGE = re.compile(r"\.DiagnosticHub-stage\.[A-Za-z0-9]{8}")
DOWNLOAD = re.compile(r"DiagnosticHub-download\.[A-Za-z0-9]{8}")
OS_PATH = "/usr/bin:/bin:/usr/sbin:/sbin"
FILES = {
    "infoPlist": "Contents/Info.plist",
    "mainExecutable": "Contents/MacOS/Diagnostic Hub",
    "activationExecutable": "Contents/MacOS/diagnostic-hub-macos-activate",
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


def archived_activation(archive):
    member = APP + "/" + FILES["activationExecutable"]
    with zipfile.ZipFile(archive) as package:
        entries = [info for info in package.infolist() if info.filename == member]
        require(len(entries) == 1, "Shipping archive is missing its exact activation executable")
        entry = entries[0]
        require(not entry.is_dir() and 0 < entry.file_size <= 2 * 1024**2 and
                stat.S_ISREG(entry.external_attr >> 16),
                "Archived activation executable is not a bounded regular file")
        with package.open(entry) as source:
            raw = source.read(2 * 1024**2 + 1)
            require(len(raw) == entry.file_size and not source.read(1),
                    "Archived activation executable differs from its declared length")
    return {"bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}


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
    target = directory / APP
    require(argv == ["-n", "-a", str(target)], "Unexpected normal launch request")
    mode = os.environ["HUB_CRASH_MODE"]
    require(mode in ("cut", "refuse"), "Unknown launch fixture mode")
    owned_dir(directory)
    identity = owned_dir(target)
    marker = root / ("open-" + mode + "-entered.json")
    pending = marker.with_suffix(".pending")
    require(missing(marker), "Duplicate launch barrier")
    write_json(pending, {"pid": os.getpid(), "ppid": os.getppid(), "activeIdentity": identity})
    os.rename(pending, marker)
    signal.alarm(90)
    if mode == "cut":
        while True:
            signal.pause()
    release = root / "open-refuse-return"
    while missing(release):
        time.sleep(0.025)
    bounded_file(release, 32)
    require(release.read_bytes() == b"observed launch\n", "Unexpected control release")
    sys.exit(17)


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


def bound_processes():
    listing = subprocess.check_output(["/bin/ps", "-ax", "-o", "pid=", "-o", "ppid=", "-o", "pgid="], timeout=3)
    require(0 < len(listing) <= 1024 * 1024, "Native process census exceeded its bound")
    rows = {}
    for line in listing.splitlines():
        cols = line.split()
        if not cols:
            continue
        require(len(cols) == 3 and all(value.isdigit() for value in cols),
                "Could not read a native process-group census")
        pid, ppid, group = map(int, cols)
        require(pid not in rows, "Duplicate process in native census")
        rows[pid] = (ppid, group)
    require(0 < len(rows) <= 32768, "Native process census exceeded its row bound")
    return rows


class Installer:
    def __init__(self, helper, env, root, log, action, launch_review=False):
        self.action = action
        self.launch_review = launch_review
        self.log = log
        self.output = bytearray()
        self.response = None
        self.review_seen = False
        self.status = None
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            try:
                os.chdir(root)
                options = [] if launch_review else ["--no-launch"]
                os.execve("/bin/bash", ["/bin/bash", str(helper), "--version", TAG,
                                       "--directory", str(root / "Applications"),
                                       "--terminal", *options], env)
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
        return bool(part)

    def await_review(self):
        action = rb"(Install|Repair|Replace)"
        if self.launch_review:
            prompt = action + rb" \[i\], \1 and open \[o\], or cancel \[c, default\]: "
        else:
            prompt = action + rb" \[i\], or cancel \[c, default\] \(launch disabled by --no-launch\): "
        while self.status is None:
            match = re.search(prompt, self.output)
            if match:
                require(match[1].decode("ascii") == self.action, "Unexpected installer review action")
                self.review_seen = True
                return
            self.tick()
        raise RuntimeError("Installer exited before stock review")

    def respond(self, response):
        require(self.review_seen and self.response is None, "Review is not available")
        require(response in ("i", "c") or (response == "o" and self.launch_review),
                "Unexpected fixture consent")
        self.poll()
        require(self.status is None, "Installer exited before fixture consent")
        require(os.write(self.fd, (response + "\n").encode("ascii")) == 2,
                "Could not submit fixture consent")
        self.response = response

    def wait_for_marker(self, marker):
        while self.status is None and missing(marker):
            self.tick()
        self.poll()
        require(self.response == "o" and self.status is None, "Installer did not reach the launch seam")
        bounded_file(marker, 1024)
        return json.loads(marker.read_bytes())

    def verified_group_members(self):
        self.poll()
        require(self.status is None and self.pid > 1 and os.getpgid(self.pid) == self.pid and
                os.getsid(self.pid) == self.pid and self.pid != os.getpgrp(),
                "PTY child does not own its process group and session")
        rows = bound_processes()
        group = {pid: ppid for pid, (ppid, pgid) in rows.items() if pgid == self.pid}
        require(1 <= len(group) <= 32 and group.get(self.pid) == os.getpid(),
                "Unconfirmed process group ownership")
        for pid in group:
            current = pid
            visited = set()
            while current != self.pid:
                require(current not in visited and current in group,
                        "Owned process group contains a foreign ancestry")
                visited.add(current)
                current = group[current]
        return group

    def verify_launch_custody(self, marker):
        require(type(marker) is dict and set(marker) == {"pid", "ppid", "activeIdentity"},
                "Unexpected launch marker schema")
        child = marker["pid"]
        require(type(child) is int and child > 1 and child != self.pid,
                "Unexpected launch child identity")
        group = self.verified_group_members()
        require(child in group and group[child] == marker["ppid"] and
                os.getpgid(child) == self.pid and os.getsid(child) == self.pid,
                "Launch child escaped the owned PTY session")
        return {"pid": self.pid, "shimPid": child, "shimParent": group[child],
                "processGroup": self.pid, "session": self.pid, "ownedGroupSize": len(group)}

    def kill_at_barrier(self, marker):
        custody = self.verify_launch_custody(marker)
        os.killpg(self.pid, signal.SIGKILL)
        while self.status is None:
            self.tick()
        require(os.WIFSIGNALED(self.status) and os.WTERMSIG(self.status) == signal.SIGKILL,
                "Native wait status did not report SIGKILL")
        wait_for_group_retirement(self.pid)
        return {**custody, "waitStatus": self.status, "terminatingSignal": int(signal.SIGKILL),
                "ownedProcessGroupRetired": True}

    def wait_for_exit(self):
        while self.status is None:
            self.tick()
        # After waitpid there may still be bounded terminal output to read.
        while self.tick():
            pass
        wait_for_group_retirement(self.pid)
        require(os.WIFEXITED(self.status), "Installer did not exit normally")
        return os.WEXITSTATUS(self.status)

    def wait_for_install(self):
        require(self.response == "i" and self.wait_for_exit() == 0 and
                b"No launch requested." in self.output and b"Installed Diagnostic Hub 0.6.0" in self.output,
                "Installer did not finish the agreed, launch-disabled operation")

    def __exit__(self, _kind, _error, _trace):
        try:
            self.poll()
            if self.status is None:
                try:
                    self.verified_group_members()
                except (RuntimeError, OSError, subprocess.SubprocessError):
                    # On diagnostic refusal, target only the live, unreaped direct PTY child
                    # when the rest of its group no longer has confirmed ancestry.
                    self.poll()
                    if self.status is None:
                        os.kill(self.pid, signal.SIGKILL)
                else:
                    os.killpg(self.pid, signal.SIGKILL)
                if self.status is None:
                    _, self.status = os.waitpid(self.pid, 0)
                wait_for_group_retirement(self.pid)
        finally:
            os.close(self.fd)
            self.log.write_bytes(self.output)


def lock_identity(state):
    lock = state / "lock"
    st = lock.lstat()
    require(stat.S_ISREG(st.st_mode) and stat.S_IMODE(st.st_mode) == 0o600 and
            st.st_uid == os.getuid() and st.st_nlink == 1 and st.st_size == 0
            and lock.resolve(strict=True) == lock and stat.S_IMODE(state.lstat().st_mode) == 0o700,
            "Unexpected native activation lock")
    return {"state": owned_dir(state), "lock": [st.st_dev, st.st_ino]}


def lock_held(state, identity):
    descriptor = os.open(state / "lock", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        st = os.fstat(descriptor)
        require([st.st_dev, st.st_ino] == identity["lock"], "Opened the wrong activation lock")
        try:
            fcntl.flock(descriptor, fcntl.LOCK_SH | fcntl.LOCK_NB)
        except OSError as error:
            require(error.errno in (errno.EAGAIN, errno.EWOULDBLOCK), "Activation lock sample failed")
            return True
        fcntl.flock(descriptor, fcntl.LOCK_UN)
        return False
    finally:
        os.close(descriptor)


def clean_activation(directory, lock=None):
    target, state = directory / APP, directory / STATE
    require(set(directory.iterdir()) == {target, state} and set(state.iterdir()) == {state / "lock"},
            "Active bundle, recovery stage or activation state differs")
    result = lock_identity(state)
    require(lock is None or lock == result, "Native activation lock identity changed")
    require(not lock_held(state, result), "Activation lock was not released")
    return result


def swapped(directory, lock):
    target, state = directory / APP, directory / STATE
    pending = state / "pending"
    require(set(state.iterdir()) == {state / "lock", pending} and lock_identity(state) == lock,
            "Activation state does not retain a pending record")
    stamp = bounded_file(pending, 4096)
    require(stamp.st_uid == os.getuid() and stat.S_IMODE(stamp.st_mode) == 0o600,
            "Pending recovery record is not private")
    stages = set(directory.iterdir()) - {target, state}
    require(len(stages) == 1, "Unexpected number of pending activation stages")
    stage = stages.pop()
    require(STAGE.fullmatch(stage.name) and set(stage.iterdir()) ==
            {stage / "extracted", stage / "signature"}, "Unexpected activation stage")
    owned_dir(stage / "extracted")
    require(list((stage / "extracted").iterdir()) == [stage / "extracted" / APP],
            "Unexpected retained bundle namespace")
    return {"active": snapshot(target), "stage": stage.name, "stageIdentity": owned_dir(stage),
            "retainedPredecessor": snapshot(stage / "extracted" / APP),
            "pendingRecord": digest(state / "pending", 4096),
            "stageSignature": digest(stage / "signature", 65536), "lock": lock}


def verify_swap(observation, marker, prior):
    active = observation["active"]
    require(active["identity"] == marker["activeIdentity"]
            and active["identity"] != prior["identity"]
            and active["identity"][0] == prior["identity"][0]
            and active["files"] == prior["files"]
            and observation["retainedPredecessor"] == prior,
            "The observed native launch boundary did not retain two exact same-volume bundles")


def profile_sample(profile):
    files = ("Preferences", "reports/manual-report.json")
    require(set(profile.iterdir()) == {profile / "Preferences", profile / "reports"}
            and list((profile / "reports").iterdir()) == [profile / files[1]],
            "Unexpected profile or report contents")
    return {"directory": owned_dir(profile), "reportsDirectory": owned_dir(profile / "reports"),
            "files": {name: digest(profile / name, 4096) for name in files}}


def git(source, *args):
    return subprocess.check_output(["/usr/bin/git", "-C", str(source), *args],
                                   timeout=10, text=True).strip()


def exercise(source, output, arch, candidate, helper_sha, report):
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
    require(code["sha256"] == helper_sha and code == digest(source / "public" / helper.name),
            "Staged helper differs from the frozen source")
    require(all(manifest.get(key) == value for key, value in {
        "platform": "darwin", "arch": arch, "version": version, "commit": candidate,
        "sha256": package["sha256"], "asset": asset,
    }.items()), "Staged package manifest differs from the package or pinned source")
    for file, stamp in [(helper, code), (archive, package)]:
        checksum = file.with_suffix(file.suffix + ".sha256")
        bounded_file(checksum, 4096)
        require(checksum.read_bytes() == f'{stamp["sha256"]}  {file.name}\n'.encode("ascii"),
                "Staged checksum disagrees")
    activation = archived_activation(archive)
    report["package"] = {archive.name: package, info.name: manifest_file, helper.name: code,
                         "nativeBash": digest(Path("/bin/bash")), "archivedActivation": activation}
    runner_temp = output.parent
    with tempfile.TemporaryDirectory(prefix="hub-mac-atomic-repair.", dir=runner_temp) as fixture:
        root = Path(fixture)
        home, directory = root / "home", root / "Applications"
        mirror = root / "mirror"
        launch = root / "launch"
        for folder in (home, directory, mirror, launch):
            folder.mkdir(mode=0o700)
        install_shim(mirror, "curl")
        install_shim(launch, "open")
        fixture_release = {"tag_name": TAG, "target_commitish": candidate, "draft": False}
        write_json(root / "release-fixture.json", fixture_release)
        report["localReleaseMetadataFixture"] = fixture_release

        def installer(name, action, mode=None):
            temp = root / (name + "-downloads")
            temp.mkdir(mode=0o700)
            shims = f"{launch}:{mirror}" if mode else str(mirror)
            env = {"PATH": f"{shims}:{OS_PATH}", "HOME": str(home), "TMPDIR": str(temp),
                   "HUB_CRASH_ROOT": str(root), "HUB_CRASH_RELEASE": str(release),
                   "HUB_CRASH_ARCH": arch, "HUB_CRASH_MODE": mode or "disabled", "TERM": "dumb"}
            return Installer(helper, env, root, output / (name + ".pty.log"), action,
                             launch_review=mode is not None)

        report["phase"] = "baseline-install"
        with installer("baseline", "Install") as child:
            child.await_review()
            child.respond("i")
            child.wait_for_install()
        target = directory / APP
        before = snapshot(target)
        require(before["files"]["appAsar"]["sha256"] == manifest["asarSHA256"] and
                before["files"]["activationExecutable"] == activation,
                "The baseline is not the exact staged app")
        lock = clean_activation(directory)
        report["originalActive"] = before
        report["stableActivationState"] = lock
        profile = home / "Library" / "Application Support" / "Diagnostic Hub"
        (profile / "reports").mkdir(parents=True, mode=0o700)
        write_json(profile / "Preferences", {"fixture": "diagnostic profile"})
        write_json(profile / "reports" / "manual-report.json", {"fixture": "diagnostic report"})
        user_data = profile_sample(profile)
        report["fixtureUserData"] = user_data

        report["phase"] = "repair-park-after-swap"
        with installer("repair", "Repair", "cut") as child:
            child.await_review()
            child.respond("o")
            marker = child.wait_for_marker(root / "open-cut-entered.json")
            custody = child.verify_launch_custody(marker)
            paused = swapped(directory, lock)
            verify_swap(paused, marker, before)
            require(profile_sample(profile) == user_data, "Fixture profile changed during native Repair")
            require(lock_held(directory / STATE, lock), "Native activation lock is not held at launch")
            report["beforeSignal"] = paused
            report["launchCustody"] = {**custody, "exclusiveActivationLockObserved": True}
            report["phase"] = "macos-sigkill"
            report["signal"] = child.kill_at_barrier(marker)

        report["phase"] = "post-sigkill-filesystem"
        report["afterSignal"] = swapped(directory, lock)
        require(report["afterSignal"] == paused and profile_sample(profile) == user_data and
                not lock_held(directory / STATE, lock),
                "The post-swap app, retained predecessor, journal or lock differs after SIGKILL")

        report["phase"] = "fresh-repair-review"
        with installer("restart", "Repair") as child:
            child.await_review()
            require(swapped(directory, lock) == paused and profile_sample(profile) == user_data,
                    "Interruption artifacts changed before fresh Repair consent")
            require(b"Recovered an interrupted installation stage." not in child.output,
                    "Recovery ran before fresh Repair consent")
            child.respond("i")
            report["phase"] = "approved-interrupted-recovery"
            child.wait_for_install()
            require(child.output.count(b"Recovered an interrupted installation stage.") == 1,
                    "Fresh helper did not report exactly one interrupted stage recovery")
        recovered = snapshot(target)
        require(recovered["files"] == before["files"] and
                recovered["identity"] not in (before["identity"], paused["active"]["identity"])
                and missing(directory / paused["stage"]) and profile_sample(profile) == user_data,
                "Restart did not complete Repair and reconcile the exact interrupted stage")
        clean_activation(directory, lock)
        report["restart"] = {"reviewAction": "Repair", "consentObserved": True,
                             "newActive": recovered, "interruptedStageRemoved": True,
                             "pendingRecordRemoved": True, "profileAndReportPreserved": True}

        report["phase"] = "controlled-launch-refusal"
        with installer("refuse", "Repair", "refuse") as child:
            child.await_review()
            child.respond("o")
            marker = child.wait_for_marker(root / "open-refuse-entered.json")
            custody = child.verify_launch_custody(marker)
            refusal = swapped(directory, lock)
            verify_swap(refusal, marker, recovered)
            require(profile_sample(profile) == user_data, "Fixture profile changed before launch refusal")
            require(lock_held(directory / STATE, lock), "Native activation lock is not held at launch refusal")
            report["beforeLaunchRefusal"] = refusal
            report["refusalLaunchCustody"] = {**custody, "exclusiveActivationLockObserved": True}
            with (root / "open-refuse-return").open("xb") as consent:
                consent.write(b"observed launch\n")
            status = child.wait_for_exit()
            require(status != 0 and
                    b"launch refused and the prior application state was restored" in child.output and
                    b"Installed Diagnostic Hub" not in child.output,
                    "The native launch refusal was not honestly reported")
        restored = snapshot(target)
        require(restored == recovered and missing(directory / refusal["stage"]) and
                profile_sample(profile) == user_data, "Launch refusal did not restore the exact previous state")
        clean_activation(directory, lock)
        report["launchRefusal"] = {"exitCode": status, "shimExitCode": 17, "restoredActive": restored,
                                   "failedStageRemoved": True, "pendingRecordRemoved": True,
                                   "profileAndReportPreserved": True}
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
    candidate, tree, helper_sha = (os.environ[key] for key in
        ("HUB_MAC_SOURCE", "HUB_MAC_TREE", "HUB_MAC_HELPER_SHA256"))
    require(re.fullmatch(r"[0-9a-f]{40}", candidate) and candidate != FROZEN_BASE
            and re.fullmatch(r"[0-9a-f]{40}", tree) and re.fullmatch(r"[0-9a-f]{64}", helper_sha)
            and git(source, "rev-parse", "HEAD") == candidate and
            git(source, "rev-parse", "HEAD^{tree}") == tree and
            git(source, "status", "--porcelain", "--untracked-files=no") == "",
            "Candidate source or tracked bytes differ")
    diagnostic_sha, run = os.environ["GITHUB_SHA"], os.environ["GITHUB_RUN_ID"]
    require(re.fullmatch(r"[0-9a-f]{40}", diagnostic_sha) and re.fullmatch(r"[1-9][0-9]{0,31}", run)
            and git(workspace, "rev-parse", "HEAD") == diagnostic_sha
            and git(workspace, "rev-parse", "HEAD^") == DIAGNOSTIC_PARENT
            and git(workspace, "rev-parse", "HEAD~4") == FROZEN_BASE, "Unexpected Actions context")
    arch = os.environ["HUB_MAC_ARCH"]
    require({"arm64": "arm64", "x64": "x86_64"}.get(arch) == platform.machine(),
            "Native lane architecture differs")
    output = runner_temp / "hub-macos-atomic-repair-evidence"
    output.mkdir(mode=0o700)
    report = {"kind": "macos-native-atomic-repair-recovery-observation", "releaseAcceptance": False,
              "actualAppLaunchObserved": False, "transportReplacedWithLocalFixture": True,
              "candidateCommit": candidate, "candidateTree": tree, "diagnosticCommit": diagnostic_sha,
              "runId": run, "runAttempt": "1", "architecture": arch, "macOS": platform.mac_ver()[0],
              "phase": "package-binding", "status": "refused"}
    try:
        exercise(source, output, arch, candidate, helper_sha, report)
        report["phase"] = "completed"
        report["status"] = "recovery-and-launch-refusal-observed"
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
