"""Read bounded process memory counters for selected owned browser/renderer PIDs only."""
import os, time, re

from linux_observer import read, identity
from renderer_proof import need, number

GAUGES = {"pssKiB": ("smaps_rollup", "Pss"), "rssKiB": ("status", "VmRSS")}


def gauge(fd, filename, label):
    try:
        raw = read(fd, filename, 16384).decode("ascii")
    except PermissionError:
        return {"status": "inaccessible"}
    except FileNotFoundError:
        return {"status": "unavailable"}
    vals = [ln.split(":",1)[1].strip() for ln in raw.splitlines() if ln.startswith(label+":")]
    if not vals:
        return {"status": "unavailable"}
    need(len(vals)==1, "duplicate memory gauge")
    m = re.fullmatch(r"(0|[1-9][0-9]{0,17})\s+kB",vals[0])
    need(m is not None, "invalid memory gauge")
    return {"status":"observed","value":int(m[1])}


def sample(browser, renderers, group):
    result=[]
    before=time.monotonic_ns()
    for role, selected in [("browser", browser), *(("renderer", p) for p in renderers)]:
        fd=os.open(f"/proc/{selected['pid']}",os.O_RDONLY|os.O_NOFOLLOW|os.O_DIRECTORY)
        try:
            start=identity(read(fd,"stat",4096))
            need(start[1]==selected['start'], "process changed before memory read")
            need(read(fd,'cgroup',4096)==('0::'+group+'\n').encode('ascii'),"foreign measurement scope")
            gauges={key:gauge(fd,*spec) for key,spec in GAUGES.items()}
            need(identity(read(fd,"stat",4096))==start,"process changed after memory read")
        finally:
            os.close(fd)
        result.append(dict(role=role,pid=selected['pid'],start=selected['start'],**gauges))
    values={k: [x[k].get("value") for x in result] for k in GAUGES}
    return {"t0NS":before,"t1NS":time.monotonic_ns(),"rows":result,
            "selectedPssKiB":sum(values["pssKiB"]) if None not in values["pssKiB"] else None,
            "selectedRssKiB":sum(values["rssKiB"]) if None not in values["rssKiB"] else None}


def validate(samples, renderers):
    need(type(samples) is list and len(samples)==2 and number(renderers,1) and renderers<=32,
         "invalid memory sample count")
    expected=None
    previous=0
    for sample in samples:
        need(type(sample) is dict and sample.keys()=={"t0NS","t1NS","rows","selectedPssKiB","selectedRssKiB"},
             "unexpected sample shape")
        need(number(sample["t0NS"],1) and number(sample["t1NS"],1)
             and previous<sample["t0NS"]<=sample["t1NS"],"invalid sample ordering")
        previous=sample["t1NS"]
        rows=sample["rows"]
        need(type(rows) is list and len(rows)==renderers+1,"unexpected measured process count")
        keys=[]
        for i,row in enumerate(rows):
            need(type(row) is dict and row.keys()=={"role","pid","start",*GAUGES}
                 and row["role"]==("browser" if i==0 else "renderer")
                 and number(row["pid"],2) and number(row["start"],1),"invalid measured process")
            keys.append((row["pid"],row["start"]))
            for name in GAUGES:
                val=row[name]
                need(type(val) is dict,"invalid gauge data")
                if val.get("status")=="observed":
                    need(val.keys()=={"status","value"} and number(val["value"]),"invalid measured gauge")
                else:
                    need(val.keys()=={"status"} and val["status"] in ("unavailable","inaccessible"),
                         "invalid withheld gauge")
        need(len({pid for pid,_ in keys})==len(keys),"duplicate measured identity")
        need(expected is None or keys==expected,"measurement processes changed")
        expected=keys
        for key,total in (("pssKiB","selectedPssKiB"),("rssKiB","selectedRssKiB")):
            vals=[x[key].get("value") for x in rows]
            expected_total=sum(vals) if None not in vals else None
            need((expected_total is None and sample[total] is None) or
                 (number(sample[total]) and sample[total]==expected_total),"memory sum mismatch")
        need(sample["selectedRssKiB"] is not None or sample["selectedPssKiB"] is not None,
             "no complete selected-process measurement")
    return True
