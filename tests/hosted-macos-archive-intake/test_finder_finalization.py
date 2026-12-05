import os,tempfile,unittest
from pathlib import Path
from finder_finalization import finish, MAGIC

class Cleanup(unittest.TestCase):
    def setup_root(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        parent=Path(temp.name).resolve()
        root=parent/"hub-local-archive-browser-control"
        root.mkdir(mode=0o700); st=root.stat()
        return root,parent,(st.st_dev,st.st_ino)
    def side(self,root,content=MAGIC+b'\0'*28):
        f=root/".DS_Store";f.write_bytes(content);f.chmod(0o600)
    def test_remove_only_safe_fixture(self):
        p,base,identity=self.setup_root();self.side(p)
        self.assertTrue(finish(p,base,identity));self.assertFalse(p.exists())
    def test_unknown_entry_keeps_everything(self):
        p,base,identity=self.setup_root();self.side(p);(p/"other").touch()
        self.assertFalse(finish(p,base,identity));self.assertTrue((p/".DS_Store").exists())
    def test_bad_magic_and_hardlink(self):
        p,base,identity=self.setup_root();self.side(p,b'x'*36)
        self.assertFalse(finish(p,base,identity));self.side(p)
        os.link(p/".DS_Store",base/"unrelated")
        self.assertFalse(finish(p,base,identity));self.assertTrue((base/"unrelated").exists())
    def test_symlink_wrong_parent_and_stale_identity(self):
        p,base,identity=self.setup_root(); other=base/"unrelated";other.touch()
        (p/".DS_Store").symlink_to(other)
        self.assertFalse(finish(p,base,identity));self.assertTrue(other.exists())
        (p/".DS_Store").unlink();self.side(p)
        self.assertFalse(finish(p,base,(1,1)));self.assertFalse(finish(p,base.parent,identity))
        self.assertTrue((p/".DS_Store").exists())
