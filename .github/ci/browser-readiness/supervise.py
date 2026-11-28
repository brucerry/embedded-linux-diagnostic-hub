"""Bounded independent Ubuntu hosted browser containment observation."""
import json
import os
import re
import secrets
import select
import subprocess
import sys
import time
from pathlib import Path

BROWSER_HASH = "ded93a9c9a53a1ae040f08124badcca95c938e9d5015ff340c3b5538c41bf39e"


def need(ok, error):
    if not ok:
        raise ValueError(error)


def state(fd):
    os.lseek(fd, 0, os.SEEK_SET)
    data = os.read(fd, 1025).decode("ascii")
    need(0 < len(data) <= 1024, "invalid cgroup state")
    rows = [v for v in data.splitlines() if re.fullmatch(r"populated [01]", v)]
    need(len(rows) == 1, "no populated state")
    return rows[0].endswith("1")


def detect_group(text, unit):
    match = re.fullmatch(r"0::(/[A-Za-z0-9_./@-]+)\n?", text)
    need(match and match[1].split("/")[-1] == unit, "scope does not belong to unique child unit")
    group = match[1]
    need(all(p not in ("", ".", "..") for p in group[1:].split("/")), "unexpected scope path")
    return group


def valid_exit(data, pid, group):
    need(data["scope"] == group and data["browserSHA256"] == BROWSER_HASH
         and data["sandboxRequested"] is True and data["componentOnly"] is True,
         "scope or pinned browser identity disagrees")
    detail = data["observed"]
    need(type(detail["pid"]) is int and detail["pid"] == pid and detail["witnessed"] is True
         and type(detail["code"]) is int and detail["code"] == 0 and detail["signal"] is None,
         "no witnessed clean direct exit")
    for value in (data["requestNS"], detail["ns"]):
        need(type(value) is str and re.fullmatch(r"[1-9][0-9]{0,23}", value),
             "invalid close timestamp")
    need(int(data["requestNS"]) < int(detail["ns"]), "direct exit did not follow close request")


def read_small(path):
    with path.open("rb") as stream:
        raw = stream.read(8193)
    need(0 < len(raw) <= 8192, "observation size exceeded")
    return json.loads(raw)


ALLOWED_STAGES = (
    "driver-entered", "scope-verified", "input-pins-verified", "launch-requested",
    "launch-returned", "browser-identity-verified", "connected-version-verified",
    "page-observed", "sandbox-startup-refused", "browser-library-unavailable",
    "browser-launch-rejected",
)
def report_startup_failure(root, code, cause):
    seen = []
    for stage in ALLOWED_STAGES:
        path = root / ("stage-" + stage + ".json")
        try:
            if read_small(path) == {"name": stage}:
                seen.append(stage)
        except (OSError, ValueError):
            continue
    print(json.dumps({"kind":"bounded-browser-start-diagnostic", "cause":cause,
                      "service_returncode":code, "last_fixed_stage":seen[-1] if seen else None},
                     sort_keys=True), flush=True)

def run(root, node, driver):
    need(os.getuid() > 0 and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted",
         "requires non-root GitHub-hosted execution")
    unit = "hub-browser-retirement-" + secrets.token_hex(8) + ".service"
    log = (root / "driver.log").open("xb")
    command = ["/usr/bin/systemd-run", "--user", "--quiet", "--wait", "--pipe",
               "--unit", unit, "--property", "ExitType=cgroup",
               "--property", "RuntimeMaxSec=30s", "--property", "TimeoutStopSec=2s",
               str(node), str(driver), str(root)]
    with log:
        proc = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=log, stderr=log)
        deadline = time.monotonic() + 18
        while not (root / "browser-ready.json").is_file():
            result = proc.poll()
            if result is not None:
                report_startup_failure(root, result, "service-exited-before-ready")
                raise ValueError("browser service exited before readiness")
            if time.monotonic() >= deadline:
                report_startup_failure(root, None, "readiness-deadline")
                raise ValueError("browser readiness deadline exceeded")
            time.sleep(.03)
        data = read_small(root / "browser-ready.json")
        pid = data["browserPID"]
        need(type(pid) is int and pid > 1 and data["browserSHA256"] == BROWSER_HASH
             and data["sandboxRequested"] is True and data["noSandboxDisableFlags"] is True
             and data["inertPageObserved"] is True, "invalid ready evidence")
        raw_group = (Path("/proc") / str(pid) / "cgroup").read_text(encoding="ascii")
        group = detect_group(raw_group, unit)
        need(data["scope"] == group, "browser's live cgroup disagrees")
        meta = subprocess.check_output(["/usr/bin/systemctl", "--user", "show", unit,
                                       "--property=ControlGroup", "--value"], text=True, timeout=3)
        need(meta.strip() == group, "systemd cgroup ownership disagrees")
        events = Path("/sys/fs/cgroup" + group) / "cgroup.events"
        need(events.resolve(strict=True) == events, "aliased cgroup path")
        st = events.stat()
        fd = os.open(events, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
        try:
            seen = os.fstat(fd)
            need((seen.st_dev, seen.st_ino) == (st.st_dev, st.st_ino) and state(fd),
                 "same owned cgroup was not populated")
            waiter = select.poll()
            waiter.register(fd, select.POLLPRI | select.POLLERR)
            pending = root / "normal-close-request.complete"
            with pending.open("x", encoding="ascii") as request:
                request.write("close\n")
            os.link(pending, root / "normal-close-request")
            end, empty = time.monotonic() + 10, False
            while time.monotonic() < end and not empty:
                if waiter.poll(60):
                    # Disappearance/read failure is not evidence of empty.
                    empty = not state(fd)
            need(empty, "natural empty transition not observed before cleanup")
        finally:
            os.close(fd)
        need(proc.wait(timeout=3) == 0, "driver service did not finish normally")
        valid_exit(read_small(root / "browser-exit.json"), pid, group)
    return {"kind": "browser-component-retirement", "normal_exit_zero": True,
            "whole_scope_empty_observed": True, "browser_sha256": BROWSER_HASH,
            "inert_page_only": True, "product_artifact_exercised": False, "release_qualified": False}


if __name__ == "__main__":
    need(len(sys.argv) == 4, "expected owned work root, Node and driver")
    root, node, driver = (Path(arg).resolve(strict=True) for arg in sys.argv[1:])
    print(json.dumps(run(root, node, driver), sort_keys=True))
