"""Read bounded counters for a stable census of the owned browser process tree."""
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


def census(browser, renderers, group, driver_pid):
    # Enumeration is valid only in the fresh supervisor-owned PID namespace.
    need(os.getpid()==1,"owned process census requires the namespace supervisor")
    pids=sorted(int(n) for n in os.listdir("/proc") if n.isascii() and n.isdecimal())
    need(4 <= len(pids) <= 34,"private process census exceeded bounds")
    table={}
    for pid in pids:
        if pid in (1,driver_pid):
            continue
        fd=os.open(f"/proc/{pid}",os.O_RDONLY|os.O_NOFOLLOW|os.O_DIRECTORY)
        try:
            parent,start=identity(read(fd,"stat",4096))
            need(read(fd,"cgroup",4096)==("0::"+group+"\n").encode("ascii"),"foreign process scope")
            need(identity(read(fd,"stat",4096))==(parent,start),"process changed during census")
        finally:
            os.close(fd)
        table[pid]=(parent,start)
    root=browser["pid"]
    need(table.get(root)==(driver_pid,browser["start"]),"browser identity or parent changed")
    reported={p["pid"]:p["start"] for p in renderers}
    need(set(reported)<=table.keys() and all(table[pid][1]==start for pid,start in reported.items()),
         "reported renderer was absent from owned census")
    rows=[("browser",browser)]
    for pid in pids:
        if pid in (1,driver_pid,root):
            continue
        seen={pid}
        parent,start=table[pid]
        while parent!=root:
            need(parent in table and parent not in seen and len(seen)<32,"foreign or unowned namespace member")
            seen.add(parent)
            parent=table[parent][0]
        rows.append(("renderer" if pid in reported else "browser-child",{"pid":pid,"start":start}))
    return rows


def sample(browser, renderers, group, driver_pid):
    result=[]
    before=time.monotonic_ns()
    selection=census(browser,renderers,group,driver_pid)
    for role, selected in selection:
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
    need(census(browser,renderers,group,driver_pid)==selection,"owned process census changed during sample")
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
        need(type(rows) is list and renderers+1 <= len(rows) <= 32,"unexpected measured process count")
        keys=[]
        for i,row in enumerate(rows):
            need(type(row) is dict and row.keys()=={"role","pid","start",*GAUGES}
                 and row["role"] in (("browser",) if i==0 else ("renderer","browser-child"))
                 and number(row["pid"],2) and number(row["start"],1),"invalid measured process")
            keys.append((row["role"],row["pid"],row["start"]))
            for name in GAUGES:
                val=row[name]
                need(type(val) is dict,"invalid gauge data")
                if val.get("status")=="observed":
                    need(val.keys()=={"status","value"} and number(val["value"]),"invalid measured gauge")
                else:
                    need(val.keys()=={"status"} and val["status"] in ("unavailable","inaccessible"),
                         "invalid withheld gauge")
        need(sum(role=="renderer" for role,_,_ in keys)==renderers,"unexpected measured renderer count")
        need(len({pid for _,pid,_ in keys})==len(keys),"duplicate measured identity")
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
