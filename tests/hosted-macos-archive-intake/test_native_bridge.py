import ast, contextlib,hashlib,io,json,plistlib,sys,tempfile,unittest,zipfile
from pathlib import Path
from types import SimpleNamespace as N
from unittest.mock import patch
import collect_archive as c
import collect_venue as v
from archive_expansion import APP,ZIP,QUARANTINE,UTILITY

class NativeBridge(unittest.TestCase):
    def test_all_static_stage_calls_are_admitted(self):
        for module in (c,v):
            for n in ast.walk(ast.parse(Path(module.__file__).read_text())):
                if not (isinstance(n,ast.Call) and isinstance(n.func,ast.Name) and n.func.id=="set_phase"):
                    continue
                if len(n.args)==1 and isinstance(n.args[0],ast.Constant):
                    self.assertIn(n.args[0].value,v.STAGES)
        v.set_phase("archive-expansion")
        self.assertEqual(v.phase,"archive-expansion")
        with self.assertRaisesRegex(ValueError,"^invalid-stage$"):
            v.set_phase("unknown-phase")

    def test_no_event_can_only_prove_unbound_xattr_presence(self):
        self.bridge(False)

    def test_exact_zip_dispatch_bridge_with_simulated_native_response(self):
        self.bridge(True)

    def test_mutable_safe_root_mode_requires_full_reverification(self):
        self.bridge(True,changing_mode=True)

    def test_initial_unsafe_mode_waits_before_payload_read(self):
        self.bridge(True,unsafe_initial=True)

    def bridge(self, has_event, changing_mode=False, unsafe_initial=False):
        with tempfile.TemporaryDirectory() as wd:
            root=Path(wd).resolve()
            download=root/"download";download.mkdir(mode=0o700)
            archive=download/ZIP
            with zipfile.ZipFile(archive,'w') as z:
                z.writestr(APP+'/Contents/test',b'inert')
            raw=archive.read_bytes()
            digest=hashlib.sha256(raw).hexdigest()
            sel=dict(sha256=digest,size=len(raw),payloadIdentity=dict(inventorySHA256='a'*64,files=10))
            result=dict(archiveSHA256=digest,bytes=len(raw),metadataContention=0)
            fake=root/"Archive Utility.app";(fake/"Contents").mkdir(parents=True)
            (fake/"Contents"/"Info.plist").write_bytes(plistlib.dumps({'CFBundleIdentifier':'com.apple.archiveutility'}))
            marker=b"0083;12345;Google Chrome;12345678-9abc-def0-1234-56789abcdef0"
            zip_marker=marker if has_event else b"0083;12345;Google Chrome;"
            srv=N(host="127.0.0.1:9876",asset="/zip",url="http://127.0.0.1:9876/list")
            origin=plistlib.dumps(["http://127.0.0.1:9876/zip",srv.url])
            calls=[]
            def simulate(argv,**kw):
                calls.append(argv)
                if len(calls)==1:
                    self.assertEqual(argv,("/usr/bin/open","-a",str(UTILITY),str(archive)))
                    self.assertEqual(v.phase,"archive-request")
                    (download/APP).mkdir(mode=0o755)
                    (download/APP).chmod(0o775 if unsafe_initial else 0o755)
                    return N(returncode=0,stdout=b'')
                self.assertIn(len(calls),(2,3) if changing_mode else (2,))
                if changing_mode and len(calls)==2:
                    (download/APP).chmod(0o700)
                self.assertEqual(argv[0],sys.executable)
                self.assertTrue(argv[1].endswith("/verify-input.mjs"))
                self.assertEqual(argv[2],str(download))
                self.assertEqual(json.loads(kw['input']),sel)
                return N(returncode=0,stdout=json.dumps(dict(archiveSHA256=digest,bytes=len(raw),
                                      payloadIdentity=sel['payloadIdentity'])).encode())
            def settling_sleep(_):
                if unsafe_initial:
                    self.assertEqual(len(calls),1)
                    (download/APP).chmod(0o755)
            with patch.object(c,"UTILITY",fake),patch.dict(c.os.environ,{"HUB_NODE":sys.executable}), \
                 patch.object(c,"read_attr",side_effect=lambda f,name:(zip_marker if f==archive else marker) if name==QUARANTINE else origin), \
                 patch.object(c.subprocess,"run",side_effect=simulate), \
                 patch.object(c.time,"sleep",side_effect=settling_sleep),contextlib.redirect_stdout(io.StringIO()) as output:
                summary=c.observe_expansion(download,result,sel,srv)
            self.assertEqual(len(calls),3 if changing_mode else 2)
            self.assertFalse(summary['appOpened'])
            if unsafe_initial:self.assertIn('group-or-other-write',output.getvalue())
            self.assertEqual(summary['expandedRootModeClass'],'safe')
            self.assertEqual(summary['expandedBundleQuarantine'],'browser-event-matches' if has_event else 'present-unbound')
            self.assertEqual(summary['quarantineEventLinked'],has_event)
            self.assertEqual(result['quarantineClass'],'browser-marked' if has_event else 'browser-marked-no-event')
