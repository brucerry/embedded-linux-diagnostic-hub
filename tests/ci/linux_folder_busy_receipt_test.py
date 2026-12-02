"""Non-native fixtures for the build-only Linux busy refusal receipt."""
import hashlib
import json
from pathlib import Path
import runpy
import unittest

ROOT = Path(__file__).resolve().parents[2]
MODULE = runpy.run_path(str(ROOT / "scripts/ci/linux-installer-native-lifecycle/bind-folder-install.py"))
ARCHIVE = dict(name="Diagnostic-Hub-linux-x64.tar.gz", sha256=MODULE["ARCHIVE"], bytes=129916854)
HEAD, TREE, SOURCE_TREE = "1" * 40, "2" * 40, "3" * 40
ENV = dict(GITHUB_RUN_ID="123", GITHUB_RUN_ATTEMPT="1", GITHUB_SHA=HEAD,
           GITHUB_REF="refs/heads/ci/linux-installer-preflight-20261201")
FIELDS = ("appStayedOpenDuringRefusal", "noConsentPrompt", "installedAndMaintenanceUnchanged",
          "profileSentinelPreserved", "ordinaryCloseObserved")


def encode(value):
    return json.dumps(value, sort_keys=True).encode()


def sha(value):
    return hashlib.sha256(encode(value)).hexdigest()


class ReceiptTest(unittest.TestCase):
    def setUp(self):
        common = dict(schemaVersion=1, workflowCommit=HEAD, workflowTree=TREE,
                      buildSourceCommit=MODULE["BUILD_SOURCE"], buildSourceTree=SOURCE_TREE,
                      package=ARCHIVE, installedManifestSHA256=MODULE["INSTALLED_MANIFEST"],
                      runId="123", runAttempt="1", releaseAcceptance=False,
                      publicationAllowed=False, installationRecordSHA256="a" * 64)
        self.install = dict(common, kind="linux-folder-install-diagnostic",
                            caseId="linux-folder:install", processRetired=True)
        self.boot = dict(common, kind="linux-folder-firstboot-diagnostic",
                         caseId="linux-folder:offline-launch", completedJournalSHA256="b" * 64,
                         processesRetired=True, installReceiptSHA256=sha(self.install))
        self.busy = dict(schemaVersion=1, kind="linux-folder-busy-diagnostic",
                         installationRecordSHA256="a" * 64, completedJournalSHA256="b" * 64,
                         manifestSHA256=MODULE["INSTALLED_MANIFEST"], transcriptSHA256="c" * 64,
                         helperExit=78, releaseAcceptance=False, **dict.fromkeys(FIELDS, True))

    def bind(self, p=None, a=None, b=None):
        raw = [self.busy if p is None else p, self.install if a is None else a,
               self.boot if b is None else b]
        return MODULE["bind_busy"](*(encode(x) for x in raw), ARCHIVE, ENV,
                                   HEAD, TREE, SOURCE_TREE)

    def test_matches_install_and_firstboot_without_admission(self):
        record = self.bind()
        self.assertEqual(record["caseId"], "linux-folder:busy-refusal")
        self.assertEqual(record["helperExit"], 78)
        self.assertEqual(record["installReceiptSHA256"], sha(self.install))
        self.assertEqual(record["firstbootReceiptSHA256"], sha(self.boot))
        self.assertIs(record["releaseAcceptance"], False)
        self.assertIs(record["publicationAllowed"], False)

    def test_bad_refusal_or_provenance_rejected(self):
        for k, v in list(dict.fromkeys(FIELDS, False).items()) + [
            ("helperExit", 0), ("helperExit", True), ("manifestSHA256", "d" * 64),
            ("completedJournalSHA256", "d" * 64), ("installationRecordSHA256", "d" * 64),
            ("transcriptSHA256", "abc"), ("releaseAcceptance", True)
        ]:
            with self.subTest(field=k), self.assertRaises(ValueError):
                self.bind(p=dict(self.busy, **{k: v}))

    def test_wrong_chain_or_context_rejected(self):
        for k, v in [("runId", "2"), ("runAttempt", "2"), ("workflowTree", "f" * 40),
                     ("installReceiptSHA256", "d" * 64), ("processesRetired", False),
                     ("publicationAllowed", True), ("package", dict(ARCHIVE, bytes=1))]:
            with self.subTest(field=k), self.assertRaises(ValueError):
                self.bind(b=dict(self.boot, **{k: v}))
        with self.assertRaises(ValueError):
            self.bind(a=dict(self.install, processRetired=False))


if __name__ == "__main__":
    unittest.main()
