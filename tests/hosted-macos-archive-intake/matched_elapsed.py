"""Private hosted-Mac diagnostic only; not first-open or signing acceptance."""
from dataclasses import dataclass

TARGET_NS = 75_000_000_000
EARLY_NS = 250_000_000
LATE_NS = 2_000_000_000
MAX_CLOCK_DRIFT_NS = 100_000_000
MAX_CLOCK_READ_NS = 20_000_000

@dataclass(frozen=True)
class Clock:
    mono_ns: int
    wall_ns: int
    uncertainty_ns: int

def read_clock(monotonic_ns, wall_ns):
    left = monotonic_ns()
    now = wall_ns()
    right = monotonic_ns()
    if not all(type(i) is int and i > 0 for i in (left, now, right)):
        raise ValueError("diagnostic-clock-input")
    if not 0 <= right-left <= MAX_CLOCK_READ_NS:
        raise ValueError("diagnostic-clock-width")
    return Clock((left+right)//2, now, (right-left+1)//2)

def expected_sample_start(launch_ms, baseline, check):
    if type(launch_ms) is not int or launch_ms <= 0:
        raise ValueError("diagnostic-launch-epoch-invalid")
    if not isinstance(baseline, Clock) or not isinstance(check, Clock):
        raise ValueError("diagnostic-clock-type")
    if (check.mono_ns < baseline.mono_ns
        or abs((check.wall_ns-baseline.wall_ns)-(check.mono_ns-baseline.mono_ns))
             + check.uncertainty_ns + baseline.uncertainty_ns > MAX_CLOCK_DRIFT_NS):
        raise ValueError("diagnostic-clock-discontinuity")
    elapsed_ns=baseline.wall_ns-launch_ms*1_000_000
    if elapsed_ns < 0:
        raise ValueError("diagnostic-launch-after-observation")
    return baseline.mono_ns + TARGET_NS-elapsed_ns

def receipt(*, launch_ms, baseline, check, actual_start_ns, identity_before,
            identity_after, policy_before, policy_after):
    if identity_before is not True or identity_after is not True:
        raise ValueError("diagnostic-process-unverified")
    if (policy_before, policy_after) != ("assessments enabled",)*2:
        raise ValueError("diagnostic-policy-unverified")
    due=expected_sample_start(launch_ms, baseline, check)
    if type(actual_start_ns) is not int or actual_start_ns < check.mono_ns:
        raise ValueError("diagnostic-sample-start-invalid")
    delta=actual_start_ns-due
    uncertainty=baseline.uncertainty_ns+1_000_000
    if not -EARLY_NS <= delta-uncertainty or not delta+uncertainty <= LATE_NS:
        raise ValueError("diagnostic-sample-start-outside-window")
    return {"status":"matched-start-only","targetElapsedNs":TARGET_NS,
            "launchElapsedNs":TARGET_NS+delta,"uncertaintyNs":uncertainty,
            "releaseAcceptance":False}
