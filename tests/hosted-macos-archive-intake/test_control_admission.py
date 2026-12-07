from pathlib import Path
from unittest import TestCase
from collect_archive import CONTROL_REF, control_admission

class Admission(TestCase):
    def test_exact_workflow_ref_and_prebuild_probe(self):
        wf=Path(__file__).resolve().parents[2]/".github/workflows/v060-macos27-browser-appkit-control.yml"
        s=wf.read_text()
        self.assertEqual(s.count(CONTROL_REF),2)
        self.assertIn("branches: ["+CONTROL_REF.removeprefix("refs/heads/")+"]",s)
        self.assertLess(s.index("control_admission(os.environ)"),s.index("codesign --sign"))

    def test_wrong_runner_branch_or_retry_refused(self):
        env={"GITHUB_REF":CONTROL_REF,"GITHUB_RUN_ATTEMPT":"1","GITHUB_ACTIONS":"true",
                "GITHUB_EVENT_NAME":"push","GITHUB_REPOSITORY":"brucerry/embedded-linux-diagnostic-hub",
                "RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"macOS","RUNNER_ARCH":"ARM64"}
        control_admission(env)
        for k,v in {"GITHUB_REF":"refs/heads/ci/v060-macos-quarantined-electron-20261205",
                    "GITHUB_RUN_ATTEMPT":"2","RUNNER_ARCH":"X64","RUNNER_ENVIRONMENT":"self-hosted",
                    "GITHUB_EVENT_NAME":"pull_request","GITHUB_REPOSITORY":"other/hub"}.items():
            with self.subTest(k=k),self.assertRaisesRegex(ValueError,"control-venue"):
                control_admission(dict(env,**{k:v}))
