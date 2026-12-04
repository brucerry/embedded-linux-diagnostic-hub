import hashlib, plistlib, tempfile, unittest
from pathlib import Path
from types import SimpleNamespace as N
from threading import Event
from unittest.mock import patch
from collect_venue import ELEMENT
from browser_intake import intake, classify
class Intake(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup)
        self.folder=Path(t.name);self.a=b"inert previously zip-verified fixture"
        self.name="Diagnostic-Hub-macos-arm64.zip"
        self.s=N(url="http://127.0.0.1:8947/a/",host="127.0.0.1:8947",asset="/a/"+self.name,
                 completed=Event(),archive=N(name=self.name,size=len(self.a),sha=hashlib.sha256(self.a).hexdigest()))
        self.source="http://"+self.s.host+self.s.asset
        self.q=b"0083;12345678;Google Chrome for Testing;00000000-0000-0000-0000-000000000000"
        self.o=plistlib.dumps([self.source,self.s.url])
        self.written=self.a
        self.clicks=0
    def send(self,m,path,body=None):
        if (m,path)==("POST","/url"):
            self.assertEqual(body,{"url":self.s.url})
        elif path=="/url": return self.s.url
        elif path=="/elements": return [{ELEMENT:"one"}]
        elif path.endswith("/property/href"):return self.source
        elif path.endswith("/displayed"):return True
        elif path.endswith("/click"):
            self.clicks+=1
            (self.folder/self.name).write_bytes(self.written);self.s.completed.set()
        else: raise AssertionError((m,path))
    def run_once(self):
        return intake(self.send,self.s,self.folder,lambda _,key:self.q if key=="com.apple.quarantine" else self.o,time_limit=1)
    def test_preserves_boundary(self):
        x=self.run_once()
        self.assertEqual(x["originClass"],"exact-loopback");self.assertEqual(x["quarantineClass"],"browser-marked")
        self.assertEqual(self.clicks,1)
        for k in ("appLaunched","externalDownloadProven","gatekeeperQualified","releaseAcceptance"): self.assertIs(x[k],False)
    def test_missing_metadata_is_not_autofilled(self):
        self.q=self.o=None
        x=self.run_once()
        self.assertEqual(x["originClass"],"absent");self.assertEqual(x["quarantineClass"],"absent")
    def test_different_link_not_clicked(self):
        self.source="https://example.invalid"
        with self.assertRaises(ValueError): self.run_once()
        self.assertEqual(self.clicks,0)
    def test_changed_blob(self):
        self.written=b"z"*len(self.a)
        with self.assertRaises(ValueError): self.run_once()
    def test_disallows_extra_origins_and_wrong_chrome_agent(self):
        self.assertEqual(classify(self.q.replace(b"Chrome",b"Other"),plistlib.dumps([self.source,"https://example.invalid"]),self.s),
                         ("unexpected","unexpected"))

    def test_browser_transient_disappears_before_final_observation(self):
        original_send=self.send
        temporary=self.folder/"opaque-browser-temporary"
        def send(method,path,body=None):
            result=original_send(method,path,body)
            if path.endswith("/click"): temporary.write_bytes(b"temporary")
            return result
        self.send=send
        def settle(check,seconds,reason):
            self.assertFalse(check())
            temporary.unlink()
            self.assertTrue(check())
        with patch("browser_intake.wait_for",side_effect=settle):
            self.assertEqual(self.run_once()["archiveSHA256"],self.s.archive.sha)

    def test_persistent_extra_file_is_rejected_even_with_exact_target(self):
        original_send=self.send
        def send(method,path,body=None):
            result=original_send(method,path,body)
            if path.endswith("/click"): (self.folder/"unrelated").write_bytes(b"unrelated")
            return result
        self.send=send
        with self.assertRaisesRegex(ValueError,"^unexpected-private-download-persisted$"):
            self.run_once()

    def test_new_extra_entry_during_metadata_read_is_rejected(self):
        def inject(_,name):
            (self.folder/"surprise").touch()
            return None
        with self.assertRaisesRegex(ValueError,"^private-download-changed$"):
            intake(self.send,self.s,self.folder,inject,time_limit=1)
