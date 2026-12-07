from unittest import TestCase
from browser_intake import classify_entries, normalize_browser_state, SCRIPT

class Diagnostic(TestCase):
    def test_categories_never_contain_paths_or_filenames(self):
        self.assertEqual(classify_entries(["test.dmg","test.dmg.crdownload","Unconfirmed 123.crdownload",
            "testPrivate.crdownload","not-app.txt"],"test.dmg"),
            {"target":1,"target-partial":1,"unconfirmed-partial":1,"other-partial":1,"other":1})
    def test_only_accepted_browser_state_is_returned(self):
        good={"match":"exact-url","state":"dangerous"}
        self.assertEqual(normalize_browser_state(good),good)
        for row in ({"match":"no-exact-url","state":"insecure"},dict(good,path="secret"),
                    dict(good,state=["dangerous"]),{"match":"exact-url","state":"nonsense"}):
            self.assertEqual(normalize_browser_state(row),{"match":"unavailable","state":"unavailable"})
    def test_script_has_no_security_actions(self):
        self.assertNotIn(".click(",SCRIPT)
        self.assertNotIn("keepDangerous",SCRIPT)
        self.assertIn("x.url.url===expected",SCRIPT)
