import hashlib,os,tempfile,time,unittest
from pathlib import Path
from unittest.mock import patch
from collect_archive import reopen_download
from archive_expansion import ZIP
from same_job_delivery import PinnedZip
class ArchiveReopen(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup)
        self.d=Path(t.name).resolve();self.f=self.d/ZIP
        self.data=b'PK\x03\x04inert fixture'
        self.f.write_bytes(self.data);self.sha=hashlib.sha256(self.data).hexdigest()
        self.expect=dict(sha256=self.sha,size=len(self.data))
    def run_pin(self,fn=PinnedZip):
        return reopen_download(self.d,self.f,self.expect,None,None,lambda *_:None,fn)
    def test_exact_real_file_matches(self):
        with self.run_pin() as f:self.assertEqual(f.sha,self.sha)
    def test_ctime_only_reopen_rehashes(self):
        if not hasattr(os,"setxattr"):self.skipTest("Linux real metadata fixture")
        old=hashlib.file_digest
        samples=[]
        def mutate(fp,alg):
            value=old(fp,alg)
            samples.append(value.hexdigest())
            if len(samples)==1:
                time.sleep(.002)
                os.setxattr(self.f,"user.hub_inert_fixture",b"1")
            return value
        with patch("same_job_delivery.hashlib.file_digest",side_effect=mutate):
            with self.run_pin() as f:self.assertEqual(f.sha,self.sha)
        self.assertEqual(samples,[self.sha,self.sha])
    def test_wrong_bytes_never_retried(self):
        self.f.write_bytes(self.data[:-1]+b'x')
        attempts=[]
        def wrap(*a):
            attempts.append(1)
            return PinnedZip(*a)
        with self.assertRaisesRegex(ValueError,"^archive-pin-digest$"):self.run_pin(wrap)
        self.assertEqual(attempts,[1])
    def test_changed_data_identity_never_retried(self):
        def changed(*_):
            self.f.write_bytes(self.data+b"x")
            raise ValueError("archive-pin-identity-changed")
        with self.assertRaisesRegex(ValueError,"^archive-reopen-data-identity$"):self.run_pin(changed)
    def test_stable_refusal_limits(self):
        with self.assertRaisesRegex(ValueError,"^archive-pin-identity-unsettled$"):
            self.run_pin(lambda *_: (_ for _ in ()).throw(ValueError("archive-pin-identity-changed")))
        with self.assertRaisesRegex(ValueError,"^archive-reopen-denied$"):
            self.run_pin(lambda *_: (_ for _ in ()).throw(PermissionError("local detail must not escape")))
