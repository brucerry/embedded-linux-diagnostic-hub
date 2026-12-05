"""Bounded ordinary-file ETW reducer for isolated, synthetic Hub test writers."""
import importlib.util
import json
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET

spec = importlib.util.spec_from_file_location(
    "legacy_trace", Path(__file__).resolve().parent.parent / "windows-stderr-control" / "attribute-writes.py"
)
trace = importlib.util.module_from_spec(spec)
spec.loader.exec_module(trace)
require, num = trace.require, trace.number


def utc(raw):
    fraction = re.search(r"\.(\d{1,9})(?:Z|\+00:00)$", raw)
    return trace.utc_ns(raw) + (int(fraction[1].ljust(9, "0")) % 1000 if fraction else 0)
EXPECT = {"first": (0, 37, "shared"), "second": (37, 61, "shared"), "decoy": (0, 79, "decoy")}


def unbound_writer_class(writers, pid, tid, stamp, fields, objects):
    pairs = [role for role, v in writers.items() if (pid, tid) == (v["pid"], v["thread"])]
    if pairs:
        return f"{pairs[0]}_writer_outside_window"
    pid_known = any(v["pid"] == pid for v in writers.values())
    tid_known = any(v["thread"] == tid for v in writers.values())
    if pid_known and tid_known:
        return "known_writer_crossed_identity"
    pid_kind = "system" if pid == 4 else "zero" if pid == 0 else "known" if pid_known else "foreign"
    tid_kind = "known" if tid_known else "other"
    if stamp < min(v["begin"] for v in writers.values()):
        phase = "early"
    elif stamp > max(v["end"] for v in writers.values()):
        phase = "late"
    elif any(v["begin"] <= stamp <= v["end"] for v in writers.values()):
        phase = "during"
    else:
        phase = "between"
    n = fields.get("iosize") or fields.get("transfersize")
    n = num(n) if n else 0
    size = "page" if n and n % 4096 == 0 else "other"
    obj = fields.get("fileobject")
    same = "same" if obj and num(obj) in objects.values() else "other"
    return f"extra_{pid_kind}_{tid_kind}_{phase}_{size}_{same}"


def evaluate(xml, loss, truth, counts):
    trace.loss_known_zero(loss)
    require(truth["kind"] == "hub-file-truth" and truth["order"] == ["first", "second"] and
            truth["byteCounts"] == [98, 79], "fixture_order_or_bytes")
    suffix = {}
    for name, value in zip(("shared", "decoy"), truth["paths"], strict=True):
        m = re.search(r"(?i)(\\HubKnownFileWriters-[0-9a-f]{32}\\" + name + r"\.bin)$",
                      value.replace("/", "\\"))
        require(m is not None, "fixture_file_path")
        suffix[name] = m[1].casefold()
    require(len(truth["paths"]) == 2 and suffix["shared"].rsplit("\\", 1)[0] ==
            suffix["decoy"].rsplit("\\", 1)[0], "fixture_file_ownership")
    writers = {row["role"]: row for row in truth["writers"]}
    require(set(writers) == set(EXPECT) and len(truth["writers"]) == 3, "fixture_writers")
    for v in writers.values():
        require(all(type(v[x]) is int and v[x] > 0 for x in ("pid", "thread", "birth", "begin", "end")),
                "fixture_identity")
        require(0 < v["end"] - v["begin"] < 2_000_000_000 and
                0 <= v["begin"] - (v["birth"] - 116444736000000000) * 100 < 5_000_000_000,
                "fixture_birth_or_window")
    for k in ("pid", "thread"):
        require(len({v[k] for v in writers.values()}) == 3, "fixture_duplicate_identity")
    require(writers["first"]["end"] <= writers["second"]["begin"] and
            writers["second"]["end"] <= writers["decoy"]["begin"], "fixture_writer_order")
    require(0 < xml.stat().st_size <= 96 * 1024**2, "trace_size")
    names = {k: set() for k in suffix}
    previous_names = {}
    writes = []
    stack = []
    for action, event in ET.iterparse(xml, events=("start", "end")):
        if action == "start":
            stack.append(event)
            continue
        if event.tag in (trace.NS + "Event", "Event"):
            ns = event.tag[:-5]
            system = event.find(ns + "System")
            provider = None if system is None else system.find(ns + "Provider")
            if provider is not None and provider.get("Guid", "").strip("{}").lower() == trace.PROVIDER:
                counts["provider"] += 1
                data, exe, clock = event.find(ns + "EventData"), system.find(ns + "Execution"), system.find(ns + "TimeCreated")
                if data is not None and clock is not None:
                    fields = {}
                    for item in data.findall(ns + "Data"):
                        key = item.get("Name","").casefold()
                        if key in fields:
                            fields[key] = None
                        else:
                            fields[key] = item.text
                    event_id = system.findtext(ns + "EventID", "").strip()
                    # The manifest provider's NameCreate (10) and NameDelete (11)
                    # carry FileKey, unlike the classic FileIo_Name schema.
                    if event_id in ("10", "11") and fields.get("filename") and fields.get("filekey"):
                        key = num(fields["filekey"])
                        path = fields["filename"].casefold().replace("/", "\\")
                        previous_names.setdefault(key, set()).add(path)
                        for k, end in suffix.items():
                            if path.endswith(end):
                                require(key > 0, "invalid_name_object")
                                names[k].add(key)
                                counts["ownedNames"] += 1
                    if event_id == "16":
                        counts["writeRecords"] += 1
                        if fields.get("filekey"):
                            key = num(fields["filekey"])
                            if any(key in v for v in names.values()):
                                counts["writeWithKnownKey"] += 1
                            writes.append((key, exe.attrib.copy() if exe is not None else {}, fields,
                                           utc(clock.get("SystemTime", ""))))
                        require(len(writes) <= 20_000, "too_many_write_records")
            if len(stack) > 1:
                stack[-2].remove(event)
        stack.pop()
    require(all(len(v) == 1 for v in names.values()) and names["shared"] != names["decoy"],
            "file_name_key_unverified")
    owned = {next(iter(value)): role for role, value in names.items()}
    for key, role in owned.items():
        require(all(v.endswith(suffix[role]) for v in previous_names[key]), "file_key_reused")
    admitted = {}
    objects = {}
    for key, exe, fields, stamp in writes:
        if key not in owned:
            continue
        role = owned[key]
        threads = [fields[k] for k in ("issuingthreadid", "threadid", "ttid", "tthreadid") if k in fields]
        require(len(threads) == 1 and threads[0], "missing_issuing_thread")
        pid, tid = num(exe.get("ProcessID")), num(threads[0])
        matches = [k for k, v in writers.items() if (pid, tid) == (v["pid"], v["thread"]) and
                   v["begin"] <= stamp <= v["end"]]
        if len(matches) != 1:
            raise trace.Unverified(unbound_writer_class(writers,pid,tid,stamp,fields,objects))
        who = matches[0]
        off, count, want = EXPECT[who]
        require(role == want, f"{who}_wrong_sink")
        observed_off = num(fields.get("byteoffset") or fields.get("offset"))
        observed_n = num(fields.get("iosize") or fields.get("transfersize"))
        obj = num(fields.get("fileobject"))
        require(obj > 0, "write_file_object_missing")
        irp = fields.get("irp") or fields.get("irpptr")
        request = num(irp) if irp else 0
        shape = (key,obj,observed_off,observed_n)
        if who in admitted:
            prior_request, prior_shape, times = admitted[who]
            require(request and prior_request, f"{who}_duplicate_no_request")
            require(request == prior_request, f"{who}_duplicate_other_request")
            require(shape == prior_shape, f"{who}_duplicate_request_conflict")
            require(len(times) == 1, f"{who}_duplicate_extra_start")
            times.append(stamp)
            continue
        if observed_off != off:
            if observed_off == 0:
                offset_kind = "zero"
            elif observed_off in (0xfffffffe, 0xffffffff, 0xfffffffffffffffe, 0xffffffffffffffff):
                offset_kind = "sentinel"
            else:
                offset_kind = "other"
            raise trace.Unverified(f"{who}_offset_{offset_kind}")
        if observed_n != count:
            size_kind = "zero" if observed_n == 0 else "short" if observed_n < count else "long"
            raise trace.Unverified(f"{who}_length_{size_kind}")
        objects[who] = obj
        admitted[who] = (request, shape, [stamp])
        counts["joined"] += 1
    require(set(admitted) == set(EXPECT) and objects["first"] == objects["second"] != objects["decoy"],
            "file_writer_closure_unverified")
    repeating = {who: data for who, data in admitted.items() if len(data[2]) > 1}
    completions = {who: [] for who in repeating}
    lifetimes = {who: [] for who in repeating}
    if repeating:
        # The first pass identifies exact owned writes. This pass considers only
        # those I/O requests and opened objects in their known writer windows.
        # Unrelated traffic cannot consume an owned request's ambiguity budget.
        stack = []
        for action, event in ET.iterparse(xml, events=("start", "end")):
            if action == "start":
                stack.append(event)
                continue
            if event.tag in (trace.NS + "Event", "Event"):
                ns = event.tag[:-5]
                system = event.find(ns + "System")
                provider = None if system is None else system.find(ns + "Provider")
                if provider is not None and provider.get("Guid", "").strip("{}").lower() == trace.PROVIDER:
                    code = system.findtext(ns + "EventID", "").strip()
                    data = event.find(ns + "EventData")
                    clock = system.find(ns + "TimeCreated")
                    if code in ("12","13","14","24") and data is not None and clock is not None:
                        stamp = utc(clock.get("SystemTime", ""))
                        owners = [who for who in repeating if writers[who]["begin"] <= stamp <= writers[who]["end"]]
                        if owners:
                            fields = {}
                            for item in data.findall(ns + "Data"):
                                key = item.get("Name", "").casefold()
                                fields[key] = item.text if key not in fields else None
                            for who in owners:
                                req, shape, _ = repeating[who]
                                if code == "24":
                                    n = fields.get("irp") or fields.get("irpptr")
                                    if n and num(n) == req:
                                        status = fields.get("status") or fields.get("ntstatus")
                                        require(status is not None, f"{who}_completion_status_missing")
                                        completions[who].append((stamp, status))
                                        require(len(completions[who]) <= 2, f"{who}_duplicate_completion_count")
                                else:
                                    obj = fields.get("fileobject")
                                    if obj and num(obj) == shape[1]:
                                        lifetimes[who].append(stamp)
                                        require(len(lifetimes[who]) <= 8, f"{who}_file_lifetime_metadata_limit")
                if len(stack) > 1:
                    stack[-2].remove(event)
            stack.pop()
    for who, (req, shape, times) in admitted.items():
        if len(times) == 1:
            continue
        local = completions[who]
        require(len(local) == 1, f"{who}_duplicate_completion_count")
        (finished, status), = local
        require(max(times) < finished and num(status) == 0, f"{who}_duplicate_completion_unverified")
        require(not any(min(times) <= t <= finished for t in lifetimes[who]),
                f"{who}_duplicate_file_lifetime_conflict")
        counts["corroboratedRepeat"] += 1
    return {"kind":"hub-ordinary-file-trace-control","knownWrites":3,"ordinaryFileAttribution":True,
            "corroboratedRepeat":counts["corroboratedRepeat"],
            "lossObservedZero":True,"pipeAttribution":False,"productTraced":False,"releaseAcceptance":False}


def main(args):
    counters = dict.fromkeys(("provider","ownedNames","writeRecords","writeWithKnownKey","joined","corroboratedRepeat"), 0)
    try:
        xml, stats, truth = map(Path, args)
        require(all(0 < p.stat().st_size <= 8192 for p in (stats, truth)), "fixture_metadata_size")
        print(json.dumps(evaluate(xml,json.loads(stats.read_text("utf-8")),json.loads(truth.read_text("ascii")),counters)))
        return 0
    except trace.Unverified as error:
        print(json.dumps({"kind":"hub-ordinary-file-trace-control","ordinaryFileAttribution":False,
                          "reason":str(error),"counts":counters}))
    except (OSError, TypeError, ValueError, KeyError, ET.ParseError):
        print(json.dumps({"kind":"hub-ordinary-file-trace-control","ordinaryFileAttribution":False,
                          "reason":"invalid_trace_or_fixture","counts":counters}))
    return 3


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
