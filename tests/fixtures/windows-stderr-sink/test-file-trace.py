import copy
import importlib.util
from pathlib import Path
import tempfile
import unittest
import xml.etree.ElementTree as ET

spec = importlib.util.spec_from_file_location("runtrace", Path(__file__).with_name("file-trace.py"))
trace = importlib.util.module_from_spec(spec)
spec.loader.exec_module(trace)
ROOT = r"C:\release\HubKnownFileWriters-0123456789abcdef0123456789abcdef"
BASE = 1_700_000_000_000_000_000
TRUTH = {"kind":"hub-file-truth","order":["first","second"],"byteCounts":[98,79],
         "paths":[ROOT+r"\shared.bin", ROOT+r"\decoy.bin"], "writers":[
             {"role":name,"pid":i+20,"thread":i+30,"birth":116444736000000000+BASE//100,
              "begin":BASE+i*1_000_000,"end":BASE+(i+1)*1_000_000}
             for i,name in enumerate(("first","second","decoy"))]}
LOSS = {"source":"ControlTraceW-stop","eventsLost":0,"logBuffersLost":0,"realTimeBuffersLost":0,"buffersWritten":4}

def event(root, id, stamp, fields, pid=999, provider=None):
    e = ET.SubElement(root,"Event")
    sys = ET.SubElement(e,"System")
    ET.SubElement(sys,"Provider",Guid=provider or "{"+trace.trace.PROVIDER+"}")
    ET.SubElement(sys,"EventID").text=str(id)
    ET.SubElement(sys,"Execution",ProcessID=str(pid))
    ET.SubElement(sys,"TimeCreated",SystemTime=f"2023-11-14T22:13:20.{stamp:06d}Z")
    d = ET.SubElement(e,"EventData")
    for k,v in fields.items():
        ET.SubElement(d,"Data",Name=k).text=str(v)
    return e

def fixture():
    r=ET.Element("Events")
    event(r,10,0,{"FileName":ROOT+r"\shared.bin","FileKey":"0xabc"})
    event(r,10,0,{"FileName":ROOT+r"\decoy.bin","FileKey":"0xdef"})
    for i,(key,offset,size,obj) in enumerate((("0xabc",0,37,50),("0xabc",37,61,50),("0xdef",0,79,51))):
        event(r,16,500+1000*i,{"FileKey":key,"Offset":offset,"IoSize":size,"FileObject":obj,
                              "IssuingThreadId":30+i},20+i)
    return r

def run(events,loss=None,truth=None):
    with tempfile.TemporaryDirectory() as d:
        p=Path(d)/"input.xml"
        ET.ElementTree(events).write(p)
        return trace.evaluate(p,LOSS if loss is None else loss,TRUTH if truth is None else truth,
                              dict.fromkeys(("provider","ownedNames","writeRecords","writeWithKnownKey","joined","corroboratedRepeat"),0))

class FileTrace(unittest.TestCase):
    def test_event_time_keeps_100ns_order(self):
        a = trace.utc("2023-11-14T22:13:20.0010001Z")
        b = trace.utc("2023-11-14T22:13:20.0010002Z")
        self.assertEqual(b-a,100)
    def test_ordinary_only(self):
        r=run(fixture())
        self.assertTrue(r["ordinaryFileAttribution"])
        self.assertFalse(r["pipeAttribution"])
        self.assertFalse(r["releaseAcceptance"])
    def test_loss_fail_closed(self):
        with self.assertRaisesRegex(trace.trace.Unverified,"loss_not_verified_zero"):
            run(fixture(),loss={**LOSS,"eventsLost":1})
    def test_missing_or_foreign_name(self):
        r=fixture()
        r.remove(r[0])
        with self.assertRaisesRegex(trace.trace.Unverified,"file_name_key_unverified"): run(r)
    def test_modern_name_key_not_classic_object(self):
        r=fixture()
        r[0].find("EventData/Data[@Name='FileKey']").set("Name","FileObject")
        with self.assertRaisesRegex(trace.trace.Unverified,"file_name_key_unverified"): run(r)
        r=fixture()
        r[1].find("System/EventID").text="12"
        with self.assertRaisesRegex(trace.trace.Unverified,"file_name_key_unverified"): run(r)
    def test_reused_file_key(self):
        r=fixture()
        event(r,10,4000,{"FileName":ROOT+r"\other.bin","FileKey":"0xabc"})
        with self.assertRaisesRegex(trace.trace.Unverified,"file_key_reused"): run(r)
    def test_unexpected_writer_and_range(self):
        for key,value,why in (("IssuingThreadId","99","extra_known_other_during"),
                              ("Offset","36","second_offset_other"),
                              ("IoSize","60","second_length_short"),
                              ("FileObject","81","file_writer_closure_unverified")):
            with self.subTest(key=key):
                r=fixture()
                r[3].find(f"EventData/Data[@Name='{key}']").text=value
                with self.assertRaisesRegex(trace.trace.Unverified,why): run(r)
    def test_missing_extra_and_duplicate_writer(self):
        r=fixture()
        r.remove(r[3])
        with self.assertRaisesRegex(trace.trace.Unverified,"file_writer_closure_unverified"): run(r)
        r=fixture()
        r.append(copy.deepcopy(r[3]))
        with self.assertRaisesRegex(trace.trace.Unverified,"second_duplicate_no_request"): run(r)
        t=copy.deepcopy(TRUTH)
        t["writers"][1]["pid"]=t["writers"][0]["pid"]
        with self.assertRaisesRegex(trace.trace.Unverified,"fixture_duplicate_identity"): run(fixture(),truth=t)
    def test_request_repeat_stays_rejected(self):
        for change, reason in (("same","second_duplicate_completion_count"),
                               ("other","second_duplicate_other_request"),
                               ("size","second_duplicate_request_conflict")):
            with self.subTest(change=change):
                r=fixture()
                ET.SubElement(r[3].find("EventData"),"Data",Name="Irp").text="0x123"
                duplicate=copy.deepcopy(r[3])
                if change == "other": duplicate.find("EventData/Data[@Name='Irp']").text="0x124"
                if change == "size": duplicate.find("EventData/Data[@Name='IoSize']").text="62"
                r.append(duplicate)
                with self.assertRaisesRegex(trace.trace.Unverified,reason): run(r)
    def test_repeat_requires_single_successful_completion_same_lifetime(self):
        for mode,reason in (("ok",None),("early","second_duplicate_completion_unverified"),
                            ("status","second_duplicate_completion_unverified"),
                            ("two","second_duplicate_completion_count"),
                            ("foreign","second_duplicate_completion_count"),
                            ("lifetime","second_duplicate_file_lifetime_conflict"),
                            ("third","second_duplicate_extra_start")):
            with self.subTest(mode=mode):
                r=fixture()
                ET.SubElement(r[3].find("EventData"),"Data",Name="Irp").text="0x123"
                r.append(copy.deepcopy(r[3]))
                if mode == "third": r.append(copy.deepcopy(r[3]))
                event(r,24,1400 if mode=="early" else 1900,
                      {"Irp":"0x777" if mode=="foreign" else "0x123","Status":8 if mode=="status" else 0})
                if mode == "two": event(r,24,1850,{"Irp":"0x123","Status":0})
                if mode == "lifetime": event(r,14,1800,{"FileObject":50})
                if reason:
                    with self.assertRaisesRegex(trace.trace.Unverified,reason): run(r)
                else:
                    self.assertEqual(run(r)["corroboratedRepeat"],1)
    def test_unrelated_completion_burst_does_not_exhaust_owned_budget(self):
        r=fixture()
        ET.SubElement(r[3].find("EventData"),"Data",Name="Irp").text="0x123"
        r.append(copy.deepcopy(r[3]))
        for i in range(258):
            # Two cases: same request value but outside known writer window,
            # and unrelated request in the writer window.
            event(r,24,1800 if i % 2 else 4100,
                  {"Irp":"0x777" if i % 2 else "0x123","Status":0})
        event(r,24,1900,{"Irp":"0x123","Status":0})
        self.assertEqual(run(r)["corroboratedRepeat"],1)
    def test_distinct_reason_for_wrong_sink_and_sentinel(self):
        r=fixture()
        r[3].find("EventData/Data[@Name='FileKey']").text="0xdef"
        with self.assertRaisesRegex(trace.trace.Unverified,"second_wrong_sink"): run(r)
        r=fixture()
        r[3].find("EventData/Data[@Name='Offset']").text="0xffffffffffffffff"
        with self.assertRaisesRegex(trace.trace.Unverified,"second_offset_sentinel"): run(r)
    def test_extra_writer_reasons_keep_rejection(self):
        for pid,tid,stamp,reason in (
            (4,99,3500,"extra_system_other_late_page_same"),
            (0,30,3500,"extra_zero_known_late_page_same"),
            (29,99,3500,"extra_foreign_other_late_page_same"),
            (20,31,3500,"known_writer_crossed_identity"),
            (20,30,3500,"first_writer_outside_window"),
            (29,99,500,"extra_foreign_other_during_page_same"),
        ):
            with self.subTest(reason=reason):
                r=fixture()
                event(r,16,stamp,{"FileKey":"0xabc","Offset":0,"IoSize":4096,"FileObject":50,
                                  "IssuingThreadId":tid},pid)
                with self.assertRaisesRegex(trace.trace.Unverified,reason): run(r)
    def test_wrong_time_or_provider(self):
        r=fixture()
        r[2].find("System/TimeCreated").set("SystemTime","2023-11-14T22:13:20.004000Z")
        with self.assertRaisesRegex(trace.trace.Unverified,"first_writer_outside_window"): run(r)
        r=fixture()
        r[2].find("System/Provider").set("Guid","{00000000-0000-0000-0000-000000000000}")
        with self.assertRaisesRegex(trace.trace.Unverified,"file_writer_closure_unverified"): run(r)
if __name__ == "__main__":
    unittest.main(verbosity=2)
