import hashlib
from pathlib import Path
import tempfile
import subprocess
import unittest
from unittest.mock import patch

from collect_venue import ELEMENT, accession, exactly_one_download_link, ready_archive, same_file
from check_venue import ASSETS, NAME, SOURCE

class TestCollector(unittest.TestCase):
    def test_witness_is_read_only_and_rejects_unsafe_file_shapes(self):
        with tempfile.TemporaryDirectory() as tmp, patch("collect_venue.SIZE",97):
            d=Path(tmp)
            p=d/"fixed-fixture"
            payload=b"x"*97
            p.write_bytes(payload)
            meta=[b"fake quaratine".hex().encode(),b"fake origins".hex().encode()]
            with patch("collect_venue.SHA",hashlib.sha256(payload).hexdigest()), patch("collect_venue.output",side_effect=[subprocess.CalledProcessError(1, "xattr"),*meta]) as obs:
                self.assertEqual(accession(p), (b"fake quaratine",b"fake origins",hashlib.sha256(payload).hexdigest(),97))
                for call in obs.call_args_list:
                    self.assertEqual(call.args[:3], ("/usr/bin/xattr","-p","-x"))
            with patch("collect_venue.output") as obs:
                with self.assertRaisesRegex(ValueError,"wrong-fixture-bytes"):
                    accession(p)
                obs.assert_not_called()
            alias=d/"alias"
            alias.symlink_to(p)
            with self.assertRaisesRegex(ValueError,"unexpected-download-file"):
                accession(alias)
            p.write_bytes(payload+b"x")
            with self.assertRaisesRegex(ValueError,"unexpected-download-file"):
                accession(p)
            p.write_bytes(payload)
            def change(*args):
                p.write_bytes(b"y"*97)
                return b"00"
            with patch("collect_venue.SHA",hashlib.sha256(payload).hexdigest()), patch("collect_venue.output", side_effect=change):
                with self.assertRaisesRegex(ValueError,"download-changed"):
                    accession(p)

    def test_streamed_download_spans_chunks_and_rejects_a_changed_last_byte(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"archive"
            payload=b"a"*1048576+b"b"
            digest=hashlib.sha256(payload).hexdigest()
            p.write_bytes(payload)
            with patch("collect_venue.SIZE",len(payload)), patch("collect_venue.SHA",digest):
                with patch("collect_venue.output",side_effect=[b"6162",b"6364"]):
                    self.assertEqual(accession(p),(b"ab",b"cd",digest,len(payload)))
                p.write_bytes(payload[:-1]+b"c")
                with patch("collect_venue.output") as xattr:
                    with self.assertRaisesRegex(ValueError,"wrong-fixture-bytes"):
                        accession(p)
                    xattr.assert_not_called()

    @unittest.skipUnless(hasattr(__import__("os"),"setxattr"),"needs native xattr fixture")
    def test_only_metadata_change_can_settle_before_read(self):
        import os
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"archive"
            p.write_bytes(b"fixed")
            first=p.lstat()
            def add_meta(_):
                os.setxattr(p,"user.hub-test",b"fresh")
            with patch("collect_venue.time.sleep",side_effect=[None,None]) as sleep:
                add_meta(None)
                after=ready_archive(p,first)
            self.assertEqual(same_file(after)[:4],same_file(first)[:4])
            self.assertNotEqual(after.st_ctime_ns,first.st_ctime_ns)
            self.assertEqual(sleep.call_count,2)
            p.write_bytes(b"other")
            with patch("collect_venue.time.sleep"):
                with self.assertRaisesRegex(ValueError,"download-identity-changed-before-read"):
                    ready_archive(p,first)

    def test_same_length_replacement_cannot_settle(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"archive"
            p.write_bytes(b"fixed")
            first=p.lstat()
            other=p.with_name("different")
            other.write_bytes(b"fixed")
            other.replace(p)
            with patch("collect_venue.time.sleep"):
                with self.assertRaisesRegex(ValueError,"download-identity-changed-before-read"):
                    ready_archive(p,first)

    def test_exact_link_and_refusals(self):
        good={("POST","/url"):None,("GET","/url"):ASSETS,
              ("POST","/elements"):[{ELEMENT:"e.1"}],
              ("GET","/element/e.1/property/href"):SOURCE,
              ("GET","/element/e.1/displayed"):True}
        calls=[]
        def call(method,path,data=None):
            calls.append((method,path,data))
            return good[(method,path)]
        self.assertEqual(exactly_one_download_link(call),"/element/e.1")
        self.assertEqual(calls[0][2],{"url":ASSETS})
        self.assertEqual(calls[2][2],{"using":"link text","value":NAME})
        for key,bad in [(("GET","/url"),SOURCE),
                        (("GET","/element/e.1/property/href"),ASSETS),
                        (("GET","/element/e.1/displayed"),False),
                        (("POST","/elements"),[]),
                        (("POST","/elements"),[{ELEMENT:"e.1"},{ELEMENT:"e.2"}]),
                        (("POST","/elements"),[{ELEMENT:"../unexpected"}])]:
            changed=good|{key:bad}
            with self.subTest(key=key,bad=bad),self.assertRaises(ValueError):
                exactly_one_download_link(lambda m,p,data=None:changed[(m,p)])
