import hashlib
from pathlib import Path
import os
import shutil
import subprocess
import tempfile
import unittest

import witness

class IdentityTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.executable = Path(temp.name, "synthetic-child")
        shutil.copy2(shutil.which("sleep"), self.executable)
        self.digest = hashlib.sha256(self.executable.read_bytes()).hexdigest()
        self.child = subprocess.Popen([str(self.executable), "30"])
        self.addCleanup(self.close)
        self.birth = witness.child_birth(self.child.pid)

    def close(self):
        if self.child.poll() is None:
            self.child.terminate()
        self.child.wait(timeout=3)

    def verify(self, path=None, digest=None, birth=None):
        return witness.verify(self.child.pid, self.birth if birth is None else birth,
                              path or self.executable, digest or self.digest)

    def test_same_file_is_accepted(self):
        self.assertEqual(self.verify()["executable_sha256"], self.digest)

    def test_wrong_birth_is_refused(self):
        with self.assertRaisesRegex(ValueError, "identity or liveness"):
            self.verify(birth=self.birth + 1)

    def test_wrong_digest_is_refused(self):
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            self.verify(digest="0" * 64)

    def test_identical_bytes_at_another_inode_are_refused(self):
        other = self.executable.with_name("copy")
        shutil.copy2(self.executable, other)
        with self.assertRaisesRegex(ValueError, "not the selected file"):
            self.verify(path=other)

    def test_substitution_at_selected_path_is_refused(self):
        other = self.executable.with_name("copy")
        shutil.copy2(self.executable, other)
        os.replace(other, self.executable)
        with self.assertRaisesRegex(ValueError, "not the selected file"):
            self.verify()

    def test_symlink_is_refused(self):
        alias = self.executable.with_name("alias")
        alias.symlink_to(self.executable)
        with self.assertRaises(OSError):
            self.verify(path=alias)

    def test_exited_child_is_refused(self):
        self.close()
        with self.assertRaises((OSError, ValueError)):
            self.verify()

if __name__ == "__main__":
    unittest.main(verbosity=2)
