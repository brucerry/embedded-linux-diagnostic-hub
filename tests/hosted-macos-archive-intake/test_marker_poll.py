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

    def test_first_open_waits_for_late_nonempty_event(self):
        no_event=self.q.rsplit(b";",1)[0]+b";"
        read=lambda _,k: (self.q if self.state else no_event) if k==QUARANTINE else self.meta
        _,_,x=poll_marker_classes(self.f,self.s,read,lambda:self.clock,self.delay,first_open=True)
        self.assertEqual((x["initialQuarantineClass"],x["quarantineClass"],x["samples"],x["launchMetadataSettled"]),
                         ("browser-marked-no-event","browser-marked",3,True))

    def test_first_open_nonempty_event_must_stay_stable(self):
        def read(_,k):
            if k!=QUARANTINE:return self.meta
            return self.q if self.state%2 else self.q[:-1]+b"1"
        _,_,x=poll_marker_classes(self.f,self.s,read,lambda:self.clock,self.delay,first_open=True)
        self.assertEqual(x["quarantineClass"],"browser-marked")
        self.assertFalse(x["launchMetadataSettled"])

    def test_first_open_no_event_not_settled_but_legacy_distinct(self):
        no_event=self.q.rsplit(b";",1)[0]+b";"
        read=lambda _,k:no_event if k==QUARANTINE else self.meta
        _,_,x=poll_marker_classes(self.f,self.s,read,lambda:self.clock,self.delay,first_open=True)
        self.assertFalse(x["launchMetadataSettled"])
        self.assertGreater(x["samples"],1)
        self.assertEqual(self.run_case(read)["quarantineClass"],"browser-marked-no-event")
