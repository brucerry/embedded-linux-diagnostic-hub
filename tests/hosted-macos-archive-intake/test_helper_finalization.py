import subprocess
import unittest
from collect_archive import finalization_code,require_helper_observation
from first_open import require_successful_observation

class Check(unittest.TestCase):
    def setUp(self):
        # Bounded categorical shape from the public CI annotation.
        self.receipt=dict(runtimeBytesMatched=True,normalQuitObserved=True,ownedProcessesGone=True,
            gatekeeperPolicyUnchanged=True,attempted=True,gatekeeperQualified=False,windowVerified=False,
            outcome="open-unresolved",helperPhase={"kind":"macos-native-startup-helper-observation",
                "firstOpenQualified":False,"renderer":"not-observed-in-two-censuses","gpu":"not-observed-in-two-censuses"})
    def test_native_measurement_is_valid_but_not_first_open(self):
        require_helper_observation(self.receipt)
        with self.assertRaisesRegex(ValueError,"stock-first-open-unverified"):
            require_successful_observation(self.receipt)
    def test_capture_and_shutdown_must_pass(self):
        for key in ("runtimeBytesMatched","normalQuitObserved","ownedProcessesGone","gatekeeperPolicyUnchanged"):
            with self.subTest(key=key),self.assertRaisesRegex(ValueError,"helper-diagnostic-unverified"):
                require_helper_observation(self.receipt|{key:False})
    def test_fixed_cleanup_codes_only(self):
        for e,expected in [(PermissionError("/private"),"permission"),(OSError("/private"),"os-error"),
                           (subprocess.TimeoutExpired("/private",1),"timeout"),(RuntimeError("/private"),"unclassified")]:
            self.assertEqual(finalization_code(e),"native-finalization-"+expected)
if __name__=="__main__":
    unittest.main()
