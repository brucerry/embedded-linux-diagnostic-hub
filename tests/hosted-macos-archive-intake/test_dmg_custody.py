"""Synthetic image bytes only. Tests do not create or mount disk images."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from unittest import TestCase
from urllib.request import urlopen
from same_job_delivery import Delivery, PinnedDmg

BODY=b"synthetic-not-a-mountable-image"+b"koly"+bytes(508)

class DmgCustody(TestCase):
    def test_http_transfers_only_exact_pinned_bytes(self):
        with TemporaryDirectory() as td:
            root=Path(td).resolve()
            p=root/"Diagnostic-Hub-macos-arm64.dmg"
            p.write_bytes(BODY)
            with PinnedDmg(root,p,"arm64",sha256(BODY).hexdigest(),len(BODY)) as pin, Delivery(pin) as server:
                thread=Thread(target=server.serve_forever,daemon=True)
                thread.start()
                try:
                    with urlopen("http://"+server.host+server.asset,timeout=3) as response:
                        self.assertEqual(response.headers["Content-Type"],"application/x-apple-diskimage")
                        self.assertEqual(response.read(),BODY)
                    self.assertTrue(server.completed.wait(1))
                finally:
                    server.shutdown()
                    thread.join(3)
                    self.assertFalse(thread.is_alive())

    def test_wrong_trailer_and_digest_are_refused(self):
        with TemporaryDirectory() as td:
            root=Path(td).resolve()
            p=root/"Diagnostic-Hub-macos-arm64.dmg"
            m=BODY[:-512]+bytes(512)
            p.write_bytes(m)
            with self.assertRaisesRegex(ValueError,"archive-pin-dmg-format"):
                PinnedDmg(root,p,"arm64",sha256(m).hexdigest(),len(m))
            p.write_bytes(BODY)
            with self.assertRaisesRegex(ValueError,"archive-pin-digest"):
                PinnedDmg(root,p,"arm64","a"*64,len(BODY))

    def test_name_and_link_are_refused(self):
        with TemporaryDirectory() as td:
            root=Path(td).resolve()
            p=root/"Diagnostic-Hub-macos-arm64.dmg"
            q=root/"owned-image"
            q.write_bytes(BODY)
            p.symlink_to(q)
            with self.assertRaisesRegex(ValueError,"archive-pin-file"):
                PinnedDmg(root,p,"arm64",sha256(BODY).hexdigest(),len(BODY))
            with self.assertRaisesRegex(ValueError,"archive-pin-path"):
                PinnedDmg(root,q,"arm64",sha256(BODY).hexdigest(),len(BODY))
