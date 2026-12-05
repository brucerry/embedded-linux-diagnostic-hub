import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from sample_stage import classify,observe

sample=b"""Process: private-name [41]
Call graph:
    99 Thread_1 DispatchQueue_1: com.apple.main-thread (serial)
    + 99 ElectronMain (in Electron Framework) /private/not-published
    + 99 dyld4::prepare (in dyld)
    + 99 mach_msg2_trap (in libsystem_kernel.dylib)
    99 Thread_2
    + 99 node::Start (in Electron Framework)
Total number in stack (recursive counted multiple)
"""
class Sample(unittest.TestCase):
    def test_scoped(self):
        self.assertEqual(classify(sample),{"status":"main-thread-sample","classes":["loader","electron","wait"]})
    def test_no_main_or_duplicate(self):
        self.assertEqual(classify(sample.replace(b"com.apple.main-thread",b"worker"))["status"],"main-thread-label-not-observed")
        self.assertEqual(classify(sample.replace(b"Thread_2",b"Thread_2 com.apple.main-thread"))["status"],"main-thread-label-ambiguous")
    def test_shape_distinctions_emit_no_input(self):
        odd=sample.replace(b"Thread_1",b"DifferentHeader")
        self.assertEqual(classify(odd),{"status":"main-thread-heading-unrecognized","unattributedClasses":["node"]})
        self.assertEqual(classify(sample.replace(b"Thread_",b"Unknown_")),{"status":"thread-headings-unrecognized"})
        odd=sample.replace(b"(in ",b"[image ").replace(b"com.apple.main-thread",b"com.apple.main-thread PRIVATE")
        self.assertEqual(classify(odd),{"status":"main-thread-frames-unrecognized"})
    def test_bounded(self):
        self.assertEqual(classify(b"x"*600000),{"status":"unavailable"})
    def test_sampler_removes_private_output_and_validates_identity(self):
        def run(command,**kw):
            self.assertEqual(command[:5],("/usr/bin/sample","41","1","10","-file"))
            Path(command[-1]).write_bytes(sample)
            self.assertEqual(kw["timeout"],6)
            return subprocess.CompletedProcess(command,0)
        args=dict(read_gate=lambda:"assessments enabled",run=run)
        with tempfile.TemporaryDirectory() as t,patch.dict(os.environ,{"RUNNER_ENVIRONMENT":"github-hosted",
             "GITHUB_ACTIONS":"true","RUNNER_OS":"macOS","RUNNER_ARCH":"ARM64"}):
            self.assertEqual(observe(41,"good",t,identity=lambda _:"good",**args)["status"],"main-thread-sample")
            seq=iter(("good","reused"))
            self.assertEqual(observe(41,"good",t,identity=lambda _:next(seq),**args)["status"],"identity-or-policy-unverified")
            self.assertFalse(list(Path(t).iterdir()))
if __name__=="__main__":
    unittest.main()
