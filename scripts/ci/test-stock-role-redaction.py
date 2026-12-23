"""Synthetic checks for approved redaction, never read actual diagnostic roles."""
import copy
import hashlib
import json
from pathlib import Path
import runpy
import tempfile
import unittest
import os

loc=Path(__file__).parent
fixture=runpy.run_path(str(loc/"test-stock-role-observation.py"))
redact=runpy.run_path(str(loc/"redact-stock-role-availability.py"))
summary=redact["summarize"]
source=redact["SOURCE"]
expected={"commit":"a"*40,"tree":"b"*40,"runId":"1","runAttempt":"1","archiveSHA256":"c"*64}
def raw(obj): return json.dumps(obj,separators=(",",":")).encode()
def from_fixture():
    control=fixture["RoleObservationControls"]()
    control.setUp()
    app=[]; kernel=[]; roles=[]
    for stage in source["REQUESTS"]:
        a,k=copy.deepcopy(control.app),copy.deepcopy(control.kernel)
        a["stage"]=k["stage"]=stage
        if stage not in source["ROLE_STAGES"]: a["roleObservation"]=None
        app.append(a);kernel.append(k);roles.append(source["verify_role_observation"](a,k))
    audit={"schemaVersion":1,"kind":"stock-linux-observed-census","status":"diagnostic-only","exactScope":"stock-AppImage-role-observation-diagnostic","mode":"normal",
           "releaseAcceptance":False,"wholeGroupVerified":False,"loaderQualified":False,"forcedGC":False,"forcedQualification":False,"roleQualification":False,"isolateCoverage":"unproven",
           "workloadIdentity":"PRIVATE","ssh":{},"export":{},"captureInput":{},"loader":{},"profileToken":"PRIVATE","diagnostic":{},
           "source":{"version":"0.6.0",**{k:expected[k] for k in ("commit","tree","runId","runAttempt")}},
           "package":{"name":"Diagnostic-Hub-linux-x64.AppImage","bytes":100,"sha256":expected["archiveSHA256"]},
           "runtime":{"sandbox":True,"packageApp":True},"retirement":{"knownRetired":True},"checkpointCoverage":app}
    receipt={"schema":"stock-appimage-private-pid1-mixed/v1","mode":"normal","source":expected["commit"],"tree":expected["tree"],"archiveSHA256":expected["archiveSHA256"],
             "namespace":[1,2],"outerNamespace":[1,3],"worker":2,"workerExit":0,"adoptedWaits":[],"captureCensusSHA256":hashlib.sha256(raw(audit)).hexdigest(),
             "checkpoints":kernel,"roleInventory":roles,"roleQualification":False,"selfOnlyBeforeExit":True,"wholeNamespaceCensus":True,"releaseAcceptance":False}
    return audit,receipt
class Tests(unittest.TestCase):
    def test_redact(self):
        a,r=from_fixture()
        b=summary(raw(a),raw(r),expected)
        self.assertNotIn(b"PRIVATE", b)
        for value in (b'"pid"',b'"startTicks"',b'"rssBytes"',b'"namespace"',b'"profileToken"'):
            self.assertNotIn(value,b)
        s=json.loads(b)
        self.assertEqual(len(s["stages"]),6)
        self.assertTrue(all(x["total"]==4 and sum(g["count"] for g in x["groups"])==4 for x in s["stages"]))
        self.assertIs(s["releaseAcceptance"],False)
    def test_refusals(self):
        for key,value in [("workerExit",False),("roleQualification",True),("releaseAcceptance",True),("captureCensusSHA256","d"*64),("extra","PRIVATE")]:
            a,r=from_fixture();r[key]=value
            with self.assertRaises((AssertionError,ValueError,KeyError)): summary(raw(a),raw(r),expected)
        a,r=from_fixture();r["roleInventory"][0][0]["appType"]="PRIVATE"
        with self.assertRaises((AssertionError,ValueError)): summary(raw(a),raw(r),expected)
        a,r=from_fixture();r["checkpoints"][0]["stage"]="PRIVATE"
        with self.assertRaises((AssertionError,ValueError)): summary(raw(a),raw(r),expected)
    def test_custody(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d);f=p/"fixture";f.write_bytes(b"data");f.chmod(0o600)
            self.assertEqual(redact["read_leaf"](p,"fixture",4),b"data")
            with self.assertRaises(ValueError): redact["read_leaf"](p,"fixture",3)
            (p/"link").symlink_to(f)
            with self.assertRaises(OSError): redact["read_leaf"](p,"link",4)
            os.link(f,p/"hardlink")
            with self.assertRaises(ValueError): redact["read_leaf"](p,"fixture",4)
if __name__=="__main__": unittest.main()
