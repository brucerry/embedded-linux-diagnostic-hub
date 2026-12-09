import unittest
from unittest.mock import patch
from pathlib import Path
from matched_elapsed import TARGET_NS
from matched_sample import compare_sample_age, sample_at_launch_age
from sample_stage import observe
import os

class Fixture:
    start=1_800_000_000_000
    def __init__(self, elapsed=8):
        self.base=1_000_000_000_000
        self.t=self.base+elapsed*10**9
        self.invoked=0
        self.after_valid=True
    def mono(self): return self.t
    def wall(self): return self.start*10**6+self.t-self.base
    def sleep(self, seconds): self.t+=round(seconds*10**9)
    def run(self, *args, **kwargs):
        self.invoked+=1
        p=Path(args[0][-1])
        p.write_text("Call graph:\n    100 Thread_100 DispatchQueue_1: com.apple.main-thread  (serial)\n"
                     "      + 100 NSApplicationMain  (in AppKit)\nTotal number\n")
        from types import SimpleNamespace
        return SimpleNamespace(returncode=0)
    def identity(self,_): return "exact-native-launch" if (not self.invoked or self.after_valid) else None
    def sample(self, folder, gate=lambda:"assessments enabled"):
        return sample_at_launch_age(observe,200,"exact-native-launch",folder,self.start,identity=self.identity,
                                    read_gate=gate,monotonic_ns=self.mono,wall_ns=self.wall,
                                    sleep=self.sleep,run=self.run)

class Integration(unittest.TestCase):
    def environment(self):
        return patch.dict(os.environ,{"RUNNER_ENVIRONMENT":"github-hosted","GITHUB_ACTIONS":"true",
                                       "RUNNER_OS":"macOS","RUNNER_ARCH":"ARM64"})
    def test_actual_sampler_path_two_different_preflight_ages(self):
        with self.environment(), self.make_temp() as d:
            first,second=Fixture(4),Fixture(60)
            a,b=first.sample(d),second.sample(d)
            self.assertEqual([first.invoked,second.invoked],[1,1])
            self.assertEqual(a["classes"],["appkit"])
            self.assertEqual(a["timing"]["launchElapsedNs"],TARGET_NS)
            self.assertEqual(compare_sample_age(a,b)["status"],"matched-time-diagnostic")
            self.assertEqual(list(Path(d).iterdir()),[])
    def test_dead_process_after_sampling_invalidates_receipt(self):
        with self.environment(), self.make_temp() as d:
            f=Fixture()
            f.after_valid=False
            self.assertEqual(f.sample(d),{"status":"identity-or-policy-unverified"})
    def test_gatekeeper_unchanged_required_and_no_sample_on_denial(self):
        with self.environment(), self.make_temp() as d:
            f=Fixture()
            self.assertEqual(f.sample(d,lambda:"assessments disabled"),{"status":"identity-or-policy-unverified"})
            self.assertEqual(f.invoked,0)
    def test_late_arm_refused_without_sampling(self):
        with self.environment(), self.make_temp() as d:
            f=Fixture(80)
            self.assertEqual(f.sample(d),{"status":"matched-sample-window-missed"})
            self.assertEqual(f.invoked,0)
    def test_comparison_refuses_unknown_invalid_or_mismatched_age(self):
        with self.environment(), self.make_temp() as d:
            a=Fixture().sample(d)
            for dt in (800_000_000,10_000_000_000):
                b={**a,"timing":{**a["timing"],"launchElapsedNs":TARGET_NS+dt}}
                self.assertEqual(compare_sample_age(a,b)["status"],"not-comparable")
            for b in (None,{"status":"main-thread-label-not-observed"}):
                self.assertEqual(compare_sample_age(a,b)["status"],"not-comparable")
    def test_unlabelled_sample_timed_without_inferring_a_main_thread(self):
        def unlabelled(*args,**kwargs):
            from types import SimpleNamespace
            p=Path(args[0][-1])
            p.write_text("Call graph:\n  100 Thread_12 private-name-never-emitted\n"
                         "   + 100 NSApplicationMain (in AppKit)\nTotal number\n")
            return SimpleNamespace(returncode=0)
        with self.environment(), self.make_temp() as d:
            f=Fixture()
            f.run=unlabelled
            u=f.sample(d)
            v=Fixture().sample(d)
        self.assertEqual(u["status"],"main-thread-label-not-observed")
        self.assertEqual(u["timing"]["launchElapsedNs"],TARGET_NS)
        self.assertEqual(u["sampleShape"],{"namedThreadHeadings":1,"recognizedMainHeadings":0,
                         "recognizedFrameLines":1,"allThreadFrameClasses":["appkit"],"mainInferred":False})
        report=compare_sample_age(u,v)
        self.assertEqual(report["status"],"not-comparable")
        self.assertTrue(report["collectionWindowMatched"])
        self.assertNotIn("private-name-never-emitted",str(u))
    def make_temp(self):
        from tempfile import TemporaryDirectory
        return TemporaryDirectory()
