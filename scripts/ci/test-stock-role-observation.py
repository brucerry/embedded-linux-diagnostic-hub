"""Local source-only role observation controls; no product launch."""
import copy
import contextlib
import io
import json
import runpy
import unittest
from pathlib import Path

fixture = runpy.run_path(str(Path(__file__).with_name("observe-stock-appimage-pid1.py")))
verify = fixture["verify_role_observation"]
command_type = fixture["command_type"]
command_observation = fixture["command_observation"]


class RoleObservationControls(unittest.TestCase):
    def setUp(self):
        self.app = {"stage":"startup","roleObservation":{
            "appMetrics":[{"pid":3,"type":"Browser"},{"pid":4,"type":"Tab"},{"pid":5,"type":"Utility"}],
            "cdpTargets":{"page":1,"worker":1},"stockExecutableIdentity":"a"*64},
            "rows":[{"pid":3,"ppid":2,"startTicks":"123","role":"main"},
                    {"pid":4,"ppid":3,"startTicks":"124","role":"window-renderer"},
                    {"pid":5,"ppid":3,"startTicks":"125","role":"other-observed"},
                    {"pid":6,"ppid":3,"startTicks":"126","role":"other-observed"}]}
        self.app["rendererV8"] = {"usedSize":12,"totalSize":20}
        for row in self.app["rows"]:
            row["smaps"] = {"reason":None,"value":{"rssBytes":1}}
            row["maps"] = {"reason":"procfs-permission-denied","value":None}
        self.kernel = {"stage":"startup","rows":[
            {"pid":3,"parent":2,"startTicks":"123","zombie":False,"commandType":"no-type"},
            {"pid":4,"parent":3,"startTicks":"124","zombie":False,"commandType":"renderer"},
            {"pid":5,"parent":3,"startTicks":"125","zombie":False,"commandType":"utility"},
            {"pid":6,"parent":3,"startTicks":"126","zombie":False,"commandType":"zygote"}]}
        for row in self.kernel["rows"]:
            row["commandShape"]="nul-argv"
            row["executableIdentity"]="a"*64
    def test_join(self):
        rows = verify(self.app,self.kernel)
        self.assertEqual([r["classification"] for r in rows],["main","renderer","utility","unconfirmed"])
        self.assertTrue(all(r["isolateCoverage"] == "unproven" and r["forcedApplicability"] == "unproven" for r in rows))
    def test_availability_not_qualification(self):
        rows = verify(self.app,self.kernel)
        self.assertEqual(rows[1]["availability"],{"smaps":"observed","maps":"unavailable","managed":"current-window-v8-heap-only"})
        self.assertEqual(rows[2]["availability"]["managed"],"unavailable")
        self.assertTrue(all(r["loaderQualification"] is False for r in rows))
        self.app["rows"][2]["maps"]["reason"] = "unknown"
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)
    def test_unknown_not_promoted(self):
        self.app["roleObservation"]["appMetrics"][2]["type"] = "unknown"
        self.assertEqual(verify(self.app,self.kernel)[2]["classification"],"unconfirmed")
    def test_unavailable_not_promoted(self):
        self.kernel["rows"][2]["commandType"] = "unavailable"
        self.assertEqual(verify(self.app,self.kernel)[2]["classification"],"unconfirmed")
    def test_stale(self):
        self.kernel["rows"][2]["startTicks"] = "999"
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)
    def test_wrong_pid(self):
        self.app["roleObservation"]["appMetrics"][2]["pid"] = 77
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)
    def test_zombie(self):
        self.kernel["rows"][2]["zombie"] = True
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)
    def test_wrong_role(self):
        self.kernel["rows"][2]["commandType"] = "renderer"
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)
    def test_bad_type(self):
        self.app["roleObservation"]["appMetrics"][2]["type"] = "injected-value"
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)
    def test_duplicate(self):
        self.app["roleObservation"]["appMetrics"].append(copy.deepcopy(self.app["roleObservation"]["appMetrics"][2]))
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)
    def test_target_inventory_is_not_isolate_inventory(self):
        self.app["roleObservation"]["cdpTargets"] = None
        rows = verify(self.app,self.kernel)
        self.assertTrue(all(r["isolateCoverage"] == "unproven" for r in rows))
    def test_classification_no_raw_values(self):
        self.assertEqual(command_type(b"program\0--type=utility\0private argument\0"),"utility")
        self.assertEqual(command_type(b"program\0--type=not-approved\0"),"unknown")
        self.assertEqual(command_type(b"program\0--type=utility\0--type=renderer\0"),"unknown")
        self.assertEqual(command_type(b"program"),"unknown")
    def test_failure_trace_is_bounded_and_specific(self):
        self.kernel["rows"][2]["commandType"] = "renderer"
        out = io.StringIO()
        try:
            verify(self.app,self.kernel)
            self.fail("Expected mismatch")
        except AssertionError as exc:
            with contextlib.redirect_stderr(out):
                fixture["report_failure"](exc)
        data = json.loads(out.getvalue().split("=",1)[1])
        self.assertEqual(data, {"phase":"role-other-type","stage":"startup",
                              "role":"other-observed","appType":"Utility",
                              "procType":"renderer","commandShape":"none","kind":"AssertionError"})
        # Untrusted strings, identifiers and arbitrary exceptions cannot appear.
        fixture["mark"]("untrusted-phase", "/secret-path", "some-secret",
                        {"private":"secret"}, "private-command")
        out = io.StringIO()
        with contextlib.redirect_stderr(out):
            fixture["report_failure"](ValueError("secret-message"))
        self.assertNotIn("secret", out.getvalue())
        self.assertNotIn("private", out.getvalue())
    def test_missing_required_role_count_trace(self):
        self.app["rows"][1]["role"] = "other-observed"
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)
        self.assertEqual(fixture["TRACE"]["phase"],"role-required-count")
    def test_role_stage_order_trace(self):
        self.kernel["stage"] = "retired"
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)
        self.assertEqual(fixture["TRACE"]["phase"],"role-stage-order")
    def test_complete_synthetic_order_and_receipt_bound(self):
        requests = fixture["REQUESTS"]
        selected = fixture["ROLE_STAGES"]
        inventory = []
        checkpoints = []
        for stage in requests:
            app = copy.deepcopy(self.app)
            kernel = copy.deepcopy(self.kernel)
            app["stage"] = kernel["stage"] = stage
            if stage not in selected: app["roleObservation"] = None
            inventory.append(verify(app,kernel))
            checkpoints.append(kernel)
        self.assertEqual(len(inventory),11)
        self.assertEqual(sum(bool(v) for v in inventory),6)
        self.assertLess(len(json.dumps({"checkpoints":checkpoints,"roleInventory":inventory},separators=(",",":")).encode()),256*1024)
    def test_exact_flattened_stock_title(self):
        exe=b"/owned stock path/Diagnostic Hub"
        self.assertEqual(command_observation(exe+b" --type=renderer --other\0",exe),("renderer","flattened-title"))
        self.assertEqual(command_observation(exe+b" --type=renderer --other\0\0\0",exe),("renderer","flattened-title"))
        self.kernel["rows"][1]["commandShape"]="flattened-title"
        rows=verify(self.app,self.kernel)
        self.assertEqual(rows[1]["classification"],"renderer")
        self.assertTrue(rows[1]["stockExecutableMatch"])
        self.assertTrue(all(row["forcedApplicability"] == "unproven" for row in rows))
    def test_flattened_requires_specific_stock_executable(self):
        self.kernel["rows"][1]["commandShape"]="flattened-title"
        self.kernel["rows"][1]["executableIdentity"]="b"*64
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)
        self.assertEqual(fixture["TRACE"]["phase"],"role-title-executable-binding")
        self.kernel["rows"][1]["executableIdentity"]=None
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)
    def test_flattened_forged_prefix_and_whitespace(self):
        exe=b"/owned stock path/Diagnostic Hub"
        for raw in [b"/forged --type=renderer\0",exe+b"x --type=renderer\0",exe+b" --foo=--type=renderer\0"]:
            self.assertNotEqual(command_observation(raw,exe)[0],"renderer")
        self.assertEqual(command_observation(exe+b" --type=renderer\0"),("unknown","flattened-unbound"))
        for raw in [exe+b"  --type=renderer\0",exe+b"\t--type=renderer\0",exe+b" --foo=x --type=renderer\0",
                    exe+b" --type=renderer --type=gpu-process\0",exe+b" --type renderer\0",exe+b" --type=rendererx\0",
                    exe+b" --type=renderer --type=renderer\0"]:
            self.assertEqual(command_observation(raw,exe),("unknown","malformed"))
    def test_normal_nul_no_type_and_malformed_refused(self):
        exe=b"/owned/Diagnostic Hub"
        self.assertEqual(command_observation(exe+b"\0--type=renderer\0",exe),("renderer","nul-argv"))
        self.assertEqual(command_observation(exe+b" --unrelated\0",exe),("no-type","flattened-no-type"))
        self.assertEqual(command_observation(exe+b"\0--other\0",exe),("no-type","nul-argv-no-type"))
        for raw in [exe+b"\0--type\0renderer\0",exe+b"\0--type=renderer\0--type=renderer\0",
                    exe+b"\0--type=renderer\0--type=gpu-process\0"]:
            self.assertEqual(command_observation(raw,exe),("unknown","malformed"))
        self.kernel["rows"][1].update(commandType="no-type",commandShape="flattened-no-type")
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)
        self.kernel["rows"][1].update(commandType="unavailable",commandShape="unavailable",executableIdentity=None)
        self.assertEqual(verify(self.app,self.kernel)[1]["classification"],"unconfirmed")
    def test_duplicate_kernel_pid(self):
        self.kernel["rows"].append(copy.deepcopy(self.kernel["rows"][2]))
        with self.assertRaises(AssertionError): verify(self.app,self.kernel)

if __name__ == "__main__":
    unittest.main()
