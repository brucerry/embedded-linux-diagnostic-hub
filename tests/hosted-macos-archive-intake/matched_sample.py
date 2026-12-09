"""Bind an existing exact-process macOS sampler to a matched launch age."""
import subprocess
import time
from matched_elapsed import EARLY_NS, LATE_NS, TARGET_NS, expected_sample_start, read_clock, receipt

SETUP_LEAD_NS=1_500_000_000
PAIR_DELTA_NS=500_000_000
EVIDENCED_STATES={'main-thread-sample','thread-headings-unrecognized',
                  'main-thread-label-ambiguous','main-thread-heading-unrecognized',
                  'main-thread-label-not-observed','main-thread-frames-unrecognized'}

def sample_at_launch_age(sampler, pid, label, folder, epoch, *, identity, read_gate,
                         monotonic_ns=time.monotonic_ns, wall_ns=time.time_ns,
                         sleep=time.sleep, run=subprocess.run):
    try:
        baseline=read_clock(monotonic_ns,wall_ns)
        due=expected_sample_start(epoch,baseline,baseline)
        delay=max(0,due-baseline.mono_ns-SETUP_LEAD_NS)
        if delay:
            sleep(delay/1_000_000_000)
        fields=None
        def timed_run(*args,**kwargs):
            nonlocal fields
            if fields is not None:
                raise ValueError("diagnostic-repeated-sample")
            check=read_clock(monotonic_ns,wall_ns)
            target=expected_sample_start(epoch,baseline,check)
            delay=max(0,target-monotonic_ns())
            if delay:
                sleep(delay/1_000_000_000)
            if identity(pid)!=label or read_gate()!="assessments enabled":
                raise ValueError("diagnostic-prelaunch-identity")
            check=read_clock(monotonic_ns,wall_ns)
            actual=monotonic_ns()
            fields=dict(launch_ms=epoch,baseline=baseline,check=check,actual_start_ns=actual)
            # The native sampler still independently verifies identity and policy after sampling.
            probe=receipt(**fields,identity_before=True,identity_after=True,
                          policy_before="assessments enabled",policy_after="assessments enabled")
            assert probe["releaseAcceptance"] is False
            return run(*args,**kwargs)
        if monotonic_ns()>due+LATE_NS:
            return {"status":"matched-sample-window-missed"}
        result=sampler(pid,label,folder,identity=identity,read_gate=read_gate,run=timed_run,diagnostic_shape=True)
        if result.get("status") not in EVIDENCED_STATES or fields is None:
            return result
        after=read_clock(monotonic_ns,wall_ns)
        expected_sample_start(epoch,baseline,after)
        timing=receipt(**fields,identity_before=True,identity_after=identity(pid)==label,
                       policy_before="assessments enabled",policy_after=read_gate())
        return {**result,"timing":timing}
    except (OSError, ValueError, subprocess.SubprocessError):
        return {"status":"matched-sample-unverified"}

def compare_sample_age(a,b):
    if not all(type(x) is dict and x.get("status") in EVIDENCED_STATES for x in (a,b)):
        return {"status":"not-comparable","releaseAcceptance":False}
    ts=[x.get("timing") for x in (a,b)]
    if not all(type(t) is dict and t.get("status")=="matched-start-only" and
               t.get("releaseAcceptance") is False and
               type(t.get("targetElapsedNs")) is int and
               type(t.get("launchElapsedNs")) is int and
               type(t.get("uncertaintyNs")) is int and 0 < t["uncertaintyNs"] <= 11_000_000 and
               t["targetElapsedNs"]==TARGET_NS and
               TARGET_NS-EARLY_NS+t["uncertaintyNs"] <= t["launchElapsedNs"] <= TARGET_NS+LATE_NS-t["uncertaintyNs"]
               for t in ts):
        return {"status":"not-comparable","releaseAcceptance":False}
    x,y=ts
    delta=abs(x["launchElapsedNs"]-y["launchElapsedNs"])
    if x["targetElapsedNs"]!=y["targetElapsedNs"] or delta+x["uncertaintyNs"]+y["uncertaintyNs"]>PAIR_DELTA_NS:
        return {"status":"not-comparable","releaseAcceptance":False}
    if not all(r["status"]=="main-thread-sample" for r in (a,b)):
        return {"status":"not-comparable","collectionWindowMatched":True,
                "sampleStates":[a["status"],b["status"]],
                "elapsedNs":[x["launchElapsedNs"],y["launchElapsedNs"]],
                "deltaNs":delta,"releaseAcceptance":False}
    return {"status":"matched-time-diagnostic","elapsedNs":[x["launchElapsedNs"],y["launchElapsedNs"]],
            "deltaNs":delta,"releaseAcceptance":False}
