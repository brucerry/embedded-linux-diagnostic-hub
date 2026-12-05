import io
from pathlib import Path
import subprocess
import unittest
from finder_passive import observe_finder
class Reader:
    def __init__(self,r=b'READY\n',output=b'{"outcome":"open-unresolved"}'):
        self.stdout=io.BytesIO(r);self.output=output;self.returncode=None
    def __enter__(self):return self
    def __exit__(self,*_):pass
    def communicate(self,**_):self.returncode=0;return self.output,None
    def poll(self):return self.returncode
    def kill(self):self.returncode=-9
    def wait(self,**_):return self.returncode

class Tests(unittest.TestCase):
    def trial(self,reader,invoke,ready=True):
        def request(argv,**kw):
            self.assertEqual(argv[0],'/usr/bin/osascript')
            self.assertIn('tell application "Finder" to open testApp',argv[2])
            self.assertEqual(argv[-1],'/owned/Hub Witness Control.app')
            self.assertEqual(reader.stdout.tell(),6)
            return invoke(**kw)
        return observe_finder(Path('/owned/witness'),Path('/owned/Hub Witness Control.app'),
                              popen=lambda *_a,**_k:reader,run=request,ready=lambda _:ready)
    def test_one_ordinary_finder_request(self):
        n=[]
        result=self.trial(Reader(),lambda **k:(n.append(1),subprocess.CompletedProcess([],0))[1])
        self.assertEqual(result,({"outcome":"open-unresolved"},True))
        self.assertEqual(n,[1])
    def test_no_request_without_ready(self):
        for r,ready in ((b'not-ok',True),(b'READY\n',False)):
            with self.assertRaisesRegex(ValueError,'not-ready'):
                self.trial(Reader(r),lambda **_:self.fail('must not dispatch'),ready)
    def test_timeout_keeps_passive_identity_for_cleanup(self):
        def timeout(**_):raise subprocess.TimeoutExpired('Finder',8)
        self.assertEqual(self.trial(Reader(),timeout),({"outcome":"open-unresolved"},False))
    def test_reject_malformed_receipt(self):
        for value in (b'[]',b'{}',b' '*8193):
            with self.assertRaisesRegex(ValueError,'observer-response'):
                self.trial(Reader(output=value),lambda **_:subprocess.CompletedProcess([],0))
