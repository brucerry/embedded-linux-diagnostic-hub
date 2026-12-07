from unittest import TestCase
from first_open import candidate_runtime

class SystemOpen(TestCase):
    def test_acknowledgment_alone_is_not_identity(self):
        r=dict(outcome="open-unresolved",requestAcknowledged=True,bundleProcessObservation="one-fresh-candidate",
               pid=13,launchEpochMs=27,runtimeBundle="/private/Diagnostic Hub.app",
               executable="/private/Diagnostic Hub.app/Contents/MacOS/Diagnostic Hub",
               runtimeBundleIdentifier="dev.diagnostichub.desktop")
        get=lambda x: candidate_runtime(x,r["runtimeBundleIdentifier"],"Diagnostic Hub",system_client=True)
        self.assertEqual(get(r)[:2],(13,27))
        for delta in (dict(requestAcknowledged=False),dict(callbackReturned=False),
                      dict(bundleProcessObservation="unverified"),dict(outcome="open-client-timeout")):
            with self.subTest(delta=delta): self.assertIsNone(get({**r,**delta}))
        with self.assertRaisesRegex(ValueError,"open-candidate-identity"): get({**r,"pid":True})
        self.assertIsNone(candidate_runtime(r,r["runtimeBundleIdentifier"],"Diagnostic Hub"))
