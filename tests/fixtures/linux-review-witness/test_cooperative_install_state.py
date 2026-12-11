"""Local disk controls for authentic fresh-install journal custody."""
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest

import bridge
from cooperative_install_state import JOURNAL_DIR, SOURCE_EXE, TARGET, read_original
from cooperative_install_state import sidecar, unpack_sidecar


class JournalCustody(unittest.TestCase):
    def setUp(self):
        storage = tempfile.TemporaryDirectory()
        self.addCleanup(storage.cleanup)
        self.home = Path(storage.name)
        work = self.home / JOURNAL_DIR
        work.mkdir(mode=0o700)
        dest = self.home / 'installed'
        dest.mkdir(mode=0o700)
        self.descriptor = {'schemaVersion': 1, 'files': []}
        compact = json.dumps(self.descriptor, separators=(',', ':')).encode()
        pretty = (json.dumps(self.descriptor, indent=2) + '\n').encode()
        self.release_sha = hashlib.sha256(compact).hexdigest()
        self.envelope_sha = hashlib.sha256(pretty).hexdigest()
        installation = '11000000-0000-4000-8000-000000000000'
        transaction = '22000000-0000-4000-8000-000000000000'
        (dest / bridge.OWNER).write_text(json.dumps(dict(
            schemaVersion=1, product=bridge.PRODUCT, root=TARGET,
            transactionId=transaction, installationId=installation,
            options=dict(startMenu=False, desktop=False, launch=False), integrations=[])))
        (dest / bridge.RELEASE).write_bytes(compact)
        (dest / bridge.RECORD).write_text(json.dumps(dict(
            schemaVersion=1, product=bridge.PRODUCT, installationId=installation,
            manifestSHA256=self.release_sha, profile='dedicated')))
        self.record = dict(schemaVersion=1, root=TARGET, uid=os.getuid(),
                           transactionId=transaction, installationId=installation,
                           profile='/home/tester/config/DiagnosticHub/profiles/' + installation,
                           candidateSHA256=self.release_sha, previousSHA256=None,
                           owner=dict(pid=45, startTicks='123', executable=SOURCE_EXE),
                           phase='candidate-active')
        self.path = work / 'journal.json'
        self.original = json.dumps(self.record).encode()
        self.path.write_bytes(self.original)
        self.path.chmod(0o600)

    def read(self):
        return read_original(self.home, os.getuid(), os.getgid(), self.descriptor)

    def test_only_installed_serialization_is_accepted(self):
        self.assertNotEqual(self.release_sha, self.envelope_sha)
        self.assertEqual(self.read(), self.original)
        self.path.write_text(json.dumps(self.record | {'candidateSHA256': self.envelope_sha}))
        with self.assertRaisesRegex(ValueError, 'fresh installed payload'):
            self.read()

    def test_missing_or_unowned_file_shape_fails_closed(self):
        self.path.chmod(0o640)
        with self.assertRaisesRegex(ValueError, 'file custody'):
            self.read()
        self.path.unlink()
        with self.assertRaisesRegex(ValueError, 'maintenance members'):
            self.read()
        self.path.symlink_to(self.home / 'installed' / bridge.OWNER)
        with self.assertRaisesRegex(ValueError, 'file custody'):
            self.read()

    def test_receipt_is_bound_to_the_admitted_archive(self):
        receipt = dict(cpioSHA256='1'*64, uid=os.getuid(), gid=os.getgid(),
                       recordSource='verified-host-installer')
        encoded = sidecar(self.read(), receipt)
        self.assertEqual(unpack_sidecar(encoded, receipt), self.original)
        with self.assertRaisesRegex(ValueError, 'receipt identity'):
            unpack_sidecar(encoded, receipt | {'cpioSHA256': '2'*64})
        with self.assertRaisesRegex(ValueError, 'handoff source'):
            unpack_sidecar(encoded, receipt | {'recordSource': 'synthetic-control'})
