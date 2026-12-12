import os
import tempfile
import unittest
from pathlib import Path
from volume import check_directory, owned_shape

class RoundVolumeTests(unittest.TestCase):
    def test_scope_and_two_isolated_plans(self):
        token, other = 'a'*32, 'b'*32
        with tempfile.TemporaryDirectory(dir=os.environ['HOME'],prefix='.hub-owned-volume-') as tmp:
            root = Path(tmp)/'.a.abcdefgh'
            parent = root/'native-downloads'
            base = parent/'save-fault'
            for p in (root,parent,base):
                p.mkdir(mode=0o700)
            self.assertEqual(owned_shape(base)[1], (root,parent,base))
            for round_id in (token,other):
                loc=base/round_id
                loc.mkdir(mode=0o700)
                for kind in ('full','retry'): (loc/kind).mkdir(mode=0o700)
                self.assertEqual(owned_shape(loc,round_id)[1], (root,parent,base,loc))
                f,r=check_directory(loc,round_id)
                try:
                    self.assertNotEqual(os.fstat(f).st_ino,os.fstat(r).st_ino)
                finally:
                    os.close(f);os.close(r)
            with self.assertRaisesRegex(RuntimeError,'token'): check_directory(base/token,other)
            with self.assertRaisesRegex(RuntimeError,'worktree'): check_directory(base/token)
            (base/token/'full'/'.partial').touch()
            with self.assertRaisesRegex(RuntimeError,'non-private or nonempty'): check_directory(base/token,token)
            (base/other/'full').rmdir()
            (base/other/'full').symlink_to(base/token/'full',target_is_directory=True)
            with self.assertRaises(OSError): check_directory(base/other,other)

if __name__=='__main__': unittest.main()
