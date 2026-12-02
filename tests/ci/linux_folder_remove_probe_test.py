"""Test the disposal fixture's review and PTY driver without running an installer."""
from pathlib import Path
import runpy
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
REMOVE = runpy.run_path(str(ROOT/'scripts/ci/linux-installer-native-lifecycle/remove.py'))
REVIEW = (
    b'\nDiagnostic Hub Linux setup\nOperation: uninstall-current\nApplication: /fixture/application'
    b'\nInstalled version: 0.6.0\nSettings/reports retained: /fixture/profile'
    b'\nOnly this current no-menu payload is removed. '
    b'Original transaction records are retained, including any completed initial Finalize journal. '
    b'Prior recovery payloads are not removed.'
    b'\nType "apply menu" or "apply no-menu" to apply this operation; Enter/cancel leaves everything unchanged: '
)
RESULT = (b'Linux current no-menu payload removed. Settings, reports, original transaction '
          b'records and any completed Finalize ledger are retained.')


class RemoveProbeTest(unittest.TestCase):
    def test_prompt_is_exact_and_bound_to_disposable_target_and_profile(self):
        expected = REMOVE['review']('/fixture/application', '0.6.0', '/fixture/profile')
        self.assertEqual(expected, REVIEW)
        validate = REMOVE['validate_prompt']
        validate(REVIEW.replace(b'\n', b'\r\n'), expected)
        for raw in [REVIEW.replace(b'uninstall-current', b'repair'),
                    REVIEW.replace(b'/fixture/profile', b'/different/profile'),
                    REVIEW.replace(b'/fixture/application', b'/different/application'),
                    REVIEW.replace(b'0.6.0', b'0.6.1'), REVIEW+b'surprise output']:
            with self.subTest(raw=raw), self.assertRaises(AssertionError):
                validate(raw, expected)

    def test_only_exact_no_menu_review_receives_consent(self):
        with tempfile.TemporaryDirectory(prefix='hub-test-remove-pty-') as tmp:
            base = Path(tmp)
            helper = base/'fixture-helper'
            helper.write_text(
                '#!/usr/bin/python3\n'
                'import sys\n'
                'assert sys.argv[1:] == ["--install-directory", "/fixture/application", '
                '"--version", "0.6.0", "--operation", "uninstall-current", "--terminal", '
                '"--no-menu", "--no-launch"]\n'
                f'sys.stdout.buffer.write({REVIEW!r}); sys.stdout.flush()\n'
                'assert sys.stdin.buffer.readline() == b"apply no-menu\\n"\n'
                f'sys.stdout.buffer.write({RESULT!r} + b"\\n"); sys.stdout.flush()\n'
            )
            helper.chmod(0o700)
            fn = REMOVE['invoke_removal']
            bindings = fn.__globals__
            old = {key: bindings[key] for key in ('TARGET', 'ENTRY', 'RESULT')}
            bindings.update(TARGET=Path('/fixture/application'), ENTRY=helper, RESULT=base)
            try:
                transcript = fn(Path('/fixture/profile'), '0.6.0')
                self.assertEqual(transcript.count(RESULT), 1)
                self.assertEqual((base/'remove-stage.txt').read_text(), 'remove-helper-retired\n')
            finally:
                bindings.update(old)


if __name__ == '__main__':
    unittest.main()
