import os, tempfile, unittest, plistlib
from pathlib import Path
from types import SimpleNamespace as N
from collect_archive import poll_marker_classes
from archive_expansion import ZIP,QUARANTINE

class MarkerPoll(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup)
        self.f=Path(t.name)/ZIP;self.f.write_bytes(b'inert')
        self.state=0
        self.clock=0
        self.o='http://127.0.0.1:9876/zip'
        self.s=N(host='127.0.0.1:9876',asset='/zip',url='http://127.0.0.1:9876/list')
        self.q=b'0083;12345678;Google Chrome;00000000-0000-0000-0000-000000000000'
        self.meta=plistlib.dumps([self.o,self.s.url])
    def delay(self,n):
        self.state+=1; self.clock+=n
    def run_case(self,f):
        return poll_marker_classes(self.f,self.s,f,lambda:self.clock,self.delay)[2]
    def test_late_marker_is_observed(self):
        x=self.run_case(lambda _,k: (self.q if self.state else None) if k==QUARANTINE else self.meta)
        self.assertEqual((x['initialQuarantineClass'],x['quarantineClass'],x['originClass'],x['samples']),
                         ('absent','browser-marked','exact-loopback',2))
    def test_absence_stays_distinct_and_bounded(self):
        x=self.run_case(lambda _,k:self.q if k==QUARANTINE else None)
        self.assertEqual((x['originClass'],x['quarantineClass'],x['samples']),('absent','browser-marked',8))
    def test_foreign_origin_is_not_retried(self):
        x=self.run_case(lambda _,k:self.q if k==QUARANTINE else plistlib.dumps(['https://example.invalid']))
        self.assertEqual((x['originClass'],x['samples']),('unexpected',1))
    def test_file_changes_never_accepted(self):
        def inspect(_,k):
            self.f.write_bytes(b'changed')
            return self.q if k==QUARANTINE else self.meta
        with self.assertRaisesRegex(ValueError,'^metadata-file-changed$'):self.run_case(inspect)

    def stock(self,f):
        return poll_marker_classes(self.f,self.s,f,lambda:self.clock,self.delay,require_event=True)[2]

    def test_stock_waits_for_linked_event_and_then_rechecks_exact_bytes(self):
        partial=self.q.rsplit(b";",1)[0]+b";"
        x=self.stock(lambda _,k:(partial if not self.state else self.q) if k==QUARANTINE else self.meta)
        self.assertEqual((x["initialQuarantineClass"],x["quarantineClass"],x["samples"]),
                         ("browser-marked-no-event","browser-marked",3))

    def test_stock_refuses_event_that_never_settles(self):
        partial=self.q.rsplit(b";",1)[0]+b";"
        with self.assertRaisesRegex(ValueError,"^stock-marker-event-unsettled$"):
            self.stock(lambda _,k:partial if k==QUARANTINE else self.meta)

    def test_stock_refuses_foreign_origin_without_rebinding(self):
        with self.assertRaisesRegex(ValueError,"^stock-marker-unexpected$"):
            self.stock(lambda _,k:self.q if k==QUARANTINE else plistlib.dumps(["https://example.invalid"]))
        self.assertEqual(self.state,0)

    def test_stock_requires_consecutive_identical_samples_not_class_alone(self):
        alt=self.q[:-1]+b"1"
        x=self.stock(lambda _,k:(self.q if self.state==0 else alt) if k==QUARANTINE else self.meta)
        self.assertEqual(x["samples"],3)
