import importlib.util,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('rw',Path(__file__).with_name('renderer-witness.py'));r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
class WitnessTest(unittest.TestCase):
 def test_reason_split(self):
    with tempfile.TemporaryDirectory() as d:
     x=Path(d);p=x/'proc'; p.mkdir()
     def proc(pid,parent,age):
      k=p/str(pid);k.mkdir(exist_ok=True)
      vals=['S',str(parent)]+['0']*17+[str(age)]
      (k/'stat').write_text(f'{pid} (test (a)) '+' '.join(vals))
      return k
     def status(k,n,s):(k/'status').write_text(f'Uid:\t{os.getuid()} {os.getuid()}\nNoNewPrivs:\t{n}\nSeccomp:\t{s}\n')
     proc(10,1,1);proc(11,10,3);rr=proc(12,11,4);status(rr,1,2)
     (rr/'cmdline').write_bytes(b'\0--type=renderer\0');(rr/'exe').symlink_to(x/'runtime/diagnostic-hub')
     rec=dict(pid=10,startTicks='1',rendererPid=12,rendererStartTicks='4')
     observe=lambda: r.classify(p,rec,10,'1',x)
     self.assertEqual(observe(),'renderer-sandbox-verified')
     (rr/'cmdline').write_bytes(os.fsencode(x/'runtime/diagnostic-hub')+b' --type=renderer --lang=en-US\0\0')
     self.assertEqual(observe(),'renderer-sandbox-verified-chromium-title')
     for title in ['another --type=renderer','diagnostic-hub --type=renderer-unknown','diagnostic-hub --other=--type=renderer','diagnostic-hub --type=renderer --type=utility']:
      (rr/'cmdline').write_bytes(title.encode()+b'\0');self.assertEqual(observe(),'renderer-argument-missing')
     (rr/'cmdline').write_bytes(b'\0--type=renderer\0')
     with patch.object(r.os,'readlink',side_effect=PermissionError(13,'denied')):
      self.assertEqual(observe(),'renderer-executable-access-denied-flags-match')
     status(rr,0,2);self.assertEqual(observe(),'required-sandbox-flags-not-observed')
     status(rr,1,2);proc(12,11,5);self.assertEqual(observe(),'renderer-identity-changed')
     proc(12,11,4);proc(11,1,3);self.assertEqual(observe(),'renderer-lineage-mismatch')
     proc(11,10,3);(rr/'cmdline').write_bytes(b'\0--type=utility\0')
     self.assertEqual(observe(),'renderer-argument-missing')
if __name__=='__main__':unittest.main()
