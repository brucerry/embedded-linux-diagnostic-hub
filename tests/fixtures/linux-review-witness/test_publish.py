import os, subprocess, tempfile, unittest
from pathlib import Path
from unittest import mock

import bridge
import publish

MARKERS=("\n".join(publish.MARKERS)+"\n").encode()
class Receipt(unittest.TestCase):
    def test_exact_marker_contract(self):
        publish.check_markers(MARKERS)
        for bad in (b"",b"\n".join(MARKERS.splitlines()[:-1]),MARKERS+MARKERS,
                    MARKERS.replace(b"0 True False True",b"0 True True True"),
                    MARKERS.replace(b"81 NO_APP",b"80 NO_APP"),b"\xff"):
            with self.assertRaises(ValueError):
                publish.check_markers(bad)

    def test_only_complete_verified_copy_is_published(self):
        with tempfile.TemporaryDirectory() as folder:
            p=Path(folder).resolve(); h=p/"home"; o=p/"out"
            h.mkdir(mode=0o700);o.mkdir(mode=0o700)
            m=p/"markers";m.write_bytes(MARKERS);m.chmod(0o600)
            source=p/"descriptor";source.write_bytes(b"fixture");source.chmod(0o600)
            import hashlib
            template=hashlib.sha256(b"fixture").hexdigest()
            def partial(root,raw,out):
                out.write_bytes(b"partial")
                raise ValueError("test mismatch")
            def verified(root,raw,out):
                out.write_bytes(b"verified control only")
                return 84,os.getuid(),os.getgid()
            with mock.patch.object(publish,"MANIFEST",template):
                with mock.patch.object(bridge,"exact_copy",partial):
                    with self.assertRaisesRegex(ValueError,"test mismatch"):
                        publish.atomic_seal(h,source,m,o,synthetic_control=True)
                self.assertEqual(list(o.iterdir()),[])
                with mock.patch.object(bridge,"exact_copy",verified):
                    r=publish.atomic_seal(h,source,m,o,synthetic_control=True)
                self.assertEqual(r["cpioBytes"],(o/"install.cpio").stat().st_size)
                self.assertEqual(r["recordSource"],"synthetic-control")
                with self.assertRaisesRegex(ValueError,"already exists"):
                    publish.atomic_seal(h,source,m,o,synthetic_control=True)

if __name__=="__main__":
    unittest.main()
