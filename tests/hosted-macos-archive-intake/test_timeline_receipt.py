import unittest
from timeline_receipt import classify
class Receipt(unittest.TestCase):
    def test_missing(self):
        self.assertEqual(classify(None),{"status":"no-identity-bound-timeline"})
    def test_never_finished(self):
        self.assertNotIn("appKitFinishedSeenMs",classify({"samples":65,"firstSeenMs":1000}))
    def test_observed_finish(self):
        self.assertEqual(classify({"samples":65,"firstSeenMs":1000,"appKitFinishedSeenMs":2500})["appKitFinishedSeenMs"],2500)
    def test_reject_extra_or_bad_time(self):
        for z in ({"pid":4},{"samples":72,"firstSeenMs":1},{"samples":2,"firstSeenMs":10,"appKitFinishedSeenMs":0},{"samples":True,"firstSeenMs":0}):
            with self.assertRaises(ValueError):classify(z)
if __name__=="__main__":
    unittest.main()
