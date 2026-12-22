#!/usr/bin/env python3
"""Independent bare PID1 custodian for the one-cycle stock AppImage diagnostic."""
from __future__ import annotations

import errno
import hashlib
import json
import os
import re
import stat
from pathlib import Path
import select
import subprocess
import sys
import time

CYCLE = ("ready", "capture-joined", "cancel-joined", "save-joined", "retired")
REQUESTS = ("startup",) + CYCLE * 101
MAX_RAW = 32 * 1024 ** 2
BRANCH = "refs/heads/ci/v060-appimage-stock-pid1-forced-20261222"
DRIVER = "tests/native-appimage-stock-measured.diagnostic.mts"
LEAF = "native-stock-census-pid1.json"


def identity() -> tuple[int, int]:
    value = os.stat("/proc/self/ns/pid")
    return value.st_dev, value.st_ino


def snapshot(maximum: int = 96, strict: bool = True) -> list[dict]:
    values = []
    names = sorted((int(p) for p in os.listdir("/proc") if p.isascii() and p.isdecimal()))
    assert 1 <= len(names) <= maximum
    for pid in names:
        try:
            with Path(f"/proc/{pid}/stat").open("rb") as handle:
                raw = handle.read(8193)
        except FileNotFoundError:
            if strict:
                raise RuntimeError("unstable membership") from None
            continue
        assert 0 < len(raw) <= 8192 and raw.startswith(f"{pid} (".encode())
        tail = raw[raw.rfind(b") ") + 2 :].split()
        assert len(tail) >= 22 and tail[19].isdigit()
        values.append(
            {
                "pid": pid,
                "parent": int(tail[1]),
                "pgid": int(tail[2]),
                "sid": int(tail[3]),
                "startTicks": tail[19].decode("ascii"),
                "zombie": tail[0] == b"Z",
            }
        )
    return values


def atomically_create(path: Path, data: bytes) -> None:
    assert len(data) <= 256 * 1024
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as handle:
        handle.write(data)
        handle.flush()
        os.fsync(handle.fileno())


def kernel_memory(row: dict) -> dict:
    # No proc access changes and no imputation on sandbox-restricted processes.
    empty = {"rssBytes":None, "pssBytes":None, "privateCleanBytes":None,
             "privateDirtyBytes":None, "privateHugeTlbBytes":None}
    if row["zombie"]:
        return {**empty, "unavailable":"zombie-not-yet-reaped"}
    try:
        with Path(f"/proc/{row['pid']}/smaps_rollup").open("rb") as handle:
            buf = handle.read(32769)
    except OSError as exc:
        if exc.errno in (errno.EACCES, errno.EPERM):
            return {**empty, "unavailable":"ordinary-procfs-denied"}
        raise
    assert 0 < len(buf) <= 32768
    fields = {}
    for name,key in (
        (b"Rss", "rssBytes"), (b"Pss", "pssBytes"), (b"Private_Clean", "privateCleanBytes"),
        (b"Private_Dirty", "privateDirtyBytes"), (b"Private_Hugetlb", "privateHugeTlbBytes"),
    ):
        rows=[v.split() for v in buf.splitlines() if v.startswith(name+b":")]
        assert len(rows)==1 and len(rows[0])==3 and rows[0][1].isdigit() and rows[0][2]==b"kB"
        value=int(rows[0][1])*1024
        assert 0 <= value <= 128 * 1024**3
        fields[key]=value
    return {**fields,"unavailable":None}


def raw_state(path: Path, app: bool = False) -> tuple[int,int,str]:
    h=hashlib.sha256()
    total=0
    count=0
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW),"rb") as handle:
        assert 0 < os.fstat(handle.fileno()).st_size <= MAX_RAW
        while line := handle.readline(64*1024+1):
            assert 0 < len(line) <= 64*1024 and line.endswith(b"\n")
            row=json.loads(line)
            assert count < len(REQUESTS) and row["stage"] == REQUESTS[count]
            assert row["ordinal"] == count
            if app:
                if row["stage"] in ("startup","retired"):
                    gc=row["gc"]
                    assert gc["mode"]=="forced-observed-main-and-window-renderer"
                    main,renderer=gc["main"],gc["renderer"]
                    assert main["acknowledged"] is True and renderer["acknowledged"] is True
                    assert main["noListenerAdded"] is True and main["noExposeGc"] is True
                    assert main["pid"]!=renderer["pid"]
                    # Compare acknowledgments to the exact product rows, not the namespace custodian.
                    assert [m["pid"] for m in row["rows"] if m["role"]=="main"]==[main["pid"]]
                    assert [m["pid"] for m in row["rows"] if m["role"]=="window-renderer"]==[renderer["pid"]]
                    for label in ("before","after"):
                        assert all(type(main[label][metric]) is int and main[label][metric]>=0
                                   for metric in ("rss","heapUsed","heapTotal","external","arrayBuffers"))
                        assert type(renderer[label]["usedSize"]) is int and 0<renderer[label]["usedSize"]<=renderer[label]["totalSize"]
                else:
                    assert row["gc"] is None
            total+=len(line)
            count+=1
            assert total <= MAX_RAW
            h.update(line)
    return count,total,h.hexdigest()


def inside(root: Path, custody: Path, node: str, host_scope: list[int]) -> int:
    assert os.getpid() == 1 and os.getuid() > 0
    namespace = list(identity())
    assert namespace != host_scope
    original = snapshot()
    assert len(original) == 1 and original[0]["pid"] == 1
    atomically_create(custody / "pid1-standby.json", json.dumps({"namespace":namespace}).encode("ascii"))
    admission = custody / "pid1-admitted.json"
    until = time.monotonic() + 5
    while not admission.exists() and time.monotonic() < until:
        time.sleep(0.02)
    receipt = json.loads(admission.read_bytes())
    assert receipt["namespace"] == namespace and receipt["outerNamespace"] == host_scope
    assert receipt["hostPid"] > 1 and receipt["innerPid"] == 1
    request_in, request_out = os.pipe()
    response_in, response_out = os.pipe()
    env = os.environ.copy()
    env["HUB_TEST_PID1_REQUEST_FD"] = str(request_out)
    env["HUB_TEST_PID1_RESPONSE_FD"] = str(response_in)
    worker = subprocess.Popen(
        [node, "--import", "tsx", DRIVER],
        env=env,
        pass_fds=(request_out, response_in),
        stdin=subprocess.DEVNULL,
    )
    os.close(request_out)
    os.close(response_in)
    worker_exit = None
    children = []
    raw_file=custody / "native-pid1-census.jsonl"
    journal=os.fdopen(os.open(raw_file,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600),"wb",buffering=0)
    raw_count=0
    raw_bytes=0
    raw_hash=hashlib.sha256()
    pending = bytearray()
    open_request = True
    failed = False
    start = time.monotonic()
    phase = "stock-worker"
    printed_held = False
    while True:
        while True:
            try:
                pid, status = os.waitpid(-1, os.WNOHANG)
            except ChildProcessError:
                break
            if not pid:
                break
            status = os.waitstatus_to_exitcode(status)
            if pid == worker.pid:
                assert worker_exit is None
                worker_exit = status
                worker.returncode = status
            else:
                if len(children) >= 96:
                    failed = True
                else:
                    children.append({"pid": pid, "exitCode": status})
        if worker_exit is not None:
            try:
                census = snapshot()
            except RuntimeError:
                census = None
            if census is not None and len(census) == 1:
                assert census[0]["pid"] == 1
                if (failed or worker_exit != 0 or raw_count != len(REQUESTS)
                        or any(row["exitCode"] != 0 for row in children)):
                    return 1
                os.fsync(journal.fileno())
                journal.close()
                assert raw_state(raw_file)==(raw_count,raw_bytes,raw_hash.hexdigest())
                capture_file = root / "native-stock-linux-observed-census.json"
                assert not capture_file.is_symlink() and 0 < capture_file.stat().st_size <= 512*1024
                capture_raw = capture_file.read_bytes()
                capture_report = json.loads(capture_raw)
                assert capture_report["source"]["commit"] == os.environ["GITHUB_SHA"]
                assert capture_report["runtime"]["sandbox"] is True
                assert capture_report["package"]["sha256"] == os.environ["HUB_TEST_NATIVE_CANCEL_APPIMAGE_SHA256"]
                assert capture_report["releaseAcceptance"] is False
                assert capture_report["checkpointCount"] == len(REQUESTS)
                assert capture_report["measuredCycles"]==100 and capture_report["warmingCycles"]==1
                assert 1800000 <= capture_report["observedMeasuredMs"] <= 3600000
                assert capture_report["forcedQualification"] is False
                assert capture_report["forcedMode"]=="two-target-inspector-diagnostic"
                assert capture_report["forcedStages"]==["startup","retired"]
                assert capture_report["forcedCheckpointCount"]==102
                actual=raw_state(root / "native-stock-linux-observed-census.jsonl",app=True)
                assert actual==(capture_report["checkpointCount"],capture_report["checkpointBytes"],
                               capture_report["checkpointSHA256"])
                atomically_create(
                    custody / LEAF,
                    (json.dumps({
                        "schema":"stock-appimage-private-pid1-forced-two-targets/v1","mode":"forced-two-targets-diagnostic","forcedQualification":False,
                        "measuredCycles":100,"warmingCycles":1,
                        "observedMeasuredMs":capture_report["observedMeasuredMs"],
                        "source":os.getenv("GITHUB_SHA"),"tree":os.getenv("HUB_TEST_SOURCE_TREE"),
                        "archiveSHA256":os.getenv("HUB_TEST_NATIVE_CANCEL_APPIMAGE_SHA256"),
                        "namespace":namespace,"outerNamespace":host_scope,"worker":worker.pid,
                        "workerExit":worker_exit,"adoptedWaits":children,
                        "captureCensusSHA256":hashlib.sha256(capture_raw).hexdigest(),
                        "checkpointCount":raw_count,"checkpointBytes":raw_bytes,
                        "checkpointSHA256":raw_hash.hexdigest(),"selfOnlyBeforeExit":True,
                        "wholeNamespaceCensus":True,"releaseAcceptance":False,
                    },separators=(",",":"))+"\n").encode("ascii"),
                )
                return 0
        if time.monotonic() - start > 3720 and not printed_held:
            print(f"HUB_STOCK_PID1_DEADLINE_HELD={phase}", flush=True)
            printed_held = True
            failed = True
            # Keep joining known children; never signal, force exit/PID namespace tear-down,
            # retry, or publish evidence on deadline. Hosted safety timeout is a nonpass.
        if open_request and select.select([request_in], [], [], 0.05)[0]:
            try:
                read = os.read(request_in, 256)
                if not read:
                    open_request = False
                    continue
                pending.extend(read)
                assert len(pending) <= 256
                if b"\n" not in pending:
                    continue
                raw, _, tail = pending.partition(b"\n")
                pending = bytearray(tail)
                assert not pending and raw_count < len(REQUESTS)
                phase = raw.decode("ascii")
                assert phase == REQUESTS[raw_count]
                first = snapshot()
                metrics=[{**row, "kernelMemory":kernel_memory(row)} for row in first]
                second = snapshot()
                assert first == second and first[0]["pid"] == 1
                assert any(row["pid"] == worker.pid and row["parent"] == 1 for row in first)
                sample = {"stage":phase, "rows":first}
                result = (json.dumps(sample,separators=(",",":"))+"\n").encode("ascii")
                assert len(result) <= 16384
                raw=(json.dumps({"stage":phase,"ordinal":raw_count,"rows":metrics},
                                separators=(",",":"))+"\n").encode("ascii")
                assert 0 < len(raw) <= 64*1024 and raw_bytes+len(raw)<=MAX_RAW
                assert journal.write(raw)==len(raw)
                raw_hash.update(raw)
                raw_bytes+=len(raw)
                raw_count+=1
                assert os.write(response_out,result) == len(result)
            except Exception:
                failed = True
                open_request = False
                os.close(response_out) # Unblock the worker for its ordinary known idle close.
                print("HUB_STOCK_PID1_CENSUS_PROTOCOL_NONPASS",flush=True)
        elif not open_request:
            time.sleep(0.05)


def owned_scratch(runner: Path, key: str, name: str) -> Path:
    declared = Path(os.environ[key])
    physical = declared.resolve(strict=True)
    assert declared == physical and physical.parent == runner
    assert re.fullmatch(name, physical.name)
    info = physical.lstat()
    assert stat.S_ISDIR(info.st_mode) and stat.S_IMODE(info.st_mode) == 0o700
    assert info.st_uid == os.getuid()
    return physical


def main() -> int:
    assert os.environ.get("GITHUB_REF") == BRANCH
    assert os.environ.get("GITHUB_RUN_ATTEMPT") == "1"
    assert os.getuid() != 0
    runner = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    root = owned_scratch(runner, "HUB_TEST_NATIVE_CANCEL_ROOT", r"[.]hub-native-cancel-[A-Za-z0-9]+")
    custody = owned_scratch(runner, "HUB_TEST_PID1_CUSTODY_ROOT", r"[.]hub-pid1-custody-[A-Za-z0-9]+")
    assert (root.stat().st_dev, root.stat().st_ino) != (custody.stat().st_dev, custody.stat().st_ino)
    assert not tuple(root.iterdir()), 'Stock capture scratch is not pristine.'
    node = str(Path(os.environ["HUB_PRIVATE_NODE"]).resolve(strict=True))
    if len(sys.argv) == 3 and sys.argv[1] == "--inside":
        return inside(root, custody, node, json.loads(sys.argv[2]))
    assert len(sys.argv) == 1
    assert not tuple(custody.iterdir()), 'PID1 custody scratch is not pristine.'
    host = list(identity())
    child = subprocess.Popen(
        [
            "/usr/bin/unshare","--user","--map-current-user","--pid","--fork","--mount-proc",
            sys.executable,"-B","-I",str(Path(__file__).resolve()),"--inside",json.dumps(host),
        ],
        stdin=subprocess.DEVNULL,
    )
    wait_marker = custody / "pid1-standby.json"
    until = time.monotonic() + 5
    while not wait_marker.exists() and child.poll() is None and time.monotonic() < until:
        time.sleep(0.02)
    try:
        assert wait_marker.exists() and not wait_marker.is_symlink()
        wanted = json.loads(wait_marker.read_bytes())["namespace"]
        children = [row["pid"] for row in snapshot(8192, False) if row["parent"] == child.pid]
        assert len(children) == 1
        host_pid = children[0]
        host_root = Path(f"/proc/{host_pid}")
        wrapped = (host_root / "ns/pid").stat()
        assert [wrapped.st_dev, wrapped.st_ino] == wanted and wanted != host
        status = (host_root / "status").read_text().splitlines()
        nspid = [r.split()[1:] for r in status if r.startswith("NSpid:")]
        assert nspid == [[str(host_pid), "1"]]
        raw_stat = (host_root / "stat").read_text()
        assert int(raw_stat[raw_stat.rfind(") ")+2:].split()[1]) == child.pid
        atomically_create(custody / "pid1-admitted.json", json.dumps({
            "outerNamespace":host,"namespace":wanted,"hostPid":host_pid,"innerPid":1
        }).encode("ascii"))
    except Exception:
        # The inside wrapper will reach its own bounded pre-spawn deadline; never signal it.
        child.wait()
        return 1
    if child.wait() != 0:
        return 1
    assert not host_root.exists()
    receipt = custody / LEAF
    info = receipt.lstat()
    assert 0 < info.st_size <= 256 * 1024 and not receipt.is_symlink()
    raw = receipt.read_bytes()
    report = json.loads(raw)
    assert report["outerNamespace"] == host and report["namespace"] != host
    assert report["selfOnlyBeforeExit"] and report["workerExit"] == 0
    assert report["wholeNamespaceCensus"] and report["releaseAcceptance"] is False
    assert report["source"] == os.environ["GITHUB_SHA"]
    assert report["tree"] == os.environ["HUB_TEST_SOURCE_TREE"]
    assert report["archiveSHA256"] == os.environ["HUB_TEST_NATIVE_CANCEL_APPIMAGE_SHA256"]
    assert report["schema"]=="stock-appimage-private-pid1-forced-two-targets/v1"
    assert report["mode"]=="forced-two-targets-diagnostic" and report["forcedQualification"] is False
    assert report["measuredCycles"]==100 and report["warmingCycles"]==1
    assert 1800000 <= report["observedMeasuredMs"] <= 3600000
    assert report["checkpointCount"] == len(REQUESTS)
    assert raw_state(custody / "native-pid1-census.jsonl")==(
        report["checkpointCount"], report["checkpointBytes"], report["checkpointSHA256"])
    app=root / "native-stock-linux-observed-census.json"
    raw_app=app.read_bytes()
    assert hashlib.sha256(raw_app).hexdigest()==report["captureCensusSHA256"]
    app_record=json.loads(raw_app)
    assert raw_state(root / "native-stock-linux-observed-census.jsonl",app=True)==(
        app_record["checkpointCount"],app_record["checkpointBytes"],app_record["checkpointSHA256"])
    print("HUB_STOCK_APPIMAGE_PID1_CENSUS_SHA256="+hashlib.sha256(raw).hexdigest())
    print("HUB_STOCK_APPIMAGE_PID1_FORCED_TWO_TARGETS_DIAGNOSTIC_PASSED")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception:
        print("HUB_STOCK_PID1_DIAGNOSTIC_NONPASS",file=sys.stderr)
        raise SystemExit(1)
