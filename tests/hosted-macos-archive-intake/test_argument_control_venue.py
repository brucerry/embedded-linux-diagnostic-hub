"""Exercise actual browser_fixture admission before any subprocess or browser."""
import os
import unittest
from unittest.mock import patch
import collect_archive as runner

BRANCH="refs/heads/ci/v060-macos-launch-route-control-guard-20261207"

class Venue(unittest.TestCase):
    def phase(self,ref,attempt,platform,want):
        with patch.dict(os.environ,{"GITHUB_REF":ref,"GITHUB_RUN_ATTEMPT":attempt,
                                  "GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted"}), \
             patch.object(runner.platform,"system",return_value=platform), \
             patch.object(runner.platform,"machine",return_value="arm64"), \
             patch.object(runner,"output",side_effect=RuntimeError("owned-session-check-reached")):
            with self.assertRaisesRegex((ValueError,RuntimeError),"^"+want+"$"):
                runner.browser_fixture(None,{},expansion=lambda:None,post_download=lambda:None)
    def test_exact_once_routes_to_host_gui_checks(self):
        self.phase(BRANCH,"1","Darwin","owned-session-check-reached")
    def test_exact_branch_still_requires_mac(self):
        self.phase(BRANCH,"1","Linux","wrong-runner")
    def test_unrelated_and_previous_branch_rejected(self):
        for ref in ("refs/heads/main","refs/heads/ci/v060-macos-launch-route-control-20261207",BRANCH+"-other"):
            self.phase(ref,"1","Darwin","control-venue")
    def test_later_attempt_rejected(self):
        self.phase(BRANCH,"2","Darwin","control-venue")
