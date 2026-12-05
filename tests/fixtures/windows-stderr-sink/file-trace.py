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
require, num, utc = trace.require, trace.number, trace.utc_ns
EXPECT = {"first": (0, 37, "shared"), "second": (37, 61, "shared"), "decoy": (0, 79, "decoy")}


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
        require(len(matches) == 1, "unexpected_owned_file_writer")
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
            prior_request, prior_shape = admitted[who]
            if not request or not prior_request:
                reason = "duplicate_no_request"
            elif request != prior_request:
                reason = "duplicate_other_request"
            elif shape != prior_shape:
                reason = "duplicate_request_conflict"
            else:
                reason = "duplicate_same_request_shape"
            raise trace.Unverified(f"{who}_{reason}")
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
        admitted[who] = (request, shape)
        counts["joined"] += 1
    require(set(admitted) == set(EXPECT) and objects["first"] == objects["second"] != objects["decoy"],
            "file_writer_closure_unverified")
    return {"kind":"hub-ordinary-file-trace-control","knownWrites":3,"ordinaryFileAttribution":True,
            "lossObservedZero":True,"pipeAttribution":False,"productTraced":False,"releaseAcceptance":False}


def main(args):
    counters = dict.fromkeys(("provider","ownedNames","writeRecords","writeWithKnownKey","joined"), 0)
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
