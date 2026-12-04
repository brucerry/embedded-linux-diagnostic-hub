import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from collect_venue import accession

class TestCollector(unittest.TestCase):
    def test_witness_is_read_only_and_rejects_unsafe_file_shapes(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=Path(tmp)
            p=d/"fixed-fixture"
            payload=b"x"*97
            p.write_bytes(payload)
            meta=[b"fake quaratine".hex().encode(),b"fake origins".hex().encode()]
            with patch("collect_venue.output",side_effect=meta) as obs:
                self.assertEqual(accession(p), (b"fake quaratine",b"fake origins",hashlib.sha256(payload).hexdigest(),97))
                for call in obs.call_args_list:
                    self.assertEqual(call.args[:3], ("/usr/bin/xattr","-p","-x"))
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
            with patch("collect_venue.output", side_effect=change):
                with self.assertRaisesRegex(ValueError,"download-changed"):
                    accession(p)
