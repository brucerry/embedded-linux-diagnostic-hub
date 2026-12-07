"""Read-only, exact-CDHash policy log evidence for an owned CI launch."""
import datetime as dt
import json
import os
import re
import selectors
import subprocess
import time

CDHASH=re.compile("[a-f0-9]{40}")
TICKET=re.compile(r"^ticket not available:\s*[0-9]+/[0-9]+/([a-fA-F0-9]{40})(?:\s|$)")
DENIAL=re.compile(r"^assessment denied(?:\s*[:;]|\s+for\s+)",re.I)
LIMIT=65536
MAX_RECORDS=128

def row_counts(raw, expected):
    if not CDHASH.fullmatch(expected) or len(raw)>LIMIT:
        raise ValueError("policy-record-boundary")
    match=re.compile(r"(?i)(?<![0-9a-f])"+expected+r"(?![0-9a-f])")
    counts={"boundRecords":0,"ticketUnavailable":0,"explicitDenialMarker":0}
    records=0
    for line in raw.splitlines():
        if line.strip() in (b"",b"[",b"]"):
            continue
        records+=1
        if records>MAX_RECORDS:
            raise ValueError("policy-record-count")
        row=json.loads(line)
        if (type(row) is not dict or row.get("subsystem")!="com.apple.syspolicy"
           or row.get("processImagePath")!="/usr/libexec/syspolicyd"):
            continue
        msg=row.get("eventMessage")
        if type(msg) is not str or len(msg)>4096 or not match.search(msg):
            continue
        counts["boundRecords"]+=1
        ticket=TICKET.match(msg)
        if ticket and ticket[1].lower()==expected:
            counts["ticketUnavailable"]+=1
        if DENIAL.match(msg):
            counts["explicitDenialMarker"]+=1
    return dict(counts,status="bound-records-observed" if counts["boundRecords"] else "no-bound-records")

def read_bounded(argv,limit=LIMIT,timeout=8):
    with subprocess.Popen(argv,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,close_fds=True) as p:
        end=time.monotonic()+timeout
        data=bytearray()
        try:
            with selectors.DefaultSelector() as s:
                s.register(p.stdout,selectors.EVENT_READ)
                while True:
                    remain=end-time.monotonic()
                    if remain<=0 or not s.select(remain):
                        raise TimeoutError("policy-query-timeout")
                    chunk=os.read(p.stdout.fileno(),min(8192,limit+1-len(data)))
                    if not chunk:
                        break
                    data+=chunk
                    if len(data)>limit:
                        raise ValueError("policy-output-cap")
            if p.wait(timeout=max(.1,end-time.monotonic()))!=0:
                raise ValueError("policy-read-unsuccessful")
            return bytes(data)
        finally:
            if p.poll() is None:
                p.kill()
                p.wait(timeout=2)

def bound_window(start,end):
    if type(start) is not dt.datetime or type(end) is not dt.datetime or start.tzinfo is not None or end.tzinfo is not None:
        raise ValueError("policy-window-timezone")
    if not 0 < (end-start).total_seconds() <= 100:
        raise ValueError("policy-window-bounds")
    date=lambda x:x.strftime("%Y-%m-%d %H:%M:%S")
    return date(start),date(end)

def sample(start,end,expected):
    try:
        t0,t1=bound_window(start,end)
        if not CDHASH.fullmatch(expected):
            raise ValueError("policy-hash")
        p='subsystem == "com.apple.syspolicy" AND process == "syspolicyd" AND eventMessage CONTAINS[c] "'+expected+'"'
        raw=read_bounded(("/usr/bin/log","show","--style","ndjson","--info","--start",t0,"--end",t1,"--predicate",p))
        return row_counts(raw,expected)
    except (ValueError,TypeError,subprocess.SubprocessError,OSError):
        return {"status":"unavailable"}

def signature_hash(bundle):
    # codesign display writes signature facts to stderr; never return that text.
    from pathlib import Path
    if type(bundle) is not Path and not isinstance(bundle,Path):
        return None
    if not bundle.is_absolute() or bundle.name!="Diagnostic Hub.app":
        return None
    try:
        if bundle.resolve(strict=True)!=bundle:
            return None
        p=subprocess.run(("/usr/bin/codesign","--display","--verbose=4",str(bundle)),capture_output=True,timeout=5)
        if p.returncode or len(p.stderr)>8192 or len(p.stdout)>512:
            return None
        rows=re.findall(r"(?m)^CDHash=([a-f0-9]{40})$",p.stderr.decode("utf-8"))
        return rows[0] if len(rows)==1 else None
    except (ValueError,OSError,subprocess.SubprocessError):
        return None
