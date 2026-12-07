import hashlib
import plistlib
import tempfile
import unittest
from pathlib import Path
from electron_quarantine_control import (APP, KEY, NAME, approved_input, launch_identity)

class Control(unittest.TestCase):
    def test_exact_intake(self):
        selection={"sha256":"a"*64,"size":500}
        row={"originClass":"exact-loopback","quarantineClass":"browser-marked",
             "archiveSHA256":selection["sha256"],"bytes":500}
        self.assertTrue(approved_input(row,selection))
        for k,v in (("originClass","absent"),("quarantineClass","absent"),("bytes",499)):
            self.assertFalse(approved_input({**row,k:v},selection))

    def test_launch_validates_exact_relocated_control_bytes(self):
        with tempfile.TemporaryDirectory() as d:
            bundle=Path(d).resolve()/APP; c=bundle/"Contents";image=c/"MacOS"/NAME
            image.parent.mkdir(parents=True); (c/"Resources").mkdir()
            rows={"exec":(image,b"owned binary"),"asar":(c/"Resources/app.asar",b"owned JS"),
                "info":(c/"Info.plist",plistlib.dumps({"CFBundleIdentifier":KEY,"CFBundleExecutable":NAME}))}
            selection={}
            for k,(p,raw) in rows.items():
                p.write_bytes(raw);selection[k]=hashlib.sha256(raw).hexdigest()
            r={"outcome":"open-unresolved","pid":200,"launchEpochMs":12,"runtimeBundle":str(bundle),
               "executable":str(image)}
            self.assertEqual(launch_identity(r,selection),(200,12,bundle,image))
            with self.assertRaises(ValueError):launch_identity({**r,"executable":"/other"},selection)
            image.write_bytes(b"inconsistent")
            with self.assertRaises(ValueError):launch_identity(r,selection)

    def test_native_marker_is_fixed_and_separate_from_electron(self):
        from electron_quarantine_control import resource
        self.assertEqual(resource({"runtimeKind":"appkit"}),"appkit-control-marker")
        self.assertEqual(resource({"runtimeKind":"electron"}),"app.asar")
        with self.assertRaises(ValueError):resource({"runtimeKind":"../../fixture"})
