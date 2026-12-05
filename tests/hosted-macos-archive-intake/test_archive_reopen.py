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


class NativeMetadataRecheck(unittest.TestCase):
    def make(self, root):
        import hashlib
        from same_job_delivery import PinnedZip
        root=root.resolve(strict=True)
        f=root/"Diagnostic-Hub-macos-arm64.zip"
        raw=b"PK"+bytes([3,4])+b"inert-test"
        f.write_bytes(raw)
        return f,PinnedZip(root,f,"arm64",hashlib.sha256(raw).hexdigest(),len(raw))

    def test_ctime_only_rehash_once_and_require_markers(self):
        import os,time
        with tempfile.TemporaryDirectory() as d:
            f,p=self.make(Path(d))
            with p:
                orig=f.stat()
                time.sleep(.02)
                os.utime(f,ns=(orig.st_atime_ns,orig.st_mtime_ns))
                checked=[]
                p.recheck_native_metadata(lambda:checked.append(True))
                self.assertEqual(len(checked),2)
                self.assertTrue(p.native_metadata_rechecked)
                p.require_unchanged()
                time.sleep(.02)
                os.utime(f,ns=(orig.st_atime_ns,orig.st_mtime_ns))
                with self.assertRaisesRegex(ValueError,"^native-archive-metadata-unsettled$"):
                    p.recheck_native_metadata(lambda:None)

    def test_same_size_content_and_reset_mtime_still_refused(self):
        import os
        with tempfile.TemporaryDirectory() as d:
            f,p=self.make(Path(d))
            with p:
                orig=f.stat()
                raw=f.read_bytes()
                f.write_bytes(raw[:-1]+b"x")
                os.utime(f,ns=(orig.st_atime_ns,orig.st_mtime_ns))
                with self.assertRaisesRegex(ValueError,"^native-archive-digest-changed$"):
                    p.recheck_native_metadata(lambda:None)

    def test_replaced_file_never_rehashed_as_same_zip(self):
        with tempfile.TemporaryDirectory() as d:
            f,p=self.make(Path(d))
            with p:
                raw=f.read_bytes()
                f.rename(f.with_suffix(".away"))
                f.write_bytes(raw)
                with self.assertRaisesRegex(ValueError,"^native-archive-data-changed$"):
                    p.recheck_native_metadata(lambda:None)


    def test_fixture_accepts_alias_only_after_canonicalizing(self):
        with tempfile.TemporaryDirectory() as d:
            parent=Path(d).resolve()
            actual=parent/"actual"; actual.mkdir()
            alias=parent/"alias"; alias.symlink_to(actual,target_is_directory=True)
            f,p=self.make(alias)
            with p:
                self.assertEqual(f.parent,actual)
                p.require_unchanged()

    def test_member_scan_rechecks_exact_bytes_before_handoff(self):
        from collect_archive import revalidate_member_scan
        with tempfile.TemporaryDirectory() as d:
            f,p=self.make(Path(d))
            with p:
                orig=f.stat()
                time.sleep(.02)
                os.utime(f,ns=(orig.st_atime_ns,orig.st_mtime_ns))
                revalidate_member_scan(p,lambda:None)
                self.assertTrue(p.native_metadata_rechecked)
                p.require_unchanged()

    def test_member_scan_refuses_marker_change_and_digest_change(self):
        from collect_archive import revalidate_member_scan
        with tempfile.TemporaryDirectory() as d:
            f,p=self.make(Path(d))
            with p:
                def changed():
                    raise ValueError("marker-changed")
                with self.assertRaisesRegex(ValueError,"^marker-changed$"):
                    revalidate_member_scan(p,changed)
                orig=f.stat()
                raw=f.read_bytes()
                f.write_bytes(raw[:-1]+b"x")
                os.utime(f,ns=(orig.st_atime_ns,orig.st_mtime_ns))
                with self.assertRaisesRegex(ValueError,"^native-archive-digest-changed$"):
                    revalidate_member_scan(p,lambda:None)
