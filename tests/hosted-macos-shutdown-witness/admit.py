"""Admit a scoped installed-app process witness, not Gatekeeper or release approval."""
from pathlib import PurePosixPath


def require(condition):
    if not condition:
        raise ValueError("macOS shutdown witness is incomplete or not bound")


def admit(baseline, capture):
    arch = capture.get("arch")
    require(arch in baseline["lanes"] and capture.get("source") == baseline["source"])
    lane = baseline["lanes"][arch]
    for field in ("archiveSHA256", "executableSHA256", "asarSHA256"):
        require(capture.get(field) == lane[field])
    bundle = capture["bundle"]
    require(type(bundle) is str and bundle.startswith("/") and not bundle.startswith("//")
            and str(PurePosixPath(bundle)) == bundle and ".." not in PurePosixPath(bundle).parts
            and bundle.endswith("/Diagnostic Hub.app"))
    require(capture["scope"] == "disposable_hosted_macos" and capture["nativeArch"] == arch
            and capture["quitRequestedByApp"] is True and type(capture["exitCode"]) is int
            and capture["exitCode"] == 0 and capture["exitSignal"] is None
            and capture["forceCleanupUsed"] is False)
    def owned(snapshot):
        require(snapshot["enumerationComplete"] is True and snapshot["ambiguousOwnedIdentity"] is False
                and type(snapshot["ms"]) is int and snapshot["ms"] >= 0
                and type(snapshot["rows"]) is list and len(snapshot["rows"]) <= 96)
        out = {}
        for row in snapshot["rows"]:
            require(type(row["pid"]) is int and row["pid"] > 0 and row["pid"] not in out
                    and type(row["birthUsec"]) is int and row["birthUsec"] > 0)
            path = row["image"]
            require(type(path) is str and path.startswith(bundle+"/Contents/")
                    and str(PurePosixPath(path)) == path and ".." not in PurePosixPath(path).parts)
            out[row["pid"]] = (row["birthUsec"], path)
        return out
    require(not owned(capture["beforeLaunch"]))
    live = owned(capture["whileOpen"])
    app = capture["app"]
    require(type(app["pid"]) is int and type(app["birthUsec"]) is int
            and live.get(app["pid"]) == (app["birthUsec"], bundle+"/Contents/MacOS/Diagnostic Hub")
            and len(live) > 1)
    require(any(" Helper" in basename for _, image in live.values()
                for basename in [PurePosixPath(image).name]))
    end = capture["postExit"]
    require(type(end) is list and 4 <= len(end) <= 40)
    times = [capture["beforeLaunch"]["ms"], capture["whileOpen"]["ms"], capture["normalExitMs"]]
    require(all(type(t) is int for t in times) and times[0] < times[1] < times[2])
    for tick in end:
        require(not owned(tick) and times[-1] < tick["ms"])
        times.append(tick["ms"])
    require(times[3] - times[2] <= 1000 and all(0 < y-x <= 1000 for x,y in zip(times[3:],times[4:]))
            and times[-1]-times[3] >= 2000 and times[-1]-times[2] <= 20000)
    return {"arch":arch,"knownArchiveMatch":True,"appShutdownWitness":True,
            "helpersObserved":len(live)-1,"gatekeeperQualified":False,"releaseAcceptance":False}
