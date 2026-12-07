import unittest
from pathlib import Path
from unittest.mock import patch
import argument_route_calibration as m

class TestRouteOrder(unittest.TestCase):
    def check_order(self, closed=True, positive=True):
        events=[]
        selection=dict(runtimeKind="appkit",sha256="a"*64,size=4096)
        root=Path("/private/fixture")
        download=Path("/private/download")
        class Pin:
            def __init__(self,*a):pass
            def __enter__(self):return self
            def __exit__(self,*a):events.append("Browser delivery completed")
        def fixture(_,chosen,expansion,post_download):
            events.append("browser intake")
            post_download(download,dict(quarantineEventLinked=True),chosen,lambda:"assessments enabled")
        def run(bundle,chosen,gate,r,browser):
            self.assertEqual(bundle,(download if browser else root)/m.APP)
            self.assertEqual(selection,chosen)
            events.append("browser arm" if browser else "pristine arm")
            return dict(route="browser-first" if browser else "pristine-build-control",
                        policyUnchanged=True,runtimeBytesMatched=True,normalQuitObserved=True,
                        ownedProcessesGone=closed if browser else True,
                        browserQuarantineVerified=browser,codeBodyObserved=False if browser else positive,
                        windowObserved=False if browser else positive,controlPayloadSHA256="a"*64)
        with patch.object(m,"allowed_private_root",return_value=True), patch.object(m,"PinnedZip",Pin), \
             patch.object(m,"browser_fixture",side_effect=fixture),patch.object(m,"approved_input",return_value=True), \
             patch.object(m,"classify_propagation",return_value="browser-event-matches"), \
             patch.object(m,"read_attr",return_value=b"fixture"),patch.object(m,"run_arm",side_effect=run), \
             patch("builtins.print"):
            if not closed or not positive:
                with self.assertRaises(ValueError):m.run_calibration(root,selection)
            else:
                r=m.run_calibration(root,selection)
                self.assertEqual(r["result"],"browser-marker-and-window-not-observed")
                self.assertFalse(r["firstOpenQualified"])
        return events
    def test_browser_finishes_before_pristine_control(self):
        self.assertEqual(self.check_order(),["browser intake","browser arm","Browser delivery completed","pristine arm"])
    def test_no_pristine_launch_if_first_arm_not_closed(self):
        self.assertNotIn("pristine arm",self.check_order(closed=False))
    def test_positive_control_must_actually_reach_code_and_window(self):
        self.assertIn("pristine arm",self.check_order(positive=False))
