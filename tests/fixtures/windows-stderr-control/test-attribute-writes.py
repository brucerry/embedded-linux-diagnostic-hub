import importlib.util, pathlib, tempfile, unittest
spec=importlib.util.spec_from_file_location('reader', pathlib.Path(__file__).with_name('attribute-writes.py'))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
now=1_764_547_200_001_000_000
birth=116444736000000000+(now-1_000_000)//100
truth={'start_ns':now-500_000,'end_ns':now+500_000,'writers':{
    name:dict(pid=p,thread=t,birth=birth,size=s) for name,p,t,s in (
       ('first',300,110,37),('second',301,111,61),('decoy',302,112,79))}}
when='2025-12-01T00:00:00.001Z'
def row(pid,thread,n,obj,keyword='0x200',date=when):
    return f'''<Event xmlns="{m.NS.strip('{}')}"><System><Provider Guid="{{{m.PROVIDER}}}"/>
<Execution ProcessID="{pid}" ThreadID="999"/><TimeCreated SystemTime="{date}"/>
<Keywords>{keyword}</Keywords></System><EventData><Data Name="FileObject">{obj}</Data>
<Data Name="IssuingThreadId">{thread}</Data><Data Name="IoSize">{n}</Data></EventData></Event>'''
rows=[row(300,110,37,10),row(301,111,61,10),row(302,112,79,900)]
zero=dict(source='ControlTraceW-stop',eventsLost=0,logBuffersLost=0,realTimeBuffersLost=0,buffersWritten=1)
class Reduce(unittest.TestCase):
    def run_rows(self, chosen=rows, loss=zero, counts=None, ground=truth):
        with tempfile.TemporaryDirectory() as td:
            p=pathlib.Path(td)/'test.xml'
            p.write_text('<Events>'+''.join(chosen)+'</Events>')
            return m.evaluate(p,loss,ground,counts)
    def test_positive(self):
        self.assertEqual(self.run_rows()['writerAttribution'],'verified')
    def test_nonzero_and_missing_loss(self):
        for key in ('eventsLost','logBuffersLost','realTimeBuffersLost'):
            with self.assertRaisesRegex(m.Unverified,'loss_not_verified_zero'):
                self.run_rows(loss=zero|{key:1})
        with self.assertRaisesRegex(m.Unverified,'loss_not_verified_zero'): self.run_rows(loss=zero|{'buffersWritten':0})
        for bad in ({},zero|{'source':'summary'},zero|{'eventsLost':False}):
            with self.assertRaisesRegex(m.Unverified,'invalid_native_loss_receipt'): self.run_rows(loss=bad)
    def test_pid_required(self):
        with self.assertRaisesRegex(m.Unverified,'ambiguous_writer'):
            self.run_rows([row(500,110,37,10),*rows[1:]])
    def test_no_length_only_guess(self):
        with self.assertRaisesRegex(m.Unverified,'missing_or_extra_writer_event'):
            self.run_rows([row(300,119,37,10),*rows[1:]])
    def test_decoy_collision(self):
        with self.assertRaisesRegex(m.Unverified,'pipe_identity_not_distinct'):
            self.run_rows([*rows[:2],row(302,112,79,10)])
    def test_write_only(self):
        with self.assertRaisesRegex(m.Unverified,'missing_or_extra_writer_event'):
            self.run_rows([row(300,110,37,10,keyword='0x100'),*rows[1:]])
    def test_extra_event(self):
        with self.assertRaisesRegex(m.Unverified,'missing_or_extra_writer_event'):
            self.run_rows([*rows,rows[0]])
    def test_counts_show_missing_issuing_thread_without_leaking_values(self):
        counts=dict.fromkeys(m.STAGES,0)
        bad=rows[0].replace('IssuingThreadId','UnrelatedField')
        with self.assertRaisesRegex(m.Unverified,'missing_or_extra_writer_event'):
            self.run_rows([bad,*rows[1:]],counts=counts)
        self.assertEqual(counts['providerMatch'],3)
        self.assertEqual(counts['issuingThreadField'],2)
        self.assertEqual(counts['joinedWrite'],2)
        self.assertEqual(set(counts),set(m.STAGES))
    def test_manifest_write_schema(self):
        actual=[r.replace('<Keywords>0x200</Keywords>','<EventID>16</EventID>').replace('IssuingThreadId','ThreadId') for r in rows]
        self.assertEqual(self.run_rows(actual)['writerAttribution'],'verified')
        obsolete='edd08927-9cc4-4e65-b970-c256e0bfc289'
        with self.assertRaisesRegex(m.Unverified,'missing_or_extra_writer_event'):
            self.run_rows([r.replace(m.PROVIDER,obsolete) for r in actual])
    def test_named_and_ordinary_positives_reach_only_their_intended_counters(self):
        start=truth['start_ns']
        ground=dict(truth,ordinary=dict(verified=True,bytes=4096,pid=600,thread=610,
            start_ns=start-350000,end_ns=start-250000),named=dict(verified=True,bytes=113,pid=601,thread=611,
            start_ns=start-250000,end_ns=start-150000))
        a=row(600,610,4096,40,date='2025-12-01T00:00:00.0002Z')
        b=row(601,611,113,41,date='2025-12-01T00:00:00.0003Z')
        counts=dict.fromkeys(m.STAGES,0)
        r=self.run_rows([a,b,*rows],counts=counts,ground=ground)
        self.assertEqual(r['writerAttribution'],'verified')
        self.assertEqual(counts['ordinaryFileWriteMatch'],1)
        self.assertEqual(counts['namedPipeWriteMatch'],1)
        self.assertEqual(counts['joinedWrite'],3)
        self.assertEqual((counts['knownThreadBeforeWindow'],counts['knownThreadAfterWindow']),(0,0))
if __name__=='__main__':unittest.main()
