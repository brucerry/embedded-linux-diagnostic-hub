import json
import os
import tempfile
from pathlib import Path
from types import SimpleNamespace
import unittest
from runtime_location import classify
from cleanup_shape import residual_root

class Runtime(unittest.TestCase):
    extracted="/tmp/hermetic/Diagnostic Hub.app"
    translocated="/private/var/folders/ab/1_c/T/AppTranslocation/12345678-abcd-0000-1234-abcdef000000/d/Diagnostic Hub.app"
    def test_shaped_and_readonly(self):
        row=classify(self.extracted,self.translocated,lambda _:SimpleNamespace(f_flag=os.ST_RDONLY))
        self.assertEqual(row,{"class":"translocation-shaped-path","filesystem":"read-only"})
        self.assertNotIn("12345678",json.dumps(row))
    def test_lookalike_is_not_translocation(self):
        look=self.translocated.replace("/T/","/other/")
        self.assertEqual(classify(self.extracted,look,lambda _:SimpleNamespace(f_flag=0)),
            {"class":"other-runtime-path","filesystem":"writable-mount"})
    def test_same_and_unavailable(self):
        def refuse(_):raise PermissionError
        self.assertEqual(classify(self.extracted,self.extracted,refuse),
            {"class":"extracted-path","filesystem":"unavailable"})
        self.assertEqual(classify(self.extracted,self.translocated.replace("/d/","/../"),
            lambda _:self.fail("invalid path read"))["class"],"unavailable")
    def test_residual_census_is_allowlisted_and_nofollow(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d).resolve()/"hub-local-archive-browser-control"
            root.mkdir(mode=0o700)
            (root/"downloads").mkdir()
            (root/".DS_Store").touch()
            (root/"private-name").symlink_to("/outside")
            self.assertEqual(residual_root(root),{"status":"observed","entryTypes":
                {"download-tree:directory":1,"finder-metadata:file":1,"other:symlink":1}})
            alias=root.with_name("hub-local-archive-browser-alias")
            alias.symlink_to(root,target_is_directory=True)
            self.assertEqual(residual_root(alias),{"status":"unavailable"})
            for i in range(33):(root/f"private-{i}").touch()
            self.assertEqual(residual_root(root),{"status":"too-many-entries"})
