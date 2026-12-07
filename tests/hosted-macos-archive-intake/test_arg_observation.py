import subprocess
import unittest
from types import SimpleNamespace as Reply
from arg_observation import classify_owned_command as classify, observe_owned_argument as observe
IMAGE="/private/run/Diagnostic Hub.app/Contents/MacOS/Diagnostic Hub"
ROOT="/private/fixture/hub-mac-startup-"+32*"a"
ARG="--hub-mac-startup-witness="+ROOT
def show(s):return (s+"\n").encode()
class WitnessTest(unittest.TestCase):
    def test_exact_flag(self):self.assertEqual(classify(show(IMAGE+" "+ARG),IMAGE,ROOT),"argument-observed")
    def test_missing_is_inconclusive(self):
        for suffix in (""," --unrelated"):
            self.assertEqual(classify(show(IMAGE+suffix),IMAGE,ROOT),"argument-not-visible")
    def test_wrong_or_duplicated_flag(self):
        for suffix in (" "+ARG+"x"," "+ARG+" "+ARG):
            self.assertEqual(classify(show(IMAGE+suffix),IMAGE,ROOT),"argument-unavailable")
    def test_truncated_or_foreign_process(self):
        for raw in (show(IMAGE[:-2]+" "+ARG),b"\xff\n",show(IMAGE)+"\n".encode(),show(IMAGE).rstrip(),b"a"*4096+b"\n"):
            self.assertEqual(classify(raw,IMAGE,ROOT),"argument-unavailable")
    def test_identity_brackets_actual_selected_probe(self):
        events=[]
        def identity(pid):events.append(pid); return "verified"
        def invoke(argv,**kwargs):
            self.assertEqual(argv,("/bin/ps","-ww","-p","12","-o","command="))
            self.assertEqual(events,[12]);events.append("command")
            return Reply(stdout=show(IMAGE+" "+ARG),stderr=b"")
        self.assertEqual(observe(12,IMAGE,ROOT,identity,"verified",invoke),"argument-observed")
        self.assertEqual(events,[12,"command",12])
    def test_identity_change_and_failed_reads_refuse(self):
        samples=iter(["verified","different"])
        self.assertEqual(observe(12,IMAGE,ROOT,lambda _:next(samples),"verified",lambda *a,**k:Reply(stdout=show(IMAGE+" "+ARG),stderr=b"")),"argument-unavailable")
        def timeout(*a,**k):raise subprocess.TimeoutExpired("ps",3)
        self.assertEqual(observe(12,IMAGE,ROOT,lambda _:"verified","verified",timeout),"argument-unavailable")
