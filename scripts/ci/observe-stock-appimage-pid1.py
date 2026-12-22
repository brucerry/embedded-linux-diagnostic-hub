#!/usr/bin/env python3
"""Independent bare PID1 custodian for the one-cycle stock AppImage diagnostic."""
from __future__ import annotations

import hashlib
import errno
import json
import os
import re
import stat
from pathlib import Path
import select
import subprocess
import sys
import time

REQUESTS = ("startup", "ssh-ready", "collection-joined", "ssh-closed", "catalog-joined",
            "reader-held", "reload-retired", "catalog-restored", "export-denied", "exports-joined", "retired")
BRANCH = "refs/heads/ci/v060-appimage-stock-role-flattened-title-20261223"
DRIVER = "tests/native-appimage-stock-measured.diagnostic.mts"
LEAF = "native-stock-census-pid1.json"


ROLE_STAGES = {"startup", "ssh-ready", "ssh-closed", "reader-held", "catalog-restored", "retired"}
APP_TYPES = {"Browser":"main", "Tab":"renderer", "Utility":"utility", "GPU":"gpu-process",
             "Zygote":"zygote", "Sandbox helper":"sandbox-helper",
             "Pepper Plugin":"ppapi", "Pepper Plugin Broker":"ppapi-broker"}
PROC_TYPES = set(APP_TYPES.values()) - {"main", "sandbox-helper"}
PROC_ENUM = PROC_TYPES | {"no-type", "unknown", "unavailable"}
CDP_TYPES = {"page","iframe","worker","shared_worker","service_worker","browser","other","unknown"}


# Fixed, fail-only diagnostics. Never print exception messages, IDs, argv, paths or metrics.
TRACE_PHASES = set(["entry","role-stage-order","role-presence","role-kernel-membership","role-app-membership","role-appmetrics-shape","role-appmetrics-join","role-appmetrics-type","role-target-shape","role-target-count","role-required-count","role-pid-start-parent","role-proc-type","role-main-type","role-window-type","role-other-type","role-conflicting-browser","role-smaps-availability","role-maps-availability","role-managed-availability","role-title-executable-binding","inner-admission","inner-terminal-status","inner-capture-receipt","inner-source-package","inner-diagnostic-retirement","inner-mode-scope","inner-ssh","inner-capture-input","inner-export","inner-gc","inner-checkpoint-order","inner-role-verification","inner-receipt-write","inner-protocol-order","inner-protocol-census","inner-protocol-role-cmdline","inner-protocol-reply","outer-admission","outer-namespace-retirement","outer-receipt-read","outer-receipt-identity","outer-checkpoint-order","outer-capture-digest","outer-role-replay","complete"])
TRACE = {"phase":"entry","stage":"none","role":"none","appType":"none","procType":"none","commandShape":"none"}
def mark(phase: str, stage: str = "none", role: str = "none", app: str = "none", proc: str = "none", shape: str = "none") -> None:
    # No caller-controlled field is retained verbatim unless in the fixed vocabulary.
    TRACE.update({
        "phase":phase if phase in TRACE_PHASES else "unknown",
        "stage":stage if stage in REQUESTS or stage == "none" else "unknown",
        "role":role if role in ("none","main","window-renderer","other-observed") else "unknown",
        "appType":app if isinstance(app,str) and (app in APP_TYPES or app in ("none","unknown","not-reported")) else "unknown",
        "procType":proc if isinstance(proc,str) and (proc in PROC_ENUM or proc == "none") else "unknown",
        "commandShape":shape if isinstance(shape,str) and (shape in CMD_SHAPES or shape == "none") else "unknown",
    })
def report_failure(error: BaseException | None = None) -> None:
    kind = type(error).__name__ if error is not None else "nonzero"
    if kind not in ("AssertionError","KeyError","TypeError","ValueError","OSError","RuntimeError",
                    "FileNotFoundError","PermissionError","JSONDecodeError","nonzero"):
        kind = "other"
    print("HUB_STOCK_ROLE_FAILURE="+json.dumps({**TRACE,"kind":kind},separators=(",",":")), file=sys.stderr, flush=True)


CMD_SHAPES = {"nul-argv","nul-argv-no-type","flattened-title","flattened-no-type",
              "single-field-no-type","flattened-unbound","malformed","unavailable"}
def command_observation(raw: bytes, executable: bytes | None = None) -> tuple[str,str]:
    # Chromium 152.0.7977.130 set_process_title.cc builds one space-separated
    # display string, and zygote_linux.cc calls it after forking. It is not argv.
    # Retain only an allowlisted enum; never return raw title/argv/path.
    if not raw or len(raw) > 65536 or not raw.endswith(b"\0"):
        return "unknown","malformed"
    fields = raw.rstrip(b"\0").split(b"\0")
    if len(fields) > 1:
        if any(not field for field in fields):
            return "unknown","malformed"
        types = [field for field in fields[1:] if field.startswith(b"--type=") or field == b"--type"]
        if not types:
            return "no-type","nul-argv-no-type"
        if len(types) != 1 or not types[0].startswith(b"--type="):
            return "unknown","malformed"
        value = next((v for v in PROC_TYPES if types[0][7:] == v.encode("ascii")),None)
        return (value,"nul-argv") if value else ("unknown","malformed")
    field = fields[0]
    if not field or any(c < 32 or c == 127 for c in field):
        return "unknown","malformed"
    # Without independent /proc/PID/exe binding, a title containing a type
    # cannot be interpreted as an authenticated process role.
    if executable is None or not (field == executable or field.startswith(executable + b" ")):
        if re.search(rb"(?:^| )--type(?:=| |$)",field):
            return "unknown","flattened-unbound"
        return "no-type","single-field-no-type"
    rest = field[len(executable):]
    matches = re.findall(rb"(?:^| )--type(?:=| |$)",rest)
    if not matches:
        return "no-type","flattened-no-type"
    if len(matches) != 1 or not rest.startswith(b" --type="):
        return "unknown","malformed"
    first = rest[8:].split(b" ",1)[0]
    value = next((v for v in PROC_TYPES if first == v.encode("ascii")),None)
    return (value,"flattened-title") if value else ("unknown","malformed")

def command_type(raw: bytes) -> str:
    return command_observation(raw)[0]


def executable_witness(pid: int) -> tuple[bytes,str] | None:
    target = os.fsencode(f"/proc/{pid}/exe")
    try:
        exe = os.readlink(target)
        info = os.stat(target)
        if (not exe.startswith(b"/") or exe.endswith(b" (deleted)") or
                not stat.S_ISREG(info.st_mode) or len(exe) > 4096):
            return None
        # The title itself does not establish this identity; the kernel does.
        path_hash = hashlib.sha256(exe).hexdigest()
        identity_hash = hashlib.sha256(f"{info.st_dev}:{info.st_ino}:{path_hash}".encode("ascii")).hexdigest()
        return exe,identity_hash
    except OSError as exc:
        if exc.errno in (errno.EACCES, errno.EPERM, errno.ESRCH, errno.ENOENT):
            return None
        raise


def read_command_type(pid: int) -> dict:
    before = executable_witness(pid)
    try:
        fd = os.open(f"/proc/{pid}/cmdline", os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd, "rb") as f:
            raw = f.read(65537)
    except OSError as exc:
        if exc.errno in (errno.EACCES, errno.EPERM, errno.ESRCH, errno.ENOENT):
            return {"commandType":"unavailable","commandShape":"unavailable","executableIdentity":None}
        raise
    after = executable_witness(pid)
    assert before == after, "Executable identity changed during command observation."
    kind, shape = command_observation(raw, before[0] if before is not None else None)
    return {"commandType":kind,"commandShape":shape,"executableIdentity":before[1] if before is not None else None}


def verify_role_observation(app: dict, kernel: dict) -> list[dict]:
    mark("role-stage-order", app.get("stage", "none"))
    assert app["stage"] == kernel["stage"]
    mark("role-presence", app["stage"])
    observation = app["roleObservation"]
    if app["stage"] not in ROLE_STAGES:
        assert observation is None
        return []
    assert isinstance(observation, dict)
    expected_exe = observation["stockExecutableIdentity"]
    assert isinstance(expected_exe,str) and re.fullmatch(r"[a-f0-9]{64}",expected_exe)
    mark("role-kernel-membership", app["stage"])
    ck = {r["pid"]:r for r in kernel["rows"]}
    assert len(ck) == len(kernel["rows"])
    mark("role-app-membership", app["stage"])
    proc = {r["pid"]:r for r in app["rows"]}
    assert len(proc) == len(app["rows"]) <= 64
    mark("role-appmetrics-shape", app["stage"])
    metrics = observation["appMetrics"]
    assert isinstance(metrics, list) and 0 < len(metrics) <= 64
    metric = {r["pid"]:r["type"] for r in metrics}
    mark("role-appmetrics-join", app["stage"])
    assert len(metric) == len(metrics) and set(metric) <= set(proc)
    mark("role-appmetrics-type", app["stage"])
    assert all(v in APP_TYPES or v == "unknown" for v in metric.values())
    mark("role-target-shape", app["stage"])
    targets = observation["cdpTargets"]
    if targets is not None:
        assert isinstance(targets, dict) and set(targets) <= CDP_TYPES
        assert all(type(v) is int and 0 < v <= 64 for v in targets.values())
        mark("role-target-count", app["stage"])
        assert sum(targets.values()) <= 64
    result = []
    mark("role-required-count", app["stage"])
    assert sum(r["role"] == "main" for r in proc.values()) == 1
    assert sum(r["role"] == "window-renderer" for r in proc.values()) == 1
    for pid, row in proc.items():
        mark("role-pid-start-parent", app["stage"], row.get("role", "none"))
        k = ck[pid]
        assert (row["ppid"], row["startTicks"]) == (k["parent"], k["startTicks"]) and not k["zombie"]
        mark("role-proc-type", app["stage"], row["role"])
        kind = k["commandType"]
        shape = k["commandShape"]
        assert kind in PROC_ENUM and shape in CMD_SHAPES
        exe_match = k["executableIdentity"] == expected_exe
        if shape == "flattened-title":
            mark("role-title-executable-binding", app["stage"], row["role"], metric.get(pid,"not-reported"), kind, shape)
            assert exe_match, "Flattened title is not bound to the exact stock executable."
        m = metric.get(pid, "not-reported")
        if row["role"] == "main":
            mark("role-title-executable-binding", app["stage"], row["role"], m, kind, shape)
            assert exe_match, "Main kernel executable identity differs from hashed stock executable."
            mark("role-main-type", app["stage"], row["role"], m, kind)
            assert m == "Browser" and kind in ("no-type","unavailable")
        elif row["role"] == "window-renderer":
            mark("role-window-type", app["stage"], row["role"], m, kind, shape)
            assert m == "Tab" and kind in ("renderer","unavailable")
        else:
            mark("role-other-type", app["stage"], row["role"], m, kind)
            assert row["role"] == "other-observed"
            if m in APP_TYPES and APP_TYPES[m] not in ("main","sandbox-helper"):
                assert kind in (APP_TYPES[m],"unavailable","unknown","no-type")
            mark("role-conflicting-browser", app["stage"], row["role"], m, kind)
            assert m != "Browser"
        # Unavailable/unknown is never upgraded to a classified role or applicability.
        classified = APP_TYPES.get(m)
        corroborated = classified is not None and (
            classified == kind or (classified == "main" and kind == "no-type"))
        # This is availability of observations, not calibrated budgets or loader qualification.
        availability = {}
        for field in ("smaps","maps"):
            mark("role-"+field+"-availability", app["stage"], row["role"], m, kind)
            observed = row[field]
            assert isinstance(observed,dict)
            if observed["value"] is None:
                assert observed["reason"] == "procfs-permission-denied"
                availability[field] = "unavailable"
            else:
                assert observed["reason"] is None and isinstance(observed["value"],dict)
                availability[field] = "observed"
        mark("role-managed-availability", app["stage"], row["role"], m, kind)
        availability["managed"] = ("main-node-memory" if row["role"] == "main" else
             "current-window-v8-heap-only" if row["role"] == "window-renderer" and
             app["rendererV8"] is not None else "unavailable")
        result.append({"pid":pid,"startTicks":row["startTicks"],"appType":m,
                       "procType":kind,"classification":classified if corroborated else "unconfirmed",
                       "commandShape":shape, "stockExecutableMatch":exe_match,
                       "availability":availability,"loaderQualification":False,
                       "forcedApplicability":"unproven","isolateCoverage":"unproven"})
    return result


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


def inside(root: Path, custody: Path, node: str, host_scope: list[int]) -> int:
    mark("inner-admission")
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
                mark("inner-terminal-status")
                assert census[0]["pid"] == 1
                if (failed or worker_exit != 0 or len(samples) != len(REQUESTS)
                        or any(row["exitCode"] != 0 for row in children)):
                    report_failure()
                    return 1
                mark("inner-capture-receipt")
                capture_file = root / "native-stock-linux-observed-mixed.json"
                assert not capture_file.is_symlink() and 0 < capture_file.stat().st_size <= 512*1024
                capture_raw = capture_file.read_bytes()
                capture_report = json.loads(capture_raw)
                mark("inner-source-package")
                assert capture_report["source"]["commit"] == os.environ["GITHUB_SHA"]
                assert capture_report["runtime"]["sandbox"] is True
                assert capture_report["package"]["sha256"] == os.environ["HUB_TEST_NATIVE_CANCEL_APPIMAGE_SHA256"]
                assert capture_report["releaseAcceptance"] is False
                assert capture_report["source"]["tree"] == os.environ["HUB_TEST_SOURCE_TREE"]
                assert capture_report["exactScope"] == "stock-AppImage-role-observation-diagnostic"
                assert capture_report["runtime"]["packageApp"] is True
                mark("inner-diagnostic-retirement")
                evidence = capture_report["diagnostic"]
                assert evidence["initialRows"] == 2 and evidence["lateSearchRows"] == 1
                assert evidence["noMatchRows"] == 0 and evidence["restoredRows"] == 2
                assert evidence["beforeFdCount"] == 1 and evidence["afterFdCount"] == 0
                assert evidence["beforeDelete"] == "busy" and evidence["stalePull"] == "busy"
                assert evidence["sameMain"] is True and evidence["newDocument"] is True
                assert evidence["unchangedJournal"] is True and evidence["newSearchJoined"] is True
                assert capture_report["retirement"]["knownRetired"] is True
                mark("inner-mode-scope")
                mode = os.environ["HUB_TEST_STOCK_MIXED_MODE"]
                assert mode == capture_report["mode"] == "normal"
                assert capture_report["forcedQualification"] is False
                assert capture_report["roleQualification"] is False and capture_report["isolateCoverage"] == "unproven"
                mark("inner-ssh")
                ssh = capture_report["ssh"]
                assert ssh["collection"] == {
                    "probeCount":36, "commandCount":41,
                    "planSHA256":"d0c39701fdf80336dac9afa9359067812fb62a6322924d5682fffb85236b74a3",
                    "resultsSHA256":"3e8a331e8f109e8fbac149f344593d4e812a219b3af421ad174f5ab4fdc4f987",
                }
                assert ssh["target"] == {"closed":True,"activeClients":0,"activeChannels":0,
                    "activeSockets":0,"accepted":1,"clients":1}
                mark("inner-capture-input")
                input_bytes = capture_report["captureInput"]
                assert input_bytes["hitBytes"] == 32768 and input_bytes["decoyBytes"] == 16384
                assert re.fullmatch(r"[a-f0-9]{64}", input_bytes["hitSHA256"])
                assert re.fullmatch(r"[a-f0-9]{64}", input_bytes["decoySHA256"])
                assert input_bytes["hitSHA256"] != input_bytes["decoySHA256"]
                mark("inner-export")
                exports = capture_report["export"]
                assert exports["kernelCanary"] == "EACCES"
                assert exports["destinationPreserved"] is True and exports["noPartialOutput"] is True
                assert [v["format"] for v in exports["exports"]] == ["json", "csv", "markdown", "text"]
                assert all(v["retired"] is True and 0 < v["bytes"] <= 128*1024**2
                           and re.fullmatch(r"[a-f0-9]{64}", v["sha256"]) for v in exports["exports"])
                assert len({v["sha256"] for v in exports["exports"]}) == 4
                mark("inner-gc")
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
                mark("inner-checkpoint-order")
                assert [v["stage"] for v in capture_report["checkpointCoverage"]] == list(REQUESTS)
                mark("inner-role-verification")
                roles = [verify_role_observation(a,k) for a,k in zip(capture_report["checkpointCoverage"],samples,strict=True)]
                mark("inner-receipt-write")
                atomically_create(
                    custody / LEAF,
                    (json.dumps({
                        "schema":"stock-appimage-private-pid1-mixed/v1", "mode":capture_report["mode"],
                        "source":os.getenv("GITHUB_SHA"),"tree":os.getenv("HUB_TEST_SOURCE_TREE"),
                        "archiveSHA256":os.getenv("HUB_TEST_NATIVE_CANCEL_APPIMAGE_SHA256"),
                        "namespace":namespace,"outerNamespace":host_scope,"worker":worker.pid,
                        "workerExit":worker_exit,"adoptedWaits":children,
                        "captureCensusSHA256":hashlib.sha256(capture_raw).hexdigest(),
                        "checkpoints":samples,"roleInventory":roles,"roleQualification":False,"selfOnlyBeforeExit":True,
                        "wholeNamespaceCensus":True,"releaseAcceptance":False,
                    },separators=(",",":"))+"\n").encode("ascii"),
                )
                return 0
        if time.monotonic() - start > 480 and not printed_held:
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
                assert not pending and len(samples) < len(REQUESTS)
                mark("inner-protocol-order")
                phase = raw.decode("ascii")
                assert phase == REQUESTS[len(samples)]
                mark("inner-protocol-census", phase)
                first = snapshot()
                second = snapshot()
                assert first == second and first[0]["pid"] == 1
                assert any(row["pid"] == worker.pid and row["parent"] == 1 for row in first)
                if phase in ROLE_STAGES:
                    mark("inner-protocol-role-cmdline", phase)
                    types = {r["pid"]:read_command_type(r["pid"]) for r in first if r["pid"] not in (1,worker.pid)}
                    assert snapshot() == first
                    for r in first:
                        r.update(types.get(r["pid"], {"commandType":"unavailable","commandShape":"unavailable","executableIdentity":None}))
                mark("inner-protocol-reply", phase)
                sample = {"stage":phase, "rows":first}
                result = (json.dumps(sample,separators=(",",":"))+"\n").encode("ascii")
                assert len(result) <= 16384
                assert os.write(response_out,result) == len(result)
                samples.append(sample)
            except Exception as exc:
                report_failure(exc)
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


def main(args: list[str], pinned: list[tuple[int, tuple[int, int]]] | None = None) -> int:
    mark("entry")
    assert os.environ.get("GITHUB_REF") == BRANCH
    assert os.environ.get("GITHUB_RUN_ATTEMPT") == "1"
    assert os.getuid() != 0
    if len(args) == 3 and args[0] == "--role-preflight":
        assert pinned is None and args[1] != args[2]
        os.environ["HUB_TEST_STOCK_MIXED_MODE"] = "normal"
        os.environ["HUB_TEST_NATIVE_CANCEL_ROOT"] = args[1]
        os.environ["HUB_TEST_PID1_CUSTODY_ROOT"] = args[2]
        keep: list[tuple[int, tuple[int,int]]] = []
        try:
            return main([], keep)
        finally:
            for fd,_ in keep:
                os.close(fd)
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
        mark("outer-admission")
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
    except Exception as exc:
        report_failure(exc)
        # The inside wrapper will reach its own bounded pre-spawn deadline; never signal it.
        child.wait()
        return 1
    if child.wait() != 0:
        return 1
    mark("outer-namespace-retirement")
    assert not host_root.exists()
    assert namespace_fd_identity(fd) == key and list(key) == wanted
    mark("outer-receipt-read")
    receipt = custody / LEAF
    info = receipt.lstat()
    assert 0 < info.st_size <= 256 * 1024 and not receipt.is_symlink()
    raw = receipt.read_bytes()
    report = json.loads(raw)
    mark("outer-receipt-identity")
    assert report["outerNamespace"] == host and report["namespace"] == wanted and wanted != host
    assert report["selfOnlyBeforeExit"] and report["workerExit"] == 0
    assert report["wholeNamespaceCensus"] and report["releaseAcceptance"] is False
    assert report["source"] == os.environ["GITHUB_SHA"]
    assert report["tree"] == os.environ["HUB_TEST_SOURCE_TREE"]
    assert report["archiveSHA256"] == os.environ["HUB_TEST_NATIVE_CANCEL_APPIMAGE_SHA256"]
    mark("outer-checkpoint-order")
    assert [x["stage"] for x in report["checkpoints"]] == list(REQUESTS)
    mark("outer-capture-digest")
    capture_raw = (root / "native-stock-linux-observed-mixed.json").read_bytes()
    assert hashlib.sha256(capture_raw).hexdigest() == report["captureCensusSHA256"]
    audit = json.loads(capture_raw)
    assert report["roleQualification"] is False
    mark("outer-role-replay")
    assert [verify_role_observation(a,k) for a,k in zip(audit["checkpointCoverage"],report["checkpoints"],strict=True)] == report["roleInventory"]
    mark("complete")
    print("HUB_STOCK_APPIMAGE_PID1_CENSUS_SHA256="+hashlib.sha256(raw).hexdigest())
    print("HUB_STOCK_APPIMAGE_PID1_MIXED_MODE_DIAGNOSTIC_PASSED")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main(sys.argv[1:]))
    except Exception as exc:
        report_failure(exc)
        print("HUB_STOCK_PID1_DIAGNOSTIC_NONPASS",file=sys.stderr)
        raise SystemExit(1)
