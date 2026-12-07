"""Admission and custody around one ordinary Finder move, on hosted CI only."""
import os, stat, subprocess
from pathlib import Path
from archive_expansion import APP, QUARANTINE, ZIP
from collect_venue import guard
from first_open import check_session
from same_job_delivery import PinnedZip

BRANCH = "refs/heads/ci/v060-macos27-finder-placement-20261207"
PAYLOAD = "515cfd08b3e12b115d37217808028217a32a517cac3307e6f0f3cb7faae6b0f5"
ORIGIN = "com.apple.metadata:kMDItemWhereFroms"

def admission(env):
    want = dict(GITHUB_ACTIONS="true", GITHUB_REPOSITORY="brucerry/embedded-linux-diagnostic-hub",
                GITHUB_REF=BRANCH, GITHUB_RUN_ATTEMPT="1", GITHUB_EVENT_NAME="push",
                RUNNER_ENVIRONMENT="github-hosted", RUNNER_OS="macOS", RUNNER_ARCH="ARM64")
    guard(all(env.get(k) == v for k, v in want.items()) and
          env.get("HUB_FINDER_ARM") in ("downloads", "finder"), "finder-comparison-venue")
    guard(not any(env.get(k) for k in ("HUB_MAC_STARTUP_DIAGNOSTIC_ROOT", "HUB_MAC_LAUNCH_REQUESTER",
          "HUB_COMPARE_UNTOUCHED", "HUB_CAPTURE_BOUND_POLICY", "HUB_CAPTURE_OWNED_MAIN_SAMPLE",
          "HUB_CAPTURE_PROMPT_METADATA", "HUB_CAPTURE_PROMPT_AX_BODY")), "finder-mixed-modes")
    return env["HUB_FINDER_ARM"]

def anchor(path, private=False):
    s = path.lstat()
    guard(path.is_absolute() and path.resolve(strict=True) == path and stat.S_ISDIR(s.st_mode) and
          s.st_uid == os.getuid() and (not private or stat.S_IMODE(s.st_mode) == 0o700), "finder-custody-path")
    return s.st_dev, s.st_ino

def move_owned_app(sender, downloads, target, selection, result, read_attr, gate, inventory,
                   session, *, run=subprocess.run):
    check_session(selection, result, gate)
    anchor(target, True)
    guard(not list(target.iterdir()), "finder-destination-not-empty")
    guard(sender.is_absolute() and sender.resolve(strict=True) == sender and
          os.access(sender, os.X_OK), "finder-sender-unverified")
    source, archive, moved = downloads / APP, downloads / ZIP, target / APP
    def attrs(path):
        return tuple(read_attr(path, k) for k in (QUARANTINE, ORIGIN))
    archive_before, source_before = attrs(archive), attrs(source)
    guard(bool(archive_before[0] and archive_before[1] and source_before[0]), "finder-custody-marker-missing")
    source_anchor, target_anchor, gui = anchor(source), anchor(target, True), session()
    guard(source_anchor[0] == target_anchor[0], "finder-cross-device-move")
    identity = selection["payloadIdentity"]
    expected = identity["inventorySHA256"]
    with PinnedZip(downloads, archive, "arm64", selection["sha256"], selection["size"]) as pin:
        guard(inventory(source, identity) == expected, "finder-custody-before")
        out = run((str(sender), str(source), str(target)), capture_output=True, timeout=12)
        if out.returncode != 0 and out.stdout == b"finder-move-not-preauthorized\n" and not out.stderr:
            raise ValueError("finder-move-not-preauthorized")
        guard(out.returncode == 0 and out.stdout == b"finder-move-returned\n" and not out.stderr,
              "finder-move-unverified")
        pin.require_unchanged()
        guard(attrs(archive) == archive_before and not os.path.lexists(source) and
              list(target.iterdir()) == [moved] and anchor(target, True) == target_anchor and
              anchor(moved) == source_anchor and attrs(moved) == source_before and
              inventory(moved, identity) == expected and session() == gui and gate() == "assessments enabled",
              "finder-custody-after")
    return moved
