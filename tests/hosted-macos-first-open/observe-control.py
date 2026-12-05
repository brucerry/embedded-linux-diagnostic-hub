"""Run a purpose-built, local AppKit control only on a hosted macOS runner."""
import json
import os
from pathlib import Path
import plistlib
import subprocess
import sys

def verify_row(row, image, bundle):
    if (row.get("outcome")!="running-identity-observed" or
        row.get("executable")!=str(image) or row.get("runtimeBundle")!=str(bundle) or
        type(row.get("pid")) is not int or row["pid"]<=1 or
        type(row.get("launchEpochMs")) is not int or row["launchEpochMs"]<=0):
        raise ValueError("control-launch-identity-unverified")
    return str(row["pid"]),str(row["launchEpochMs"]),str(image)

def main():
    if (sys.platform!="darwin" or os.environ.get("RUNNER_ENVIRONMENT")!="github-hosted" or
        os.environ.get("GITHUB_ACTIONS")!="true"):
        raise ValueError("unsupported-venue")
    witness,root=map(Path,sys.argv[1:])
    root=root.resolve(strict=True)
    if witness!=root/"witness" or root.parent!=Path(os.environ["RUNNER_TEMP"]).resolve(strict=True):
        raise ValueError("unexpected-control-directory")
    bundle=root/"Hub Witness Control.app"
    image=bundle/"Contents/MacOS/WitnessControl"
    image.parent.mkdir(parents=True)
    def native(argv,deadline):
        return subprocess.run(argv,check=True,capture_output=True,timeout=deadline).stdout
    def invoke(*argv,deadline):
        return json.loads(native([str(witness),*argv],deadline))
    def enabled():
        q=subprocess.run(["/usr/sbin/spctl","--status"],capture_output=True,check=True,timeout=4)
        return (q.stdout or q.stderr).strip()==b"assessments enabled"
    if not enabled():raise ValueError("policy-not-enabled-before")
    with (bundle/"Contents/Info.plist").open("xb") as f:
        plistlib.dump({"CFBundleIdentifier":"com.diagnostic-hub.ci.witness-control",
            "CFBundleExecutable":image.name,"CFBundleName":"Hub Witness Control",
            "CFBundlePackageType":"APPL","CFBundleVersion":"1"},f)
    native(["/usr/bin/xcrun","swiftc","-swift-version","5",
            str(Path(__file__).resolve().with_name("control-window.swift")),"-o",str(image)],30)
    native(["/usr/bin/codesign","--sign","-",str(bundle)],10)
    row=invoke("--control-open",str(bundle),deadline=40)
    print("::notice title=Hub Mac open observer control stage::"+json.dumps({
        "ordinaryCallbackObserved":row.get("outcome")=="running-identity-observed",
        "outcome":row.get("outcome") if row.get("outcome") in {
            "running-identity-observed","open-error","open-unresolved","bundle-path-unverified",
            "matching-app-already-running","running-identity-unverified"} else "other",
        "census":row.get("bundleProcessObservation") if row.get("bundleProcessObservation") in {
            "none-visible","one-fresh-candidate","ambiguous"} else None,
        "releaseAppOpened":False}),flush=True)
    args=verify_row(row,image,bundle)
    try:
        wrong=(args[0],str(int(args[1])+1),args[2])
        if invoke("--observe-window",*wrong,deadline=11)!={"outcome":"window-identity-unverified"}:
            raise ValueError("stale-process-identity-accepted")
        if invoke("--observe-window",*args,deadline=11)!={"outcome":"app-window-observed"}:
            raise ValueError("control-window-unverified")
    finally:
        if invoke("--quit-observed",*args,deadline=22)!={"outcome":"normal-quit-observed"}:
            raise ValueError("control-quit-unverified")
    ps=subprocess.run(["/bin/ps","-p",args[0],"-o","pid="],capture_output=True,timeout=4)
    if ps.returncode!=1 or ps.stdout.strip():raise ValueError("control-process-still-present")
    if not enabled():raise ValueError("policy-changed")
    print('::notice title=Hub Mac open observer control::{"ordinaryCallbackObserved":true,"visibleWindowObserved":true,"staleBirthRejected":true,"normalQuitObserved":true,"policyUnchanged":true,"releaseAppOpened":false,"gatekeeperQualified":false}')

if __name__=="__main__":
    main()
