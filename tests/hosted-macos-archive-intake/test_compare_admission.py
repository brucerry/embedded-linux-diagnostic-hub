from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
import re
from untouched_pair import BRANCH, admission

class ExactRouteAdmission(TestCase):
    def test_workflow_and_runtime_check_same_ref(self):
        relative=Path(__file__).resolve().parents[2]/".github/workflows/v060-macos27-startup-sample.yml"
        text=relative.read_text()
        (branch,)=re.findall(r"(?m)^    branches: \[([a-z0-9/-]+)\]$",text)
        self.assertEqual("refs/heads/"+branch,BRANCH)
        self.assertIn("github.ref == '"+BRANCH+"'",text)
        self.assertIn('"$GITHUB_REF" == '+BRANCH,text)
        with TemporaryDirectory() as d:
            workspace=Path(d).resolve()
            app=workspace/"release/mac-arm64/Diagnostic Hub.app"
            app.mkdir(parents=True)
            env={"GITHUB_REPOSITORY":"brucerry/embedded-linux-diagnostic-hub","GITHUB_REF":"refs/heads/"+branch,
                 "GITHUB_RUN_ATTEMPT":"1","GITHUB_EVENT_NAME":"push","RUNNER_ENVIRONMENT":"github-hosted",
                 "RUNNER_OS":"macOS","RUNNER_ARCH":"ARM64","GITHUB_WORKSPACE":str(workspace)}
            admission(env,app)
            for k,v in (("GITHUB_REF","refs/heads/ci/v060-macos27-policy-observation-20261207"),
                        ("GITHUB_RUN_ATTEMPT","2"),("GITHUB_REPOSITORY","other/else")):
                with self.subTest(field=k),self.assertRaisesRegex(ValueError,"^comparison-venue$"):
                    admission({**env,k:v},app)
