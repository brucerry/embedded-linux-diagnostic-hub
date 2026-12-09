import unittest
from matched_elapsed import Clock, expected_sample_start, read_clock, receipt

class Diagnostic(unittest.TestCase):
    def setUp(self):
        self.c=Clock(1_000_000_000_000, 1_800_000_008_000_000_000, 5_000_000)
        self.l=1_800_000_000_000
        self.t=Clock(self.c.mono_ns+60_000_000_000,self.c.wall_ns+60_000_000_000,5_000_000)
        self.params=dict(launch_ms=self.l,baseline=self.c,check=self.t,
            actual_start_ns=self.c.mono_ns+67_000_000_000,identity_before=True,
            identity_after=True,policy_before="assessments enabled",policy_after="assessments enabled")
    def test_same_launch_elapsed_despite_different_untouched_and_download_probe_latency(self):
        first=receipt(**self.params)
        late=Clock(self.c.mono_ns+40_000_000_000,self.c.wall_ns+40_000_000_000,5_000_000)
        self.assertEqual(first,receipt(**{**self.params,"baseline":late}))
        self.assertEqual(first["launchElapsedNs"],75_000_000_000)
        self.assertFalse(first["releaseAcceptance"])
    def test_pending_earlier_or_later_does_not_count(self):
        for delta in (-250_000_000,2_000_000_000):
            p={**self.params,"actual_start_ns":self.params["actual_start_ns"]+delta}
            with self.assertRaisesRegex(ValueError,"outside-window"):
                receipt(**p)
    def test_rejects_unknown_process_or_policy_at_either_edge(self):
        for field,value in (("identity_before",False),("identity_after",None),
            ("policy_before","assessments disabled"),("policy_after",None)):
            with self.assertRaises(ValueError):
                receipt(**{**self.params,field:value})
    def test_rejects_clock_skew_and_malformed_launch_epoch(self):
        rolled=Clock(self.t.mono_ns,self.t.wall_ns-1_000_000_000,0)
        with self.assertRaisesRegex(ValueError,"clock-discontinuity"):
            expected_sample_start(self.l,self.c,rolled)
        with self.assertRaisesRegex(ValueError,"launch-epoch-invalid"):
            expected_sample_start(True,self.c,self.t)
    def test_rejects_unbounded_clock_read(self):
        ticks=iter((1,25_000_001))
        with self.assertRaisesRegex(ValueError,"clock-width"):
            read_clock(lambda: next(ticks),lambda: 100)
