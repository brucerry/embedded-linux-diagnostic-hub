from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import hashlib, subprocess, unittest
from finder_compare import APP, BRANCH, ORIGIN, QUARANTINE, ZIP, admission, move_owned_app

class Custody(unittest.TestCase):
    def test_admission(self):
        env = dict(GITHUB_ACTIONS="true", GITHUB_REPOSITORY="brucerry/embedded-linux-diagnostic-hub",
            GITHUB_REF=BRANCH, GITHUB_RUN_ATTEMPT="1", GITHUB_EVENT_NAME="push",
            RUNNER_ENVIRONMENT="github-hosted", RUNNER_OS="macOS", RUNNER_ARCH="ARM64")
        for arm in ("downloads", "finder"):
            self.assertEqual(admission(dict(env, HUB_FINDER_ARM=arm)), arm)
        for change in ({'GITHUB_REF':'refs/heads/main'}, {'GITHUB_RUN_ATTEMPT':'2'},
                       {'HUB_COMPARE_UNTOUCHED':'1'}, {'RUNNER_ENVIRONMENT':'self-hosted'}):
            with self.assertRaises(ValueError):
                admission(dict(dict(env,HUB_FINDER_ARM="finder"),**change))

    def test_owned_move_cases(self):
        for case in ("valid", "collision", "denied", "marker", "digest", "session"):
            with self.subTest(case=case), TemporaryDirectory() as tmp:
                base=Path(tmp).resolve()
                downloads,target=base/"downloads",base/"target"
                downloads.mkdir(0o700)
                target.mkdir(0o700)
                sender=base/"sender"
                sender.touch()
                sender.chmod(0o700)
                source,archive,moved=downloads/APP,downloads/ZIP,target/APP
                source.mkdir()
                with ZipFile(archive,"w") as z:
                    z.writestr(APP+"/Contents/example", b"safe fixture")
                raw=archive.read_bytes()
                identity=dict(inventorySHA256="a"*64,files=1)
                selection=dict(sha256=hashlib.sha256(raw).hexdigest(),size=len(raw),payloadIdentity=identity)
                result=dict(archiveSHA256=selection["sha256"],bytes=len(raw),expandedPayloadSHA256="a"*64,
                    expandedPayloadFiles=1,appOpened=False,appLaunched=False,externalDownloadProven=False,
                    releaseAcceptance=False,gatekeeperQualified=False,archiveUtilityUsed=True,
                    expandedRootModeClass="safe",originClass="exact-loopback",quarantineClass="browser-marked",
                    expandedBundleQuarantine="browser-event-matches",quarantineEventLinked=True)
                if case=="collision":
                    moved.mkdir()
                calls=[]
                def command(argv, **_):
                    calls.append(argv)
                    if case=="denied":
                        return subprocess.CompletedProcess(argv,1,b"finder-move-not-preauthorized\n",b"")
                    source.rename(moved)
                    return subprocess.CompletedProcess(argv,0,b"finder-move-returned\n",b"")
                def attr(path, key):
                    if path==moved and case=="marker": return None
                    return {QUARANTINE:b"quarantine",ORIGIN:b"origin"}[key]
                def inventory(path, identity):
                    return "b"*64 if path==moved and case=="digest" else identity["inventorySHA256"]
                def gui():
                    return "other" if case=="session" and calls else "expected"
                def run():
                    return move_owned_app(sender,downloads,target,selection,result,attr,
                        lambda:"assessments enabled",inventory,gui,run=command)
                if case=="valid":
                    self.assertEqual(run(),moved)
                else:
                    code=dict(collision="finder-destination-not-empty",denied="finder-move-not-preauthorized").get(case,"finder-custody-after")
                    with self.assertRaisesRegex(ValueError,code): run()
                self.assertEqual(len(calls),0 if case=="collision" else 1)
