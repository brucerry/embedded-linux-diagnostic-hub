import errno
import io
import unittest
from unittest.mock import patch
import collect_venue as venue
import collect_archive
from cleanup_shape import project

class Cleanup:
    def __enter__(self):return "/private/owned"
    def __exit__(self,*_):raise OSError(errno.EBUSY,"private details","/private/owned/downloads/.app")

class Shape(unittest.TestCase):
    def test_bounded_categories_only(self):
        self.assertEqual(project(OSError(errno.ENOTEMPTY,"secret","/private/owned/downloads/a"),"/private/owned"),
                         {"errnoClass":"not-empty","locationClass":"download-tree"})
        self.assertEqual(project(OSError(errno.EBUSY,"secret","/private/owned/profile/a"),"/private/owned")["locationClass"],"browser-profile")
    def test_relative_does_not_invent_custody(self):
        self.assertEqual(project(OSError(errno.EBUSY,"x","entry"),"/private/owned")["locationClass"],"relative-entry-unattributable")
        self.assertEqual(project(OSError(errno.EBUSY,"x","/private/owned/../elsewhere"),"/private/owned")["locationClass"],"unavailable")
        self.assertEqual(project(OSError(errno.EBUSY,"x","/private/owned-lookalike"),"/private/owned")["locationClass"],"outside-owned-tree")
    def test_original_error_kept_and_shape_survives_outer_close(self):
        venue.set_phase("helper-diagnostic-finalization")
        with patch.object(collect_archive,"cleanup_diagnostic",None):
            with self.assertRaises(OSError):
                with collect_archive.observe_cleanup(io.StringIO(),"helper-archive-cleanup"):
                    with collect_archive.observe_cleanup(Cleanup(),"helper-directory-cleanup"):pass
            self.assertEqual(venue.phase,"helper-directory-cleanup")
            self.assertEqual(collect_archive.cleanup_diagnostic,{"errnoClass":"busy","locationClass":"download-tree"})
    def test_stock_path_does_not_publish(self):
        venue.set_phase("stock-first-open")
        with patch.object(collect_archive,"cleanup_diagnostic",None):
            with self.assertRaises(OSError):
                with collect_archive.observe_cleanup(Cleanup(),"helper-directory-cleanup"):pass
            self.assertIsNone(collect_archive.cleanup_diagnostic)
if __name__=="__main__":
    unittest.main()
