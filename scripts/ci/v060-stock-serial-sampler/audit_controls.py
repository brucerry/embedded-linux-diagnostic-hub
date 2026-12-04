"""Refusal controls for the independent sampler audit."""
import copy
import hashlib
import json

import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("audit_sampling", Path(__file__).resolve().with_name("audit_sampling.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
PHASES, verify_sampling = audit.PHASES, audit.verify_sampling


def digest(x):
    return hashlib.sha256(json.dumps(x, sort_keys=True).encode()).hexdigest()


rows, windows = [], []
roles = [dict(startTick=str(200+i), VmRSS=(10+i)*1024, VmHWM=15*1024) for i in range(2)]
for n, phase in enumerate(PHASES):
    left = n*1000
    windows.append(dict(phase=phase, start=left, end=left+1000))
    for gap in (0, 250, 500, 750):
        rows.append(dict(phase=phase, at=left+gap, roles=copy.deepcopy(roles)))
trace = dict(windows=windows, timeline=rows)
receipt = dict(samplesSHA256=digest(trace), sampleCount=len(rows),
               peakRss=[r["VmRSS"] for r in roles], quiescentRss=[r["VmRSS"] for r in roles],
               sampling={p: dict(maxGapMs=250, samples=4) for p in PHASES})
assert verify_sampling(trace, digest(trace), receipt) == receipt["sampling"]


def reject(edit, rebind=True):
    t, r = copy.deepcopy(trace), copy.deepcopy(receipt)
    edit(t, r)
    if rebind:
        r["samplesSHA256"] = digest(t)
    try:
        verify_sampling(t, digest(t), r)
    except (AssertionError, ValueError, KeyError):
        return
    raise AssertionError("incorrectly admitted bad sample evidence")


reject(lambda t,r: t["timeline"][4].update(at=1001), rebind=False)
reject(lambda t,r: r.update(sampleCount=15))
reject(lambda t,r: r["sampling"]["capture"].update(maxGapMs=249))
reject(lambda t,r: r["sampling"]["settle"].update(samples=True))
reject(lambda t,r: r["sampling"]["settle"].update(extraneous=1))
reject(lambda t,r: t["windows"][2].update(start=2001))
reject(lambda t,r: t["timeline"][4].update(at=999))
reject(lambda t,r: t["timeline"][5]["roles"][0].update(startTick="201"))
reject(lambda t,r: t["timeline"][5]["roles"][0].update(VmHWM=1))
reject(lambda t,r: r.update(peakRss=[1,2]))
reject(lambda t,r: r.update(quiescentRss=[1,2]))
def export_starved(t,r):
    t["timeline"]=[x for x in t["timeline"] if x["phase"]!="export" or x["at"]==1000]
    r["sampleCount"]=13
    r["sampling"]["export"]=dict(maxGapMs=1000,samples=1)
reject(export_starved)
print("12 sampling receipt refusals and one positive control")
