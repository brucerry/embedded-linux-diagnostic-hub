import unittest
from electron_quarantine_control import no_candidate
class Classification(unittest.TestCase):
    def test_real_dispatch_and_bounded_absence_only(self):
        row=dict(outcome="open-unresolved",bundleProcessObservation="none-visible",
                 launchEventObserved=False,terminationEventObserved=False,callbackReturned=False)
        self.assertTrue(no_candidate(row,True))
        self.assertFalse(no_candidate(row,False))
        for updates in (dict(pid=7),dict(bundleProcessObservation="ambiguous"),dict(launchEventObserved=True),
                        dict(terminationEventObserved=True),dict(callbackReturned=None),dict(startupTimeline={})):
            with self.subTest(updates=updates):self.assertFalse(no_candidate(dict(row,**updates),True))
