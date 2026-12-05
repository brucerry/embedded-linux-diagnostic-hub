import os,tempfile,time,unittest
from pathlib import Path
from collect_archive import expansion_state
from archive_expansion import APP,ZIP
class ExpansionState(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup)
        self.d=Path(t.name).resolve()
        self.a=self.d/ZIP;self.a.touch()
        self.b=self.d/APP;self.b.mkdir()
        self.start=self.b.lstat()
    def state(self,based=None):
        return expansion_state(self.b,based or self.start,self.d,self.a)
    def test_expected_stable_state(self):
        self.assertEqual(self.state(),'stable')
    def test_extra_is_distinct_and_can_settle(self):
        extra=self.d/'inert-fixture'
        extra.touch()
        self.assertEqual(self.state(),'expanded-download-directory-extra')
        extra.unlink()
        self.assertEqual(self.state(),'stable')
    def test_changed_root_metadata_is_not_credited(self):
        os.utime(self.b,ns=(self.start.st_atime_ns,self.start.st_mtime_ns+10_000_000))
        self.assertEqual(self.state(),'expanded-root-metadata-moving')
        self.assertEqual(self.state(self.b.lstat()),'stable')
    def test_replaced_bundle_and_removed_zip_fail_closed(self):
        (self.d/APP).rename(self.d/'old')
        self.b.mkdir()
        with self.assertRaisesRegex(ValueError,'^expanded-bundle-replaced$'): self.state()
        self.a.unlink()
        with self.assertRaisesRegex(ValueError,'^expanded-files-missing$'): self.state(self.b.lstat())
