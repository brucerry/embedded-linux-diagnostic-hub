"""Exercise both pinned custody consumers without an install or VM boot."""
import gzip
from pathlib import Path
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from bridge import header
from cooperative_packaged_guest import verify_observer
from guest_pack_cooperative import FIXTURE, load_files, read_cooperative_manifest


class ArchiveCustody(unittest.TestCase):
    def test_exact_in_guest_observer_digest(self):
        bundle = (FIXTURE / 'cooperative-guest-arm-gated.cjs').read_bytes()
        verify_observer(bundle)
        with self.assertRaisesRegex(ValueError, '^private observer mismatch$'):
            verify_observer(bundle+b'\n')

    def test_current_archive_and_negative_controls(self):
        manifest = FIXTURE / 'cooperative-guest-files.sha256'
        expected = read_cooperative_manifest(FIXTURE)
        members = load_files(FIXTURE, expected)
        self.assertEqual(len(members), 12)
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            image, handoff, wrong = [root / f for f in ('image.gz','handoff','wrong.sha')]
            # Deliberately synthetic bytes, not the authentic-install route.
            handoff.write_bytes(b'synthetic installer handoff')
            wrong.write_bytes(manifest.read_bytes()+b'\n')

            def run(selected):
                return subprocess.run([sys.executable,'-BEs',
                    str(FIXTURE / 'verify_cooperative_archive.py'),
                    str(image),str(selected),str(handoff)],capture_output=True,text=True,timeout=10)

            def write_image(modified):
                with gzip.open(image,'wb') as f:
                    for i,(name,raw) in enumerate(members,1):
                        if modified and i==1:
                            raw=bytes([raw[0]^1])+raw[1:]
                        header(f,i,name,stat.S_IFREG|0o644,0,0,len(raw))
                        f.write(raw+b'\0'*((-len(raw))%4))
                    header(f,len(members)+1,'TRAILER!!!',0,0,0,0)
                    f.write(handoff.read_bytes())

            write_image(False)
            good = run(manifest)
            self.assertEqual(good.returncode,0,good.stderr)
            self.assertEqual(good.stdout.strip(),'COOPERATIVE_PROFILE_FILES_VERIFIED 12')
            bad_manifest = run(wrong)
            self.assertNotEqual(bad_manifest.returncode,0)
            self.assertIn('wrong archive fixture manifest',bad_manifest.stderr)
            write_image(True)
            bad_bytes = run(manifest)
            self.assertNotEqual(bad_bytes.returncode,0)
            self.assertIn('guest fixture bytes changed',bad_bytes.stderr)
