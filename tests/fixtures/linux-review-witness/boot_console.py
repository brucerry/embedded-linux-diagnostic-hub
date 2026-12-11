"""Bounded diagnostic-console capture: no payload or raw log publication."""
from boot_profile import BODY_ERRORS,BODY_SOURCES
import os
import selectors
import signal
import subprocess
import time

MARKERS=tuple(x.encode("ascii") for x in (
    "HUB_GUEST_TEST_ROOT_0755_VERIFIED", "GUEST_RUNTIME_MANIFEST_REHASHED",
    "GUEST_X11_COOKIE_CHECKS_PASSED", "GUEST_AUTHENTIC_HOST_INSTALL_RECORDS",
    "HUB_COOPERATIVE_PROFILE_DISPATCH", "HUB_COOPERATIVE_GUEST_DIAGNOSTIC_ONLY",
    "HUB_GUEST_X11_AUTH_READY"))
REFUSED=b"HUB_GUEST_X11_REFUSED"
STOP_TAGS={b"HUB_COOPERATIVE_DIAGNOSTIC_STOP_PROFILE":"PROFILE",
           b"HUB_COOPERATIVE_DIAGNOSTIC_STOP_BODY":"BODY"}

def capture(argv, *, deadline_seconds=150, byte_cap=65536, on_child=None):
    raw=bytearray()
    end=time.monotonic()+deadline_seconds
    with subprocess.Popen(argv,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT,start_new_session=True) as p:
        try:
            if on_child is not None:
                on_child(p.pid,end)
            with selectors.DefaultSelector() as selector:
                selector.register(p.stdout,selectors.EVENT_READ)
                while True:
                    wait=end-time.monotonic()
                    if wait<=0 or not selector.select(wait):
                        raise TimeoutError("guest diagnostic timed out")
                    block=os.read(p.stdout.fileno(),min(4096,byte_cap+1-len(raw)))
                    if not block:
                        break
                    raw.extend(block)
                    if len(raw)>byte_cap:
                        raise ValueError("guest diagnostic console exceeds cap")
            wait=end-time.monotonic()
            if wait<=0:
                raise TimeoutError("guest diagnostic timed out after console exit")
            return p.wait(timeout=wait),bytes(raw)
        finally:
            if p.poll() is None:
                try: os.killpg(p.pid,signal.SIGKILL)
                except ProcessLookupError: pass
                p.wait(timeout=2)

def milestone_state(raw):
    if len(raw)>65536:
        raise ValueError("guest diagnostic console exceeds cap")
    lines=raw.splitlines()
    actual=[line for line in lines if line in MARKERS]
    i=0
    for a,b in zip(actual,MARKERS):
        if a!=b: break
        i+=1
    exact=tuple(actual)==MARKERS
    stops=[STOP_TAGS[x] for x in lines if x in STOP_TAGS]
    units={x.encode("ascii") for x in (*BODY_SOURCES.values(),"UNKNOWN")}
    reasons={x.encode("ascii") for x in (*BODY_ERRORS.values(),"TIMEOUT","IMPORT","FILE_MISSING",
             "PERMISSION","EXIT","SYSTEM_IO","VALUE","OTHER")}
    details=[x.split(b" ") for x in lines if x.startswith(b"HUB_COOPERATIVE_BODY_DETAIL ")]
    detail="NONE"
    if details:
        detail="AMBIGUOUS"
        if len(details)==1 and len(details[0])==3 and details[0][1] in units and details[0][2] in reasons:
            detail=b":".join(details[0][1:]).decode("ascii")
    kinds={b'RUNNING',b'EXIT_ZERO',b'SIGNAL',b'EXIT_NONZERO'}
    witness=[x.split(b" ") for x in lines if x.startswith(b"HUB_COOPERATIVE_PREARM_EXIT ")]
    prearm="NONE"
    if witness:
        prearm="AMBIGUOUS"
        if (detail in {"ARM_EXCHANGE:ARM_NO_BYTES","ARM_EXCHANGE:ARM_TRUNCATED"} and
            len(witness)==1 and len(witness[0])==2 and witness[0][1] in kinds):
            prearm=witness[0][1].decode("ascii")
    prefix=b"HUB_COOPERATIVE_LOADER "
    rows=[(i,line[len(prefix):]) for i,line in enumerate(lines) if line.startswith(prefix)]
    loader="NONE"
    if rows:
        loader="AMBIGUOUS"
        if len(rows)==1:
            index,value=rows[0]
            dispatch=b"HUB_COOPERATIVE_PROFILE_DISPATCH"
            completion=b"HUB_COOPERATIVE_GUEST_DIAGNOSTIC_ONLY"
            if (value in {b"BOTH_RESOLVE",b"BUNDLED_PATH_REQUIRED",b"NO_BUNDLED_LIBS",b"PACKAGED_UNRESOLVED"} and
                lines.count(dispatch)==1 and lines.index(dispatch)<index and
                (completion not in lines or index<lines.index(completion))):
                loader=value.decode("ascii")
    phase_prefix=b"HUB_COOPERATIVE_LAUNCHER_LAST "
    phases=[(i,line[len(phase_prefix):]) for i,line in enumerate(lines) if line.startswith(phase_prefix)]
    stage="NONE"
    stage_kinds={b"NONE",b"JS_ENTRY",b"RUNTIME_READY",b"DESCRIPTOR_READY",b"NATIVE_READY",
                 b"INSPECT_PROC_OWNER",b"INSPECT_PROC_UNREADABLE",b"INSPECT_DIRECTORY",b"INSPECT_HOST_IDENTITY",
                 b"INSPECT_JOURNAL",b"INSPECT_DEADLINE",b"INSPECT_OTHER",b"DRIVER_READY",b"REVIEW_INSPECTED",b"PROMPT_ENTERED",b"REVIEW_CONFIRMED",b"LAUNCH_ENTERED"}
    if phases:
        stage="AMBIGUOUS"
        if len(phases)==1 and len(rows)==1:
            where,phase=phases[0]
            completion=b"HUB_COOPERATIVE_GUEST_DIAGNOSTIC_ONLY"
            if (phase in stage_kinds and rows[0][0]<where and
                (completion not in lines or where<lines.index(completion))):
                stage=phase.decode("ascii")
    return {"last":MARKERS[i-1].decode("ascii") if i else "NONE",
            "expected":MARKERS[i].decode("ascii") if i<len(MARKERS) else "END",
            "observed":actual[i].decode("ascii") if i<len(actual) else "END",
            "refused":REFUSED in lines,
            "stop":stops[0] if len(stops)==1 else ("AMBIGUOUS" if stops else "NONE"),
            "detail":detail,"prearm":prearm,"loader":loader,"launcher":stage,
            "valid":exact and REFUSED not in lines and not stops and not details and not witness and
                    loader in {"BOTH_RESOLVE","BUNDLED_PATH_REQUIRED","NO_BUNDLED_LIBS"} and stage=="LAUNCH_ENTERED"}

def verify(exit_code, raw):
    if exit_code!=0:
        raise ValueError("guest diagnostic did not finish cleanly")
    report=milestone_state(raw)
    if not report["valid"]:
        raise ValueError("guest diagnostic milestones missing, duplicated or out of order")
    return len(MARKERS)
