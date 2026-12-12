"""One test-only navigation followed by a bounded read-only probe; never export."""
from time import monotonic, sleep
from observe_export_controls import enter_automation, observe

def probe(pid, start, opener=enter_automation, scan=observe, clock=monotonic, pause=sleep):
    opener(pid, start)
    until=clock()+6
    while clock()<until:
        rows=scan(pid,start)
        headings=[r for r in rows if r[0]=="Stored SSH results" and r[1]=="heading" and r[2]]
        buttons=[r for r in rows if r[0]=="Download QA results" and r[1]=="push button" and r[2] and r[3]]
        if len(headings)>1 or len(buttons)>1:
            raise ValueError("ambiguous accessible export view")
        if headings and buttons:
            return len(rows)
        pause(.2)
    raise TimeoutError("owned export view not observed")

if __name__=="__main__":
    import sys
    if len(sys.argv)!=3 or any(not a.isdecimal() for a in sys.argv[1:]):
        raise SystemExit(2)
    print("GUEST_EXPORT_NAVIGATION_VISIBLE",probe(*map(int,sys.argv[1:])),flush=True)
