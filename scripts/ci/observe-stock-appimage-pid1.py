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

MIXED_REQUESTS = ("startup", "ssh-ready", "collection-joined", "ssh-closed", "catalog-joined",
            "reader-held", "reload-retired", "catalog-restored", "export-denied", "exports-joined", "retired")
WARM = 17
MEASURED = 100
DENIED = WARM + 49
ANCHOR_REQUESTS = tuple(stage for i in range(WARM + MEASURED) for stage in (
    "anchor-ready", "anchor-capture-joined", "anchor-cancel-joined",
    *(("anchor-denied-joined",) if i == DENIED else ()),
    "anchor-save-joined", "anchor-retired",
))
REQUESTS = MIXED_REQUESTS + ANCHOR_REQUESTS
MAX_RAW = 32 * 1024 ** 2
BRANCH = "refs/heads/ci/v060-appimage-stock-paired-long-oracle-cadence-20261222"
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


def stock_lines(path: Path, stages: tuple[str, ...]):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "rb") as f:
        info = os.fstat(f.fileno())
        assert stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid()
        assert info.st_nlink == 1 and 0 < info.st_size <= MAX_RAW
        for i, stage in enumerate(stages):
            raw = f.readline(65537)
            assert 0 < len(raw) <= 65536 and raw.endswith(b"\n")
            item = json.loads(raw)
            assert item["stage"] == stage and item["ordinal"] == i
            yield raw, item
        assert not f.read(1)


def verify_long_journal(root: Path, custody: Path, report: dict) -> str:
    a, b = hashlib.sha256(), hashlib.sha256()
    size = 0
    scan = stock_lines(custody / "native-pid1-census.jsonl", REQUESTS)
    for _ in MIXED_REQUESTS:
        raw, _ = next(scan)
        b.update(raw)
    times = []
    identities = None
    forced = report["mode"] == "selective-forced"
    for (raw, app), (witness, kernel) in zip(
        stock_lines(root / "native-stock-anchor-census.jsonl", ANCHOR_REQUESTS), scan, strict=True
    ):
        a.update(raw)
        b.update(witness)
        size += len(raw)
        stamp = app["elapsedMs"]
        assert type(stamp) is int and (not times or stamp > times[-1])
        times.append(stamp)
        current = []
        for role in ("main", "window-renderer"):
            matches = [v for v in app["rows"] if v["role"] == role]
            assert len(matches) == 1
            row = matches[0]
            ident = (row["pid"], row["ppid"], row["startTicks"])
            assert len([v for v in kernel["rows"] if
                (v["pid"], v["parent"], v["startTicks"]) == ident and not v["zombie"]]) == 1
            current.append(ident)
        assert current[0] != current[1] and (identities is None or identities == current)
        identities = current
        gc = app["gc"]
        if forced and app["stage"] == "anchor-retired":
            assert gc["mode"] == "forced-observed-main-and-window-renderer"
            assert gc["main"]["pid"] == current[0][0] and gc["renderer"]["pid"] == current[1][0]
            for v in (gc["main"], gc["renderer"]):
                assert v["acknowledged"] is True
            assert gc["main"]["noListenerAdded"] is True and gc["main"]["noExposeGc"] is True
        else:
            assert gc is None
    evidence = report["anchors"]
    assert evidence["rawRows"] == len(times) == len(ANCHOR_REQUESTS)
    assert evidence["rawBytes"] == size and evidence["rawSHA256"] == a.hexdigest()
    assert evidence["warmRounds"] == WARM and evidence["measuredRounds"] == MEASURED
    assert evidence["measuredDenialOrdinal"] == DENIED
    warm = times[WARM*5-1] - times[0]
    measured = times[-1] - times[WARM*5]
    assert evidence["warmMs"] == warm and warm >= 300000
    assert evidence["measuredMs"] == measured and 1800000 <= measured <= 1980000
    assert len(evidence["rounds"]) == WARM + MEASURED
    assert [x for row in evidence["rounds"] for x in row["times"]] == times
    ids, raw_hashes, saved = set(), set(), set()
    for i, row in enumerate(evidence["rounds"]):
        assert row["ordinal"] == i and row["outputRetired"] is True and row["liveCaptureRetired"] is True
        assert row["input"]["rawBytes"] == 33*1024**2
        assert row["cancel"] == {"modalConfirmed": True, "stockCancelJoined": True,
            "destinationUnchanged": True, "temporaryAbsent": True}
        assert 33*1024**2 < row["saved"]["bytes"] <= 128*1024**2
        for value in (row["input"]["rawSHA256"], row["saved"]["sha256"]):
            assert re.fullmatch(r"[a-f0-9]{64}", value)
        ids.add(row["input"]["captureId"])
        raw_hashes.add(row["input"]["rawSHA256"])
        saved.add(row["saved"]["sha256"])
    assert len(ids) == len(raw_hashes) == len(saved) == WARM + MEASURED
    return b.hexdigest()


def inside(root: Path, custody: Path, node: str, host_scope: list[int]) -> int:
    start = time.monotonic()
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
    samples = []
    raw_count = raw_bytes = 0
    raw_hash = hashlib.sha256()
    raw_file = custody / 'native-pid1-census.jsonl'
    journal = os.fdopen(os.open(raw_file, os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW, 0o600), 'wb', buffering=0)
    pending = bytearray()
    open_request = True
    failed = False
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
                capture_file = root / "native-stock-linux-observed-mixed.json"
                assert not capture_file.is_symlink() and 0 < capture_file.stat().st_size <= 512*1024
                capture_raw = capture_file.read_bytes()
                capture_report = json.loads(capture_raw)
                assert capture_report["source"]["commit"] == os.environ["GITHUB_SHA"]
                assert capture_report["runtime"]["sandbox"] is True
                assert capture_report["package"]["sha256"] == os.environ["HUB_TEST_NATIVE_CANCEL_APPIMAGE_SHA256"]
                assert capture_report["releaseAcceptance"] is False
                assert capture_report["source"]["tree"] == os.environ["HUB_TEST_SOURCE_TREE"]
                assert capture_report["exactScope"] == "stock-AppImage-paired-long-mixed-diagnostic"
                assert capture_report["runtime"]["packageApp"] is True
                evidence = capture_report["diagnostic"]
                assert evidence["initialRows"] == 2 and evidence["lateSearchRows"] == 1
                assert evidence["noMatchRows"] == 0 and evidence["restoredRows"] == 2
                assert evidence["beforeFdCount"] == 1 and evidence["afterFdCount"] == 0
                assert evidence["beforeDelete"] == "busy" and evidence["stalePull"] == "busy"
                assert evidence["sameMain"] is True and evidence["newDocument"] is True
                assert evidence["unchangedJournal"] is True and evidence["newSearchJoined"] is True
                assert capture_report["retirement"]["knownRetired"] is True
                mode = os.environ["HUB_TEST_STOCK_MIXED_MODE"]
                assert mode in ("normal", "selective-forced") and capture_report["mode"] == mode
                assert capture_report["forcedQualification"] is False
                ssh = capture_report["ssh"]
                assert ssh["collection"] == {
                    "probeCount":36, "commandCount":41,
                    "planSHA256":"d0c39701fdf80336dac9afa9359067812fb62a6322924d5682fffb85236b74a3",
                    "resultsSHA256":"3e8a331e8f109e8fbac149f344593d4e812a219b3af421ad174f5ab4fdc4f987",
                }
                assert ssh["target"] == {"closed":True,"activeClients":0,"activeChannels":0,
                    "activeSockets":0,"accepted":1,"clients":1}
                input_bytes = capture_report["captureInput"]
                assert input_bytes["hitBytes"] == 32768 and input_bytes["decoyBytes"] == 16384
                assert re.fullmatch(r"[a-f0-9]{64}", input_bytes["hitSHA256"])
                assert re.fullmatch(r"[a-f0-9]{64}", input_bytes["decoySHA256"])
                assert input_bytes["hitSHA256"] != input_bytes["decoySHA256"]
                exports = capture_report["export"]
                assert exports["kernelCanary"] == "EACCES"
                assert exports["destinationPreserved"] is True and exports["noPartialOutput"] is True
                assert [v["format"] for v in exports["exports"]] == ["json", "csv", "markdown", "text"]
                assert all(v["retired"] is True and 0 < v["bytes"] <= 128*1024**2
                           and re.fullmatch(r"[a-f0-9]{64}", v["sha256"]) for v in exports["exports"])
                assert len({v["sha256"] for v in exports["exports"]}) == 4
                for sample in capture_report["checkpointCoverage"]:
                    gc = sample["gc"]
                    if mode == "normal" or sample["stage"] not in ("startup", "reload-retired", "retired"):
                        assert gc is None
                        continue
                    assert gc["mode"] == "forced-observed-main-and-window-renderer"
                    for role, target in (("main", "main"), ("window-renderer", "renderer")):
                        item = gc[target]
                        assert item["acknowledged"] is True
                        assert [r["pid"] for r in sample["rows"] if r["role"] == role] == [item["pid"]]
                    assert gc["main"]["noExposeGc"] is True and gc["main"]["noListenerAdded"] is True
                    assert gc["main"]["pid"] != gc["renderer"]["pid"]
                    for label in ("before", "after"):
                        main, renderer = gc["main"][label], gc["renderer"][label]
                        assert all(type(main[key]) is int and main[key] >= 0
                            for key in ("rss", "heapUsed", "heapTotal", "external", "arrayBuffers"))
                        assert type(renderer["usedSize"]) is int and type(renderer["totalSize"]) is int
                        assert 0 < renderer["usedSize"] <= renderer["totalSize"]
                assert [v["stage"] for v in capture_report["checkpointCoverage"]] == list(MIXED_REQUESTS)
                journal.flush()
                os.fsync(journal.fileno())
                journal.close()
                custody_hash = verify_long_journal(root, custody, capture_report)
                assert custody_hash == raw_hash.hexdigest()
                assert time.monotonic() - start <= 2400
                atomically_create(
                    custody / LEAF,
                    (json.dumps({
                        "schema":"stock-appimage-private-pid1-mixed/v1", "mode":capture_report["mode"],
                        "source":os.getenv("GITHUB_SHA"),"tree":os.getenv("HUB_TEST_SOURCE_TREE"),
                        "archiveSHA256":os.getenv("HUB_TEST_NATIVE_CANCEL_APPIMAGE_SHA256"),
                        "namespace":namespace,"outerNamespace":host_scope,"worker":worker.pid,
                        "workerExit":worker_exit,"adoptedWaits":children,
                        "captureCensusSHA256":hashlib.sha256(capture_raw).hexdigest(),
                        "checkpoints":samples,"rawCheckpointCount":raw_count,"rawCheckpointBytes":raw_bytes,
                        "rawCheckpointSHA256":custody_hash,"selfOnlyBeforeExit":True,
                        "wholeNamespaceCensus":True,"releaseAcceptance":False,
                    },separators=(",",":"))+"\n").encode("ascii"),
                )
                return 0
        if time.monotonic() - start > 2400 and not printed_held:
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
                metrics = [{**row, 'kernelMemory': kernel_memory(row)} for row in first]
                second = snapshot()
                assert first == second and first[0]["pid"] == 1
                assert any(row["pid"] == worker.pid and row["parent"] == 1 for row in first)
                sample = {"stage":phase, "rows":first}
                result = (json.dumps(sample,separators=(",",":"))+"\n").encode("ascii")
                assert len(result) <= 16384
                assert os.write(response_out,result) == len(result)
                raw_sample = (json.dumps({"stage":phase,"ordinal":raw_count,"rows":metrics},
                    separators=(",",":"))+"\n").encode("ascii")
                assert 0 < len(raw_sample) <= 65536 and raw_bytes + len(raw_sample) <= MAX_RAW
                assert journal.write(raw_sample) == len(raw_sample)
                raw_bytes += len(raw_sample)
                raw_count += 1
                raw_hash.update(raw_sample)
                if raw_count <= len(MIXED_REQUESTS):
                    samples.append(sample)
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


def namespace_fd_identity(fd: int) -> tuple[int, int]:
    held = os.fstat(fd)
    assert os.readlink(f"/proc/self/fd/{fd}") == f"pid:[{held.st_ino}]"
    assert not os.get_inheritable(fd)
    return held.st_dev, held.st_ino


def pin_namespace(host_root: Path, wanted: list[int], pinned: list[tuple[int, tuple[int, int]]]) -> tuple[int, tuple[int, int]]:
    fd = os.open(host_root / "ns/pid", os.O_RDONLY | os.O_CLOEXEC)
    try:
        key = namespace_fd_identity(fd)
        assert list(key) == wanted and all(prior != key for _, prior in pinned)
    except BaseException:
        os.close(fd)
        raise
    pinned.append((fd, key))
    return fd, key


def paired(args: list[str]) -> int:
    assert len(args) == 4 and len(set(args)) == 4
    pinned: list[tuple[int, tuple[int, int]]] = []
    try:
        for i, mode in enumerate(("normal", "selective-forced")):
            print(f"HUB_STOCK_APPIMAGE_MIXED_MODE={mode}", flush=True)
            os.environ["HUB_TEST_STOCK_MIXED_MODE"] = mode
            os.environ["HUB_TEST_NATIVE_CANCEL_ROOT"] = args[2 * i]
            os.environ["HUB_TEST_PID1_CUSTODY_ROOT"] = args[2 * i + 1]
            assert len(pinned) == i
            assert all(namespace_fd_identity(fd) == key for fd, key in pinned)
            if main([], pinned) != 0:
                return 1
        assert len(pinned) == 2
        assert all(namespace_fd_identity(fd) == key for fd, key in pinned)
        assert pinned[0][1] != pinned[1][1]
        return 0
    finally:
        for fd, _ in pinned:
            os.close(fd)


def main(args: list[str], pinned: list[tuple[int, tuple[int, int]]] | None = None) -> int:
    assert os.environ.get("GITHUB_REF") == BRANCH
    assert os.environ.get("GITHUB_RUN_ATTEMPT") == "1"
    assert os.getuid() != 0
    if len(args) == 5 and args[0] == "--pair":
        assert pinned is None
        return paired(args[1:])
    runner = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    root = owned_scratch(runner, "HUB_TEST_NATIVE_CANCEL_ROOT", r"[.]hub-native-cancel-[A-Za-z0-9]+")
    custody = owned_scratch(runner, "HUB_TEST_PID1_CUSTODY_ROOT", r"[.]hub-pid1-custody-[A-Za-z0-9]+")
    assert (root.stat().st_dev, root.stat().st_ino) != (custody.stat().st_dev, custody.stat().st_ino)
    assert not tuple(root.iterdir()), 'Stock capture scratch is not pristine.'
    node = str(Path(os.environ["HUB_PRIVATE_NODE"]).resolve(strict=True))
    if len(args) == 2 and args[0] == "--inside":
        assert pinned is None
        return inside(root, custody, node, json.loads(args[1]))
    assert not args and pinned is not None and len(pinned) < 2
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
        # Keep the namespace inode reserved across both modes, not the PID1 process.
        # The outer observer obtains this while its exact admitted child is still live.
        fd, key = pin_namespace(host_root, wanted, pinned)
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
    assert namespace_fd_identity(fd) == key and list(key) == wanted
    receipt = custody / LEAF
    info = receipt.lstat()
    assert 0 < info.st_size <= 256 * 1024 and not receipt.is_symlink()
    raw = receipt.read_bytes()
    report = json.loads(raw)
    assert report["outerNamespace"] == host and report["namespace"] == wanted and wanted != host
    assert report["selfOnlyBeforeExit"] and report["workerExit"] == 0
    assert report["wholeNamespaceCensus"] and report["releaseAcceptance"] is False
    assert report["source"] == os.environ["GITHUB_SHA"]
    assert report["tree"] == os.environ["HUB_TEST_SOURCE_TREE"]
    assert report["archiveSHA256"] == os.environ["HUB_TEST_NATIVE_CANCEL_APPIMAGE_SHA256"]
    assert [x["stage"] for x in report["checkpoints"]] == list(MIXED_REQUESTS)
    census_raw = (root / "native-stock-linux-observed-mixed.json").read_bytes()
    assert hashlib.sha256(census_raw).hexdigest() == report["captureCensusSHA256"]
    assert report["rawCheckpointCount"] == len(REQUESTS)
    assert report["rawCheckpointBytes"] == (custody / "native-pid1-census.jsonl").stat().st_size
    assert verify_long_journal(root,custody,json.loads(census_raw)) == report["rawCheckpointSHA256"]
    print("HUB_STOCK_APPIMAGE_PID1_CENSUS_SHA256="+hashlib.sha256(raw).hexdigest())
    print("HUB_STOCK_APPIMAGE_PID1_MIXED_MODE_DIAGNOSTIC_PASSED")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main(sys.argv[1:]))
    except Exception:
        print("HUB_STOCK_PID1_DIAGNOSTIC_NONPASS",file=sys.stderr)
        raise SystemExit(1)
