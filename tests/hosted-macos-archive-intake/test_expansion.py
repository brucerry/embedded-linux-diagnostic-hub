import tempfile, unittest
from pathlib import Path
from archive_expansion import APP, ZIP, classify_propagation, expansion_argv
q=b"0083;12345;Google Chrome for Testing;01234567-89ab-cdef-0123-456789abcdef"
class Marker(unittest.TestCase):
    def test_same_event_different_transform(self):
        self.assertEqual(classify_propagation(q,q.replace(b"0083",b"0183")),"browser-event-matches")
    def test_other_or_absent(self):
        self.assertEqual(classify_propagation(q,None),"absent")
        self.assertEqual(classify_propagation(q,b""),"present-other")
        self.assertEqual(classify_propagation(q,q.replace(b"01234567",b"01234568")),"present-other")
    def test_refuses_unverified_original(self):
        with self.assertRaises(ValueError): classify_propagation(None,q)
    def test_only_owned_zip_argument(self):
        with tempfile.TemporaryDirectory() as t:
            d=Path(t).resolve(); archive=d/ZIP; archive.touch()
            self.assertEqual(expansion_argv(d,archive)[-1],str(archive))
            with self.assertRaises(ValueError):expansion_argv(d,d/APP)
            (d/APP).mkdir()
            with self.assertRaises(ValueError):expansion_argv(d,archive)
    def test_refuses_symlink(self):
        with tempfile.TemporaryDirectory() as t:
            d=Path(t).resolve(); archive=d/ZIP; archive.symlink_to('/dev/null')
            with self.assertRaises(ValueError):expansion_argv(d,archive)
