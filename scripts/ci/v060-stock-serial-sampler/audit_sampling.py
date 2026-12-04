"""Audit sampling continuity independently of the JavaScript driver."""
import math
import re

PHASES = ("capture", "export", "cleanup", "settle")


def keys(obj, expected):
    return type(obj) is dict and obj.keys() == set(expected)


def time(value):
    assert type(value) in (int, float) and 0 <= value <= 200000 and math.isfinite(value)
    return value


def verify_sampling(trace, digest, receipt):
    assert re.fullmatch(r"[0-9a-f]{64}", digest) and digest == receipt["samplesSHA256"]
    assert keys(trace, ("windows", "timeline"))
    windows, timeline = trace["windows"], trace["timeline"]
    assert type(windows) is list and len(windows) == 4
    assert type(timeline) is list and 8 <= len(timeline) <= 1000
    assert len(timeline) == receipt["sampleCount"]
    edges = {}
    for name, window in zip(PHASES, windows):
        assert keys(window, ("phase", "start", "end")) and window["phase"] == name
        left, right = time(window["start"]), time(window["end"])
        assert left < right and (not edges or next(reversed(edges.values()))[1] == left)
        edges[name] = (left, right)
    last_time, last_phase = -1, -1
    identity = None
    peaks = [0, 0]
    points = {name: [edges[name][0]] for name in PHASES}
    for row in timeline:
        assert keys(row, ("phase", "at", "roles")) and row["phase"] in edges
        phase, at = row["phase"], time(row["at"])
        left, right = edges[phase]
        assert left <= at <= right and at >= last_time and PHASES.index(phase) >= last_phase
        points[phase].append(at)
        last_time, last_phase = at, PHASES.index(phase)
        assert type(row["roles"]) is list and len(row["roles"]) == 2
        ticks = []
        for i, role in enumerate(row["roles"]):
            assert keys(role, ("startTick", "VmRSS", "VmHWM"))
            tick, rss, hwm = role["startTick"], role["VmRSS"], role["VmHWM"]
            assert type(tick) is str and re.fullmatch(r"[0-9]{1,20}", tick)
            assert type(rss) is int and type(hwm) is int and 0 < rss <= hwm < 1 << 53
            assert rss % 1024 == 0 and hwm % 1024 == 0
            ticks.append(tick)
            peaks[i] = max(peaks[i], rss)
        if identity is None:
            identity = ticks
        assert identity == ticks
    assert peaks == receipt["peakRss"]
    assert [r["VmRSS"] for r in timeline[-1]["roles"]] == receipt["quiescentRss"]
    coverage = {}
    for phase, ticks in points.items():
        assert len(ticks) >= 2
        count = len(ticks) - 1
        ticks.append(edges[phase][1])
        gap = math.ceil(max(b - a for a, b in zip(ticks, ticks[1:])))
        assert gap <= 750, f"sample gap {gap} ms in {phase}"
        coverage[phase] = {"maxGapMs": gap, "samples": count}
    assert keys(receipt["sampling"], PHASES)
    for phase, outcome in receipt["sampling"].items():
        assert keys(outcome, ("maxGapMs", "samples")) and all(type(x) is int for x in outcome.values())
        assert outcome == coverage[phase]
    return coverage
