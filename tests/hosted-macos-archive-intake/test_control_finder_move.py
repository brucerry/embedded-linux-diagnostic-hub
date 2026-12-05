import subprocess,tempfile,unittest
from pathlib import Path
from control_finder_move import APP,move_once

class Move(unittest.TestCase):
    def setup_paths(self):
        w=tempfile.TemporaryDirectory();self.addCleanup(w.cleanup)
        b=Path(w.name).resolve()
        src=b/"downloads"/APP;src.mkdir(parents=True)
        dest=b/"Applications";dest.mkdir(mode=0o700)
        return src,dest
    def test_moves_only_owned_app_and_rechecks_marker_and_bytes(self):
        src,dest=self.setup_paths();paths=[]
        def run(args,**kw):
            self.assertEqual(args[0],"/usr/bin/osascript")
            self.assertTrue(kw["check"]);self.assertEqual(kw["timeout"],15)
            Path(args[-2]).rename(Path(args[-1])/APP)
        self.assertEqual(move_once(src,dest,quarantine=lambda _:b"marker",verify=paths.append,run=run),dest/APP)
        self.assertEqual(paths,[src,dest/APP])
    def test_refuses_on_automation_denial_without_fallback(self):
        src,dest=self.setup_paths()
        def run(*a,**k):raise subprocess.CalledProcessError(1,"Finder")
        with self.assertRaisesRegex(ValueError,"finder-move-unavailable"):
            move_once(src,dest,quarantine=lambda _:b"marker",verify=lambda _:None,run=run)
        self.assertTrue(src.exists())
    def test_refuses_changed_quarantine_and_preexisting_destination(self):
        src,dest=self.setup_paths()
        def move(*a,**k):src.rename(dest/APP)
        with self.assertRaisesRegex(ValueError,"quarantine-or-custody"):
            move_once(src,dest,quarantine=lambda p:b"before" if p==src else b"different",
                      verify=lambda _:None,run=move)
        src,dest=self.setup_paths();(dest/"preserve").touch()
        with self.assertRaisesRegex(ValueError,"private-empty"):
            move_once(src,dest,quarantine=lambda _:b"before",verify=lambda _:None,
                      run=lambda *_:self.fail("unexpected move"))
