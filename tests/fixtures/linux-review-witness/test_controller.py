import os
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch
import unittest

from controller import drive, guard, verify_published_layout
from confirm import DONE, HOLD, PROMPT

body = (b"\nDiagnostic Hub Linux setup\nOperation: install\nApplication: /home/tester/installed\n"
        b"Candidate version: 0.6.0\nInstalled version: none\n"
        b"Settings/reports: /home/tester/config/DiagnosticHub/profiles/12345678-1234-1234-1234-123456789abc\n"
        b"Previous payloads are retained. No Finalize or removal is performed.\n")

class Tests(unittest.TestCase):
    def call(self, program, absent=True):
        return drive(sys.executable, [sys.executable, "-IB", "-c", program],
                     {"PATH": "/usr/bin:/bin", "LANG": "C"}, lambda: absent)
    def test_exact_confirmation_and_normal_completion(self):
        program = ("import os\nos.write(1,"+repr(body+PROMPT)+")\n"
                   "assert os.read(0,64) == b'apply no-menu\\n'\n"
                   "os.write(1,"+repr(DONE+b"\n")+")\n")
        monitor, result = self.call(program)
        self.assertTrue(monitor.verdict(result,81,True))
        self.assertFalse(monitor.verdict(result,80,True))
        self.assertFalse(monitor.verdict(result,81,False))
    def test_retained_hold_not_success_even_zero_exit(self):
        monitor, result = self.call("import os; os.write(1,"+repr(HOLD)+")")
        self.assertEqual(result,0)
        self.assertTrue(monitor.held)
        self.assertFalse(monitor.verdict(result,81,True))
    def test_completion_without_prompt_refused(self):
        with self.assertRaises(ValueError):
            self.call("import os; os.write(1,"+repr(DONE)+")")
    def test_existing_target_prevents_confirmation(self):
        with self.assertRaises(ValueError):
            self.call("import os; os.write(1,"+repr(body+PROMPT)+")", False)
    def test_default_cloud_shell_refuses_install(self):
        self.assertNotEqual(os.getpid(),1)
        with self.assertRaises(RuntimeError):
            guard()

    def test_wrong_profile_refuses_exact_review(self):
        bad = body.replace(b"/home/tester/config/", b"/home/tester/not-ours/")
        with self.assertRaises(ValueError):
            self.call("import os; os.write(1,"+repr(bad+PROMPT)+")")

    def test_published_payload_is_nested_under_app(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "installed"
            (root / "app").mkdir(parents=True)
            with patch("controller.verify_installed", return_value=81) as check:
                self.assertEqual(verify_published_layout(root, b"descriptor", os.getuid()), 81)
                check.assert_called_once_with(root / "app", b"descriptor", os.getuid())
            alias = Path(tmp) / "alias"
            alias.symlink_to(root)
            with self.assertRaises(RuntimeError):
                verify_published_layout(alias, b"descriptor", os.getuid())
