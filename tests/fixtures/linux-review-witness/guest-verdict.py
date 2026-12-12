from pathlib import Path
import json,re,sys

PREFIX=('HUB_GUEST_TEST_ROOT_0755_VERIFIED', 'GUEST_EPHEMERAL_MACHINE_ID_READY', 'GUEST_RUNTIME_MANIFEST_REHASHED', 'GUEST_X11_XCB_RUNTIME_PROVIDER_VERIFIED', 'GUEST_X11_COOKIE_CHECKS_PASSED', 'GUEST_ISOLATED_WINDOW_MANAGER_READY', 'GUEST_OWNED_MODAL_FOCUS_PREFLIGHT_PASSED', 'GUEST_MODAL_OBSERVER_RETIRED_DISPLAY_EMPTY', 'GUEST_PRIVATE_SOFTWARE_GLX_CONTEXT_VERIFIED 1 4', 'GUEST_FONTCONFIG_SYSTEM_FONT_VERIFIED', 'GUEST_AUTHENTIC_HOST_INSTALL_RECORDS', 'GUEST_SCHEMA_FILE_CHECK_PASSED', 'GUEST_PRIVATE_A11Y_BOOT_READY', 'GUEST_PRIVATE_A11Y_STATUS', 'INSTALLED_CONTROLLER_ENTERED', 'INSTALLED_METADATA_AND_PAYLOAD_ADMITTED')
LANE=('INSTALLED_PRIVATE_DISPLAY_ADMITTED', 'INSTALLED_APPRUN_CHILD_STARTED', 'INSTALLED_HUB_MAPPED_PID_AND_EXECUTABLE_VERIFIED', 'GUEST_RENDERER_PID_NAMESPACE_AND_SECCOMP_VERIFIED', 'INSTALLED_HUB_ORDINARY_CLOSE_AND_PROCESS_RETIREMENT_VERIFIED')
TAIL=('HUB_GUEST_X11_AUTH_READY',)
MARKER="GUEST_PAIRED_REGISTRY "
MEM="GUEST_EXACT_TWO_PROCESS_MEMORY"
EXPECTED=(*PREFIX,*LANE[:-1],MEM+" stock",LANE[-1],*LANE[:-1],MEM+" minimal",LANE[-1],MARKER.strip(),*TAIL)
RUNTIME="9155dd17c16f0edeaadb74db4fd91e2730511cca83e8b130d59bab57aa4d4e4b"
SAMPLE=re.compile(r"GUEST_REGISTRY_OWNERSHIP ([0-8] [0-8] [0-8] [0-8] [0-2] [0-2] [0-2])")

def unique(items):
    o={}
    for k,v in items:
        if k in o: raise ValueError("duplicate paired evidence")
        o[k]=v
    return o

def verify(raw,code):
    if code != 0 or not 0<len(raw)<=65536: raise ValueError("paired VM exit or size")
    lines=raw.decode("utf-8","replace").splitlines()
    if any("REFUSED" in l or "SYNTHETIC_RECORDS" in l or "EARLY_EXIT" in l for l in lines):
        raise ValueError("contradictory evidence")
    if not lines or not re.fullmatch(r"\[\s*\d+\.\d+\] reboot: Power down",lines[-1]):
        raise ValueError("paired VM retirement absent")
    status_prefix="GUEST_PRIVATE_A11Y_STATUS "
    status=[l for l in lines if l.startswith(status_prefix) or l==status_prefix.strip()]
    if len(status)!=1 or not re.fullmatch(r"GUEST_PRIVATE_A11Y_STATUS (true|false|unavailable) (true|false|unavailable)",status[0]):
        raise ValueError("missing or invalid private status")
    mem_lines=[l for l in lines if l.startswith(MEM)]
    matches=[re.fullmatch(MEM+r" (stock|minimal) (observed|unavailable)",l) for l in mem_lines]
    if len(matches)!=2 or not all(matches) or [m[1] for m in matches]!=["stock","minimal"]:
        raise ValueError("missing or invalid exact memory probe receipt")
    memory={l:MEM+" "+m[1] for l,m in zip(mem_lines,matches)}
    cues=tuple(MARKER.strip() if l.startswith(MARKER) else status_prefix.strip() if l==status[0] else memory.get(l,l)
               for l in lines if l in EXPECTED or l.startswith(MARKER) or l==status[0] or l in memory)
    if cues!=EXPECTED: raise ValueError("missing or conflicting lane witnesses")
    s=next(l[len(MARKER):] for l in lines if l.startswith(MARKER))
    if len(s)>1024: raise ValueError("paired receipt too large")
    j=json.loads(s,object_pairs_hook=unique)
    if type(j) is not dict or j.keys()!={"stock","minimal","files","runtime"} or j["files"]!=81 or j["runtime"]!=RUNTIME:
        raise ValueError("paired installed runtime mismatch")
    pids=set()
    samples=[]
    for k in ("stock","minimal"):
        v=j[k]
        if type(v) is not dict or v.keys()!={"pid","start","line"}:
            raise ValueError("paired lane identity")
        if type(v["pid"]) is not int or not 1<v["pid"]<4194305 or type(v["start"]) is not int or not 0<v["start"]<2**64 or v["pid"] in pids:
            raise ValueError("paired process identity")
        pids.add(v["pid"])
        m=SAMPLE.fullmatch(v["line"]) if type(v["line"]) is str else None
        if not m or sum(map(int,m[1].split()[:4]))>8: raise ValueError("paired bounded observation")
        samples.append(m[1])
    return "stock "+samples[0]+"; minimal "+samples[1]+"; status "+status[0][len(status_prefix):]+"; memory stock "+matches[0][2]+" minimal "+matches[1][2]

def failure_witness(raw, code):
    lines=raw[:65536].decode("utf-8","replace").splitlines()
    observed=[x for x in lines if x in EXPECTED or x.startswith(MARKER)]
    stage_pattern=re.compile(r"GUEST_PAIRED_STAGE (prepare-control|copy-metadata|empty-before-stock|stock|empty-after-stock|rotate-state|minimal|empty-after-minimal)")
    stages=[m[1] for line in lines if (m:=stage_pattern.fullmatch(line))]
    last=stages[-1] if stages else "unrecorded"
    trace_n=len(observed)
    n=sum(x=="INSTALLED_HUB_ORDINARY_CLOSE_AND_PROCESS_RETIREMENT_VERIFIED" for x in observed)
    ns=sum(x=="GUEST_RENDERER_PID_NAMESPACE_AND_SECCOMP_VERIFIED" for x in observed)
    start=sum(x=="INSTALLED_APPRUN_CHILD_STARTED" for x in observed)
    mapped=sum(x=="INSTALLED_HUB_MAPPED_PID_AND_EXECUTABLE_VERIFIED" for x in observed)
    # No untrusted string, log line, app argument or path reaches this notice.
    known=(("EARLY_EXIT","INSTALLED_EARLY_EXIT "),
        ("SCOPE_REFUSED","private guest scope required"),
        ("EMPTY_STOCK","registry not empty before stock"),
        ("EMPTY_BETWEEN","registry not empty after stock"),
        ("EMPTY_MINIMAL","registry not empty after control"),
        ("STOCK_FILES","stock inventory does not match"),
        ("CONTROL_FILES","unexpected lane difference"),
        ("PROFILE","expected fresh per-lane app profile"),
        ("CHILD_NAMESPACE","renderer PID namespace and seccomp not independently observed"),
        ("PROCESS_CLOSE","ordinary window close did not exit cleanly"),
        ("WINDOW_RETIREMENT","owned processes or window retained"),
        ("NO_WINDOW","no stable mapped installed window"),
        ("REGISTRY_WITNESS","no valid passive registry observation"))
    reasons=[tag for tag,frag in known if any(frag in x for x in lines)]
    if not reasons:
        reasons=["UNCLASSIFIED"]
    return (f"code={code} cues={trace_n} starts={start} mapped={mapped} sandboxed={ns} "
            f"retired={n} last={last} reasons={','.join(reasons)}")

if __name__=="__main__":
    p=Path(sys.argv[1])
    if not p.is_file() or p.is_symlink(): raise ValueError("paired guest receipt not regular")
    with p.open("rb") as f:r=f.read(65537)
    code=int(sys.argv[2])
    try:
        verdict=verify(r,code)
    except ValueError:
        print("::error title=Paired registry progress::"+failure_witness(r,code),flush=True)
        raise
    print("::notice title=Stock and minimal Linux registry::"+verdict,flush=True)
    print("GENUINE_INSTALLED_LINUX_LAUNCH_AND_GUEST_RETIREMENT_VERIFIED",flush=True)
