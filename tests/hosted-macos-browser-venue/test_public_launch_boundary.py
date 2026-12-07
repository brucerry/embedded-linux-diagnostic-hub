import subprocess
import unittest
from unittest.mock import Mock,patch
from pathlib import Path
import collect_venue as intake
import public_first_open as p

class NoSurprises(unittest.TestCase):
    def test_callback_after_real_retirement(self):
        proc=Mock()
        proc.poll.side_effect=[None,0]
        with patch.object(intake,"retire_driver",wraps=intake.retire_driver) as retire:
            def callback(path,q,o,gate):
                self.assertEqual(proc.wait.call_count,1)
                self.assertEqual(proc.terminate.call_count,1)
                self.assertEqual(retire.call_count,1)
                self.assertEqual((path,q,o,gate()),("/owned/file",b"q",b"o","assessments enabled"))
                return "closed"
            self.assertEqual(intake.after_close(proc,callback,"/owned/file",b"q",b"o",lambda:"assessments enabled"),"closed")
    def test_retirement_failure_never_calls_open(self):
        bad=Mock()
        with patch.object(intake,"retire_driver",side_effect=subprocess.TimeoutExpired("driver",1)):
            with self.assertRaises(subprocess.TimeoutExpired):
                intake.after_close(Mock(),bad,"/owned/file",b"q",b"o",lambda:"assessments enabled")
        bad.assert_not_called()
    def test_tampered_archive_never_asks_archive_utility(self):
        with patch.object(p,"accession",return_value=(b"q",b"o","wrong",p.SIZE)), \
             patch.object(p,"expansion_argv") as cmd,patch.object(p.subprocess,"run") as launch:
            with self.assertRaisesRegex(ValueError,"public-archive-changed"):
                p.stage(Path("/owned/file"),b"q",b"o",lambda:"assessments enabled")
            cmd.assert_not_called()
            launch.assert_not_called()


class PublicFirstOpenAdmission(unittest.TestCase):
    def test_exact_admission_and_single_field_refusals(self):
        from collect_venue import PUBLIC_FIRST_OPEN_REF, require_public_first_open_job
        env={"GITHUB_REPOSITORY":"brucerry/embedded-linux-diagnostic-hub",
             "GITHUB_REF":PUBLIC_FIRST_OPEN_REF,"GITHUB_EVENT_NAME":"push",
             "GITHUB_RUN_ATTEMPT":"1","RUNNER_OS":"macOS","RUNNER_ARCH":"ARM64"}
        require_public_first_open_job(env)
        for k in env:
            with self.subTest(k=k), self.assertRaisesRegex(ValueError,"wrong-public-first-open-job"):
                require_public_first_open_job(dict(env,**{k:"refused"}))
