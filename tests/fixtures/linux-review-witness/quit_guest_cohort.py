"""Dedicated guest standard-user cohort boundary, not for shared host sessions."""
from pathlib import Path
import os,time
from supervise_quit_exit import start_ticks

def identities():
    uid=os.getuid()
    if uid==0 or uid!=os.geteuid():raise ValueError('dedicated non-root guest user required')
    out=set()
    for entry in Path('/proc').iterdir():
        if not entry.name.isascii() or not entry.name.isdecimal() or int(entry.name)<2:continue
        try:
            if entry.stat().st_uid==uid:out.add((int(entry.name),start_ticks(int(entry.name))))
        except FileNotFoundError:continue
    return out

def wait_for_baseline(baseline,deadline,snapshot=identities):
    if type(baseline) is not frozenset or not 0<deadline-time.monotonic()<=5:
        raise ValueError('invalid private guest cohort deadline or baseline')
    # Two empty samples reduce an edge-of-scan transient. Snapshot must be complete for dedicated UID.
    clean=0
    while time.monotonic()<deadline:
        if snapshot()-baseline:clean=0
        else:
            clean+=1
            if clean==2 and time.monotonic()<=deadline:return str(time.monotonic_ns())
        time.sleep(.02)
    raise ValueError('owned process cohort has not retired')
