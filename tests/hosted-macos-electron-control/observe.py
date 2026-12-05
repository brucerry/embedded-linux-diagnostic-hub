"""Publish only bounded evidence from the hosted, controller-owned Electron app."""
import json
import os
from pathlib import Path
import subprocess
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "hosted-macos-archive-intake"))
from sample_stage import observe

def run(*argv, timeout=10):
    return subprocess.run(argv, capture_output=True, timeout=timeout, check=True).stdout

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def launch_identity(row, bundle, image):
    require(row.get("outcome") in {"running-identity-observed", "open-unresolved"}
        and row.get("runtimeBundle") == str(bundle) and row.get("executable") == str(image)
        and type(row.get("pid")) is int and row["pid"] > 1
        and type(row.get("launchEpochMs")) is int and row["launchEpochMs"] > 0,
        "control-launch-identity-unverified")
    return row["pid"], row["launchEpochMs"]

def main():
    work=Path(sys.argv[1]).resolve(strict=True)
    require(sys.platform == "darwin" and work.parent == Path(os.environ["RUNNER_TEMP"]).resolve()
        and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
        and os.environ.get("GITHUB_ACTIONS") == "true"
        and os.environ.get("RUNNER_ARCH") == "ARM64", "unexpected-venue")
    witness=work/"witness"
    bundle=work/"out/mac-arm64/Hub Witness Control.app"
    image=bundle/"Contents/MacOS/Hub Witness Control"
    require(bundle.resolve(strict=True)==bundle and image.resolve(strict=True)==image, "invalid-control-path")
    run("/usr/bin/codesign","--verify","--deep","--strict",str(bundle))
    def gate():
        return run("/usr/sbin/spctl","--status").decode().strip()
    def invoke(*args, timeout=12):
        return json.loads(run(str(witness), *map(str,args),timeout=timeout))
    require(gate()=="assessments enabled","gatekeeper-not-enabled")
    row=invoke("--control-open",bundle,timeout=40)
    pid,birth=launch_identity(row,bundle,image)
    def identity(candidate):
        if candidate != pid:
            return ""
        current=invoke("--process-identity",pid,birth,image)
        return str(bundle) if current=={"outcome":"process-identity-verified"} else ""
    try:
        window=invoke("--observe-window",pid,birth,image)
        require(window=={"outcome":"app-window-observed"},"control-window-unverified")
        result=observe(pid,str(bundle),work,identity=identity,read_gate=gate)
        status=result.get("status")
        require(status in {"main-thread-sample","main-thread-label-not-observed",
            "main-thread-heading-unrecognized","main-thread-frames-unrecognized",
            "thread-headings-unrecognized","main-thread-label-ambiguous"}, "control-sample-unverified")
    finally:
        require(invoke("--quit-observed",pid,birth,image,timeout=22)==
            {"outcome":"normal-quit-observed"},"control-quit-unverified")
    require(gate()=="assessments enabled","gatekeeper-changed")
    print("::notice title=Hub Mac same Electron control::"+json.dumps({
        "electron":"44.5.1","ordinaryCallbackObserved":row["outcome"]=="running-identity-observed",
        "visibleWindowObserved":True,"sample":result,"normalQuitObserved":True,
        "policyUnchanged":True,"releaseAppOpened":False,"gatekeeperQualified":False},separators=(",",":")))

if __name__ == "__main__":
    try:
        main()
    except ValueError as error:
        # ValueError from native parsers is not automatically public evidence.
        msg=str(error)
        print("electron-control-failed:"+ (msg if msg in {
            "unexpected-venue","invalid-control-path","gatekeeper-not-enabled",
            "control-launch-identity-unverified","control-window-unverified",
            "control-sample-unverified","control-quit-unverified","gatekeeper-changed"} else "invalid-native-receipt"),
            file=sys.stderr)
        sys.exit(1)
    except (OSError, subprocess.SubprocessError):
        print("electron-control-failed:native-command",file=sys.stderr)
        sys.exit(1)
