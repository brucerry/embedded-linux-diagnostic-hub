import hashlib,os,tempfile,unittest,time
from pathlib import Path
from types import SimpleNamespace as N
from browser_intake import verified_file
from archive_expansion import ZIP
class Custody(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup)
        self.d=Path(t.name);self.f=self.d/ZIP;self.data=b'inert ZIP fixture';self.f.write_bytes(self.data)
        self.a=N(size=len(self.data),sha=hashlib.sha256(self.data).hexdigest())
    def verify(self, h=hashlib.file_digest):
        return verified_file(self.f,self.a,lambda *_:None,N(),self.d,h)
    def test_actual_inert_xattr_changes_ctime_not_bytes_or_mtime(self):
        if not hasattr(os,"setxattr"):self.skipTest("Linux fixture only")
        called=0
        def hash_file(fp,algorithm):
            nonlocal called
            called+=1
            b=hashlib.file_digest(fp,algorithm)
            if called==1:
                stat=self.f.stat();time.sleep(.002)
                os.setxattr(self.f,'user.hub_inert_fixture',b'diagnostic')
                new=self.f.stat()
                self.assertNotEqual(stat.st_ctime_ns,new.st_ctime_ns)
                self.assertEqual(stat.st_mtime_ns,new.st_mtime_ns)
            return b
        result=self.verify(hash_file)
        self.assertEqual((result[0],result[4],called),(self.a.sha,1,2))
    def test_reject_same_length_wrong_payload(self):
        self.f.write_bytes(b'x'*len(self.data))
        with self.assertRaisesRegex(ValueError,'^private-download-wrong-bytes$'):self.verify()
    def test_reject_changed_file_data_identity(self):
        def change(fp,a):
            self.f.write_bytes(b'x'*len(self.data))
            return hashlib.file_digest(fp,a)
        with self.assertRaisesRegex(ValueError,'^private-download-data-changed$'):self.verify(change)
