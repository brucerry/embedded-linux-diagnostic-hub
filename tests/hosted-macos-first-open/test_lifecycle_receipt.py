import tempfile,unittest
from pathlib import Path
from lifecycle_receipt import stages,PHASES,PAYLOAD

class Markers(unittest.TestCase):
    def test_valid_pid_and_results(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d).resolve()
            for phase in PHASES:
                f=p/f"launch-77-{phase}";f.write_bytes(PAYLOAD);f.chmod(0o600)
            self.assertEqual(stages(p,77),list(PHASES)); self.assertEqual(stages(p,78),[])
    def test_bad_marker_and_symlink(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d).resolve(); f=p/"launch-77-body"; f.write_bytes(b"not the marker")
            with self.assertRaises(ValueError):stages(p,77)
            f.unlink();f.symlink_to("/dev/null")
            with self.assertRaises(OSError):stages(p,77)
            with self.assertRaises(ValueError):stages(p,True)
