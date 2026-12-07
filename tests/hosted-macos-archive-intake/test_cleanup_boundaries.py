import io
from pathlib import Path
import subprocess
import tempfile
import unittest
import collect_venue as v
from collect_archive import finalization_code, observe_cleanup, retire_driver

class FailCleanup:
    def __enter__(self): return self
    def __exit__(self,*_): raise PermissionError("/private")
class RefuseToExit:
    def poll(self): return None
    def terminate(self): pass
    def kill(self): pass
    def wait(self,timeout): raise subprocess.TimeoutExpired("/private",timeout)

class Boundaries(unittest.TestCase):
    def setUp(self):v.set_phase("helper-diagnostic-finalization")
    def test_actual_owned_driver_and_directory(self):
        with observe_cleanup(io.StringIO(),"helper-archive-cleanup") as archive:
            with observe_cleanup(tempfile.TemporaryDirectory(),"helper-directory-cleanup") as d:
                p=Path(d)
                (p/"receipt.txt").write_text("fixture")
                proc=subprocess.Popen(("/bin/sleep","30"))
                try:
                    v.set_phase("helper-driver-cleanup")
                    retire_driver(proc)
                    self.assertIsNotNone(proc.poll())
                finally:
                    if proc.poll() is None:proc.kill();proc.wait()
                self.assertTrue(p.is_dir())
            self.assertFalse(p.exists())
            self.assertEqual(v.phase,"helper-directory-cleanup")
        self.assertTrue(archive.closed)
        self.assertEqual(v.phase,"helper-archive-cleanup")
    def test_directory_error_is_not_relabelled_by_outer_close(self):
        with self.assertRaises(PermissionError) as caught:
            with observe_cleanup(io.StringIO(),"helper-archive-cleanup"):
                with observe_cleanup(FailCleanup(),"helper-directory-cleanup"):pass
        self.assertEqual(v.phase,"helper-directory-cleanup")
        self.assertEqual(finalization_code(caught.exception),"native-finalization-permission")
    def test_driver_timeout_survives_outer_cleanup(self):
        with self.assertRaises(subprocess.TimeoutExpired) as caught:
            with observe_cleanup(io.StringIO(),"helper-archive-cleanup"):
                with observe_cleanup(tempfile.TemporaryDirectory(),"helper-directory-cleanup"):
                    v.set_phase("helper-driver-cleanup")
                    retire_driver(RefuseToExit())
        self.assertEqual(v.phase,"helper-driver-cleanup")
        self.assertEqual(finalization_code(caught.exception),"native-finalization-timeout")
    def test_stock_phase_untouched(self):
        v.set_phase("stock-first-open")
        with self.assertRaises(PermissionError):
            with observe_cleanup(FailCleanup(),"helper-directory-cleanup"):pass
        self.assertEqual(v.phase,"stock-first-open")
if __name__=="__main__":
    unittest.main()
