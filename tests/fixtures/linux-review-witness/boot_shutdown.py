"""Validate an isolated QEMU monitor stream; never issue VM-control commands."""
import json

CAPABILITIES=b'{"execute":"qmp_capabilities","id":"hub-observer"}\r\n'
CONTRADICTIONS={"RESET","GUEST_PANICKED","STOP"}

def unique(pairs):
    out={}
    for k,v in pairs:
        if k in out:
            raise ValueError("duplicate QMP key")
        out[k]=v
    return out

def verify_qmp(raw, exit_code):
    if exit_code!=0 or not 0<len(raw)<=16384 or not raw.endswith(b"\n"):
        raise ValueError("incomplete QMP evidence")
    lines=raw.split(b"\n")
    if len(lines)>65 or max(map(len,lines))>4096 or any(not x for x in lines[:-1]):
        raise ValueError("invalid QMP framing")
    docs=[json.loads(x,object_pairs_hook=unique) for x in lines[:-1]]
    if not all(type(x) is dict for x in docs) or not isinstance(docs[0].get("QMP"),dict):
        raise ValueError("missing QMP greeting")
    if len(docs)<3 or docs[1]!={"return":{},"id":"hub-observer"}:
        raise ValueError("missing QMP capabilities acknowledgment")
    if any(type(x.get("event")) is not str or x["event"] in CONTRADICTIONS for x in docs[2:]):
        raise ValueError("unexpected or contradictory QMP frame")
    results=[x for x in docs[2:] if x["event"]=="SHUTDOWN"]
    if len(results)!=1 or not isinstance(results[0].get("data"),dict):
        raise ValueError("expected exactly one QMP shutdown")
    data=results[0]["data"]
    if data.get("guest") is not True or data.get("reason")!="guest-shutdown":
        raise ValueError("shutdown was not guest-initiated")
    return True
