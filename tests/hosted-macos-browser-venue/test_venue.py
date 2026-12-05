import hashlib
import plistlib
import unittest
from unittest.mock import patch
from check_venue import SOURCE, PAGE, NAME, SHA, SIZE, MetadataRefused, check_origins, verify

M=dict(venue="github-hosted",os="macOS",architecture="arm64",gatekeeper="assessments enabled",
       headed=True,disposable_profile=True,unexpected_overrides=0,browser_id="com.google.chrome.for.testing",
       driver_version="158.0.8127.36",browser_version="158.0.8127.36",requested_url=SOURCE,
       download_name=NAME,file_count=1,saw_incomplete=False)
Q=b"0081;76543210;Google Chrome for Testing;01234567-ABCD-4321-4321-9876543210AB"
O=plistlib.dumps([SOURCE,PAGE])
class TestVenue(unittest.TestCase):
    def test_positive(self):
        r=verify(M,Q,O,measured_sha=SHA,measured_size=SIZE)
        self.assertFalse(r["releaseAcceptance"])
        self.assertFalse(r["candidate_executed"])
        self.assertFalse(r["archive_expanded"])
        self.assertFalse(r["first_open_qualified"])
        self.assertNotIn("ephemeral",str(r))

    def test_metadata_reports_independent_fixed_categories(self):
        wrong_agent=Q.replace(b"Google Chrome for Testing",b"not-the-reviewed-browser")
        wrong_origin=plistlib.dumps(["https://example.org/?private=value"])
        for q,o,expected in [(wrong_agent,wrong_origin,("agent","unexpected-origin")),
                             (Q,b"garbage",("accepted","plist")),
                             (b"not-valid",O,("field-count","accepted"))]:
            with self.subTest(expected=expected):
                with self.assertRaises(MetadataRefused) as seen:
                    verify(M,q,o,measured_sha=SHA,measured_size=SIZE)
                self.assertEqual((seen.exception.quarantine,seen.exception.origins),expected)
                self.assertEqual(str(seen.exception),"metadata-refused")

    def test_exact_redirect_pin_does_not_admit_another_asset(self):
        path="/github-production-release-asset/test-id/test-asset"
        pinned="https://release-assets.githubusercontent.com"+path+"?ephemeral=synthetic"
        with patch("check_venue.CDN_PATH_SHA256",hashlib.sha256(path.encode()).hexdigest()):
            for chain in ([pinned], [pinned,PAGE], [pinned,"https://github.com/"]):
                self.assertEqual(check_origins(plistlib.dumps(chain)), "accepted")
            for chain in (["https://github.com/"], [PAGE,"https://github.com/"],
                          [PAGE,pinned.replace("test-asset","wrong-asset")],
                          [PAGE,pinned.replace("release-assets.githubusercontent.com","example.org")],
                          [PAGE,pinned.replace("https:","http:")]):
                self.assertNotEqual(check_origins(plistlib.dumps(chain)), "accepted")

    def test_refusals(self):
        cases=[(M|dict(headed=False),Q,O,{}),(M|dict(gatekeeper="assessments disabled"),Q,O,{}),
               (M|dict(driver_version="159.0.8127.36"),Q,O,{}),(M|dict(file_count=True),Q,O,{}),
               (M|dict(requested_url=PAGE),Q,O,{}),(M|dict(unexpected_overrides=1),Q,O,{}),
               (M,b"",O,{}),(M,Q.replace(b"Google Chrome for Testing",b"unreviewed"),O,{}),
               (M,Q,plistlib.dumps([PAGE,"https://example.org/"]),{}),
               (M,Q,plistlib.dumps(["https://release-assets.githubusercontent.com/github-production-release-asset-fixture/opaque"]),{}),
               (M,Q,O,dict(measured_sha="0"*64)),(M,Q,O,dict(measured_size=96))]
        for idx,(m,q,o,kw) in enumerate(cases):
            with self.subTest(idx=idx),self.assertRaises(ValueError): verify(m,q,o,**(dict(measured_sha=SHA,measured_size=SIZE)|kw))
if __name__=="__main__":
    unittest.main()
