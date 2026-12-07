import hashlib,io,os,plistlib,stat,tempfile,unittest,warnings,zipfile
from pathlib import Path
from public_payload import APP,from_zip,verify_expansion
E="Contents/MacOS/Diagnostic Hub"
A="Contents/Resources/app.asar"
I="Contents/Info.plist"
data={E:b"exe fixture",A:b"asar fixture",I:plistlib.dumps({"CFBundleExecutable":"Diagnostic Hub","CFBundleShortVersionString":"0.5.2"})}
def blob(extra=(),override={}):
    f=io.BytesIO()
    with warnings.catch_warnings():
      warnings.simplefilter("ignore",UserWarning)
      with zipfile.ZipFile(f,"w") as z:
        for p,b in {**data,**override}.items():z.writestr(APP+"/"+p,b)
        for name,v,is_link in extra:
            i=zipfile.ZipInfo(name)
            i.create_system=3
            i.external_attr=((stat.S_IFLNK|0o777) if is_link else (stat.S_IFREG|0o644))<<16
            z.writestr(i,v)
    return f
def parse(f):
    return from_zip(f,hashlib.sha256(f.getvalue()).hexdigest(),len(f.getvalue()))
class Inputs(unittest.TestCase):
    def test_identity_and_changes(self):
        link="Contents/Resources/alias"
        expect=parse(blob([(APP+"/"+link,b"app.asar",True)]))
        with tempfile.TemporaryDirectory() as t:
            app=Path(t).resolve()/APP
            for f,b in data.items():
                p=app/f;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b)
            (app/link).symlink_to("app.asar")
            self.assertEqual(verify_expansion(expect,app),dict(fileCount=3,symlinkCount=1,firstOpenQualified=False))
            (app/A).write_bytes(b"other bytes")
            with self.assertRaisesRegex(ValueError,"expanded-payload-mismatch"):verify_expansion(expect,app)
    def test_digest_required(self):
        f=blob()
        with self.assertRaisesRegex(ValueError,"zip-sha"):from_zip(f,"0"*64,len(f.getvalue()))
    def test_duplicate(self):
        with self.assertRaisesRegex(ValueError,"zip-duplicate"):parse(blob([(APP+"/"+E,b"a",False)]))
    def test_traversal(self):
        with self.assertRaisesRegex(ValueError,"zip-path"):parse(blob([(APP+"/../bad",b"a",False)]))
    def test_escape_link(self):
        with self.assertRaisesRegex(ValueError,"zip-link-outside"):parse(blob([(APP+"/Contents/x",b"../../escape",True)]))
    def test_link_parent(self):
        with self.assertRaisesRegex(ValueError,"zip-nondirectory-parent"):
            parse(blob([(APP+"/Contents/x",b"Resources",True),(APP+"/Contents/x/z",b"a",False)]))
    def test_wrong_version(self):
        with self.assertRaisesRegex(ValueError,"zip-version"):
            parse(blob(override={I:plistlib.dumps({"CFBundleExecutable":"Diagnostic Hub","CFBundleShortVersionString":"0.6.0"})}))
