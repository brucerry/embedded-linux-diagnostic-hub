"""Fixture-only comparison of inherited stderr sinks. No trace or Hub launch."""
import contextlib
import ctypes as c
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

THIS = Path(__file__).resolve()
spec = importlib.util.spec_from_file_location(
    "known_writers", THIS.parent.parent / "windows-stderr-control" / "known-writers.py"
)
known = importlib.util.module_from_spec(spec)
spec.loader.exec_module(known)
ROWS = known.ROWS


def require(flag, reason):
    if not flag:
        raise RuntimeError(reason)


def command(*args):
    return [sys.executable, "-IB", str(THIS), *args]


def child(role):
    token, count = ROWS[role]
    if os.name == "nt":
        import msvcrt
        msvcrt.setmode(2, os.O_BINARY)
    born = known.birth()
    thread = None
    if os.name == "nt":
        k = c.WinDLL("kernel32", use_last_error=True)
        k.GetCurrentThreadId.restype = known.w.DWORD
        thread = int(k.GetCurrentThreadId())
    begin = time.time_ns()
    time.sleep(.025)
    require(os.write(2, token * count) == count, "fixture_short_write")
    time.sleep(.025)
    print(json.dumps({"role":role, "pid":os.getpid(), "birth":born, "thread":thread,
                      "begin":begin, "end":time.time_ns()}))


def ledger(raw, role, pid):
    item = json.loads(raw)
    require(type(item) is dict and set(item) == {"role", "pid", "birth", "thread", "begin", "end"}, "fixture_receipt_keys")
    require(item["role"] == role and type(item["pid"]) is int and item["pid"] == pid,
            "fixture_receipt_identity")
    if os.name == "nt":
        require(type(item["birth"]) is int and item["birth"] > 0, "fixture_native_birth_missing")
        require(type(item["thread"]) is int and item["thread"] > 0, "fixture_native_thread_missing")
    else:
        require(item["birth"] is None and item["thread"] is None, "fixture_unexpected_birth")
    require(type(item["begin"]) is int and type(item["end"]) is int and
            0 < item["end"] - item["begin"] < 2_000_000_000, "fixture_invalid_window")
    return item


def launcher(roles):
    results = []
    for role in roles:
        # Do not override stderr: both known writers receive the same inherited sink.
        with subprocess.Popen(command("writer", role), stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE) as proc:
            try:
                data, _ = proc.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.communicate(timeout=2)
                raise
        require(proc.returncode == 0, "fixture_writer_exit")
        results.append(ledger(data, role, proc.pid))
    print(json.dumps(results))


def open_control_file(path, caching):
    require(caching in ("default", "cached", "write-through"), "unexpected_fixture_caching")
    if caching == "default":
        return path.open("xb",buffering=0)
    require(os.name == "nt", "fixture_requires_windows")
    import msvcrt
    k = c.WinDLL("kernel32", use_last_error=True)
    create = k.CreateFileW
    create.argtypes = [known.w.LPCWSTR, known.w.DWORD, known.w.DWORD, c.c_void_p,
                       known.w.DWORD, known.w.DWORD, known.w.HANDLE]
    create.restype = known.w.HANDLE
    close = k.CloseHandle
    close.argtypes = [known.w.HANDLE]
    close.restype = known.w.BOOL
    # Only this bit differs between hosted arms; both are synchronous CREATE_NEW files.
    flags = 0x80 | (0x80000000 if caching == "write-through" else 0)
    handle = create(str(path),0x40000000,1,None,1,flags,None)
    require(handle not in (None,c.c_void_p(-1).value), "fixture_control_file_create_refused")
    try:
        fd = msvcrt.open_osfhandle(handle,os.O_WRONLY | os.O_BINARY)
    except BaseException:
        close(handle)
        raise
    try:
        return os.fdopen(fd,"wb",buffering=0)
    except BaseException:
        os.close(fd)
        raise


def run_arm(root, mode, order, truth=False, caching="default"):
    require(mode in ("file", "pipe"), "unexpected_fixture_sink")
    ledgers, outputs = [], []
    for roles, name in ((order, "shared"), (("decoy",), "decoy")):
        path = root / (name + ".bin")
        sink = open_control_file(path,caching) if mode == "file" else contextlib.nullcontext(subprocess.PIPE)
        with sink as stream:
            with subprocess.Popen(command("launcher", *roles), stdin=subprocess.DEVNULL,
                                  stdout=subprocess.PIPE, stderr=stream) as p:
                try:
                    stdout, stderr = p.communicate(timeout=20)
                except subprocess.TimeoutExpired:
                    p.kill()
                    p.communicate(timeout=2)
                    raise
                require(p.returncode == 0, "fixture_launcher_exit")
        observed = path.read_bytes() if mode == "file" else stderr
        expected = b"".join(ROWS[role][0] * ROWS[role][1] for role in roles)
        require(observed == expected, "fixture_sink_byte_order_or_channel_mismatch")
        data = json.loads(stdout)
        require([v["role"] for v in data] == list(roles), "fixture_launcher_order")
        require(all(v["pid"] != p.pid for v in data), "fixture_launcher_reported_as_writer")
        ledgers.extend(data)
        outputs.append(len(observed))
    require(len({v["pid"] for v in ledgers}) == 3, "duplicate_fixture_process")
    if truth:
        require(mode == "file", "trace_requires_file")
        return {"kind":"hub-file-truth", "caching":caching, "paths":[str(root / name) for name in ("shared.bin","decoy.bin")],
                "order":list(order), "writers":ledgers, "byteCounts":outputs}
    return tuple(outputs)


def compare():
    orders = (("first", "second"), ("second", "first"))
    sizes = []
    with tempfile.TemporaryDirectory(prefix="hub-owned-sink-fixture-") as temp:
        for i, order in enumerate(orders):
            for mode in ("file", "pipe"):
                root = Path(temp) / (mode + str(i))
                root.mkdir(mode=0o700)
                sizes.append(run_arm(root, mode, order))
    require(sizes == [(98, 79)] * 4, "fixture_sink_counts")
    return {"kind": "hub-known-writer-sink-parity", "platform": os.name,
            "matchedSinkArms": len(sizes), "reverseOrderChecked": True,
            "sharedBytes": 98, "decoyBytes": 79, "nativeBirthTimes": os.name == "nt",
            "kernelAttribution": False, "releaseAcceptance": False}


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args:
        print(json.dumps(compare(), sort_keys=True))
    elif len(args) == 3 and args[0] == "file-ground" and args[2] in ("cached","write-through") and os.name == "nt":
        p = Path(args[1]).resolve(strict=True)
        require(p.is_dir() and p.name.startswith("HubKnownFileWriters-"), "fixture_ground_root_refused")
        truth = run_arm(p, "file", ("first","second"), truth=True, caching=args[2])
        with (p/"truth.json").open("x", encoding="ascii") as handle:
            json.dump(truth,handle,ensure_ascii=True)
    elif len(args) == 2 and args[0] == "writer" and args[1] in ROWS:
        child(args[1])
    elif args[0] == "launcher" and tuple(args[1:]) in (
        ("first", "second"), ("second", "first"), ("decoy",)
    ):
        launcher(tuple(args[1:]))
    else:
        raise SystemExit(64)
