import base64,json,tempfile,unittest,hashlib
from pathlib import Path
from witness import verify,RAW_SHA
class Control(unittest.TestCase):
 def test_bytes_and_evidence(self):
  with tempfile.TemporaryDirectory() as t:
   d=Path(t);id='12345678-1234-4123-8123-123456781234';challenge='f'*64;pid=7;ticks='88'
   p=d/'profile/captures-v1'/id; f=d/'native-downloads/save-fault/full'; r=f.parent/'retry';rout=r/('export-'+challenge[:32]+'.txt')
   for q in [p,f,r,d/'q']:q.mkdir(parents=True)
   pat=b'hub-owned-fixture-0123456789ABCDEF\n';raw=(pat*9000)[:262144]
   assert hashlib.sha256(raw).hexdigest()==RAW_SHA
   (p/'raw.jsonl').write_text(json.dumps({'stream':'serial','bytes':base64.b64encode(raw).decode()})+'\n')
   (p/'meta.json').write_text(json.dumps({'capture':dict(id=id,sequence=1,committedBytes=262144,state='complete')}))
   (d/'seed.json').write_text(json.dumps(dict(id=id,sequence=1,sha256=RAW_SHA,bytes=262144)))
   report=b'\nCommand:\nfixture\nReceived output (UTF-8 projection):\n'+raw+b'\n'
   receipt=dict(id=id,pid=pid,archive=str(d/'runtime/resources/app.asar'),phase='recovered',captureObserved=True,errno='ENOSPC',startTicks=ticks,reportSHA=hashlib.sha256(report).hexdigest(),reportBytes=len(report))
   (d/'q/save.json').write_text(json.dumps(receipt))
   (d/'native-downloads/baseline.txt').write_bytes(report);rout.write_bytes(report)
   check=lambda:verify(d,pid,ticks,challenge,live=False)
   self.assertEqual(check(),262144)
   rounds=('a'*32,'b'*32)
   receipt['cycles']=[dict(token=token,errno='ENOSPC',startTicks=ticks,freeBlocksRestored=True) for token in rounds]
   (d/'q/save.json').write_text(json.dumps(receipt))
   for token in rounds:
    base=d/'native-downloads/save-fault'/token
    (base/'full').mkdir(parents=True); (base/'retry').mkdir()
    (base/'retry'/('export-'+token+'.txt')).write_bytes(report)
   self.assertEqual(verify(d,pid,ticks,challenge,live=False,rounds=rounds),262144)
   with self.assertRaisesRegex(ValueError,'invalid rounds'): verify(d,pid,ticks,challenge,live=False,rounds=(rounds[0],rounds[0]))
   with self.assertRaisesRegex(ValueError,'unbound cycle'): verify(d,pid,ticks,challenge,live=False,rounds=tuple(reversed(rounds)))
   second=d/'native-downloads/save-fault'/rounds[1]/'retry'/('export-'+rounds[1]+'.txt')
   second.write_bytes(report[:-1]+b'x')
   with self.assertRaisesRegex(ValueError,'retry bytes'): verify(d,pid,ticks,challenge,live=False,rounds=rounds)
   receipt.pop('cycles'); (d/'q/save.json').write_text(json.dumps(receipt))
   hidden=f/'.diagnostic-hub-export-123.tmp';hidden.touch()
   with self.assertRaisesRegex(ValueError,'partial'):check()
   hidden.unlink();rout.write_bytes(report[:-1]+b'x')
   with self.assertRaisesRegex(ValueError,'retry bytes'):check()
   rout.write_bytes(report)
   with self.assertRaisesRegex(ValueError,'unbound'):verify(d,pid,'89',challenge,live=False)
   with self.assertRaises((OSError,ValueError)):verify(d,pid,ticks,challenge,live=True)
   (p/'raw.jsonl').write_text(json.dumps({'stream':'serial','bytes':base64.b64encode(raw[:-1]+b'x').decode()})+'\n')
   with self.assertRaisesRegex(ValueError,'stored capture bytes'):check()
if __name__=='__main__':unittest.main()
