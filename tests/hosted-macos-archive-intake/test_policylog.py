import datetime as dt,json,sys,unittest
from policylog import bound_window,read_bounded,row_counts
H="a"*40
def row(m,**overrides):
    return json.dumps(dict(dict(subsystem="com.apple.syspolicy",
        processImagePath="/usr/libexec/syspolicyd",eventMessage=m),**overrides)).encode()
class Policy(unittest.TestCase):
 def test_categories(self):
    r=row_counts(b"\n".join((row("ticket not available: 2/2/"+H),row("assessment denied: "+H),
        row("profile created for "+H),row("ticket not available: 2/2/"+"b"*40),row("assessment denied: f"+H),
        row("assessment denied: "+H,subsystem="other"),row("assessment denied: "+H,processImagePath="/tmp/syspolicyd"))),H)
    self.assertEqual(r,dict(boundRecords=3,ticketUnavailable=1,explicitDenialMarker=1,status="bound-records-observed"))
 def test_absent_and_redacted(self):
    self.assertEqual(row_counts(row("assessment denied: <private>"),H)["status"],"no-bound-records")
 def test_bounds(self):
    with self.assertRaises(ValueError): row_counts(b"x"*65537,H)
    with self.assertRaises(ValueError): row_counts((row("unbound")+b"\n")*129,H)
    with self.assertRaises(ValueError): row_counts(b"{",H)
    start=dt.datetime(2026,12,7,1)
    self.assertEqual(bound_window(start,start+dt.timedelta(seconds=20))[0],"2026-12-07 01:00:00")
    with self.assertRaises(ValueError): bound_window(start,start+dt.timedelta(seconds=101))
 def test_subprocess_bound(self):
    self.assertEqual(read_bounded((sys.executable,"-c","print(1)"),64),b"1\n")
    with self.assertRaises(ValueError): read_bounded((sys.executable,"-c","print('x'*65)"),64)
    with self.assertRaises(ValueError): read_bounded((sys.executable,"-c","raise SystemExit(1)"))
