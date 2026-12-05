"""Same Chrome and Archive Utility path for the inert same-version Electron control."""
import json
import os
from pathlib import Path
import plistlib
import stat
import subprocess
import sys

from archive_expansion import ZIP, UTILITY, QUARANTINE, classify_propagation, expansion_argv
from collect_archive import browser_fixture, poll_marker_classes, read_attr
from collect_venue import guard, set_phase, wait_for
from first_open import file_hash, root_proc, run_observer
from same_job_delivery import PinnedZip

APP="Hub Witness Control.app"
NAME="Hub Witness Control"
KEY="com.diagnostic-hub.ci.witness-control"
ORIGIN="com.apple.metadata:kMDItemWhereFroms"

def resource(selection):
    k=selection.get("runtimeKind","electron")
    guard(k in ("appkit","electron"),"control-runtime-kind")
    return "app.asar" if k=="electron" else "appkit-control-marker"

def match_control(bundle, selection):
    image=bundle/"Contents/MacOS"/NAME
    guard(bundle.is_absolute() and bundle.name==APP and bundle.resolve(strict=True)==bundle,
          "control-bundle-path")
    guard(file_hash(image,134217728)==selection["exec"]
        and file_hash(bundle/"Contents/Resources"/resource(selection),4194304)==selection["asar"],
          "control-payload-mismatch")
    info=bundle/"Contents/Info.plist"
    guard(file_hash(info,65536)==selection["info"],"control-info-mismatch")
    with info.open("rb") as f: meta=plistlib.load(f)
    guard(meta.get("CFBundleIdentifier")==KEY and meta.get("CFBundleExecutable")==NAME,"control-id")
    return image

def approved_input(data, expected):
    return (data.get("originClass")=="exact-loopback" and data.get("quarantineClass")=="browser-marked"
        and data.get("archiveSHA256")==expected["sha256"] and data.get("bytes")==expected["size"])

def expansion(folder,result,selection,server):
    source=folder/ZIP
    before,origin,detail=poll_marker_classes(source,server,read_attr,require_event=True)
    result.update({"originClass":detail["originClass"],"quarantineClass":detail["quarantineClass"]})
    guard(approved_input(result,selection),"control-download-unverified")
    guard(UTILITY.resolve(strict=True)==UTILITY and UTILITY.is_dir(),"control-archive-utility")
    with (UTILITY/"Contents/Info.plist").open("rb") as f:
        guard(plistlib.load(f).get("CFBundleIdentifier")=="com.apple.archiveutility","control-archive-id")
    with PinnedZip(folder,source,"arm64",selection["sha256"],selection["size"]) as pin:
        args=expansion_argv(folder,source)
        subprocess.run(args,check=True,timeout=10,capture_output=True)
        bundle=folder/APP
        def propagated():
            if not (bundle/"Contents/Resources"/resource(selection)).is_file():return False
            return classify_propagation(before,read_attr(bundle,QUARANTINE))=="browser-event-matches"
        wait_for(propagated,45,"control-quarantine-not-propagated")
        def markers():
            guard(read_attr(source,QUARANTINE)==before and read_attr(source,ORIGIN)==origin,
                  "control-archive-marker-changed")
        pin.recheck_native_metadata(markers)
        markers()
        match_control(bundle,selection)
        subprocess.run(("/usr/bin/codesign","--verify","--deep","--strict",str(bundle)),
                       check=True,timeout=20,capture_output=True)
    return {"archiveUtilityUsed":True,"quarantineEventLinked":True}

def launch_identity(row,selection):
    guard(row.get("outcome") in ("running-identity-observed","open-unresolved")
        and type(row.get("pid")) is int and row["pid"]>1
        and type(row.get("launchEpochMs")) is int and row["launchEpochMs"]>0
        and type(row.get("runtimeBundle")) is str and type(row.get("executable")) is str,
        "control-launch-identity")
    bundle=Path(row["runtimeBundle"]); image=match_control(bundle,selection)
    guard(row["executable"]==str(image),"control-runtime-image")
    return row["pid"],row["launchEpochMs"],bundle,image

def no_candidate(row,dispatched):
    # A callback-free, inconclusive report is not a Gatekeeper verdict.
    return dispatched is True and row.get("outcome")=="open-unresolved" and (
        row.get("bundleProcessObservation")=="none-visible" and
        row.get("launchEventObserved") is False and row.get("terminationEventObserved") is False and
        row.get("callbackReturned") is False and not any(k in row for k in
            ("pid","executable","runtimeBundle","launchEpochMs","startupTimeline")))

def open_control(folder,result,selection,gate):
    guard(approved_input(result,selection) and result.get("quarantineEventLinked") is True,
          "control-open-intake")
    bundle=folder/APP
    match_control(bundle,selection)
    guard(classify_propagation(read_attr(folder/ZIP,QUARANTINE),read_attr(bundle,QUARANTINE))
           =="browser-event-matches" and gate()=="assessments enabled","control-open-markers")
    witness=Path(os.environ["HUB_CONTROL_WITNESS"])
    guard(witness.is_absolute() and witness.resolve(strict=True)==witness and os.access(witness,os.X_OK),
          "control-witness")
    finder_move=os.environ.get("HUB_CONTROL_FINDER_MOVE")=="1"
    if finder_move:
        guard(os.environ.get("GITHUB_REF") in ("refs/heads/ci/v060-macos-finder-environment-20261205","refs/heads/ci/v060-macos-browser-finder-open-20261205")
              and selection.get("runtimeKind")=="appkit","finder-move-venue")
        from control_finder_move import move_once
        destination=folder.parent/"Applications"
        destination.mkdir(mode=0o700)
        bundle=move_once(bundle,destination,quarantine=lambda path:read_attr(path,QUARANTINE),
                         verify=lambda path:match_control(path,selection))
        guard(gate()=="assessments enabled","finder-move-policy")
        print('::notice title=Native control Finder move::{"quarantineUnchanged":true,"hubLaunched":false}',flush=True)
    lifecycle_root=None
    if os.environ.get("HUB_CONTROL_LIFECYCLE")=="1":
        guard(os.environ.get("GITHUB_REF") in ("refs/heads/ci/v060-macos-downloaded-lifecycle-20261205",
              "refs/heads/ci/v060-macos-finder-environment-20261205","refs/heads/ci/v060-macos-browser-finder-open-20261205")
              and selection.get("runtimeKind")=="appkit","lifecycle-venue")
        lifecycle_root=witness.parent/"lifecycle"
        info=lifecycle_root.lstat()
        guard(lifecycle_root.resolve(strict=True)==lifecycle_root and stat.S_ISDIR(info.st_mode)
              and info.st_uid==os.getuid() and not info.st_mode&0o077
              and not any(lifecycle_root.iterdir()),"lifecycle-not-fresh")
    finder_dispatch=os.environ.get("GITHUB_REF")=="refs/heads/ci/v060-macos-browser-finder-open-20261205"
    if finder_dispatch:
        from finder_passive import observe_finder
        guard(finder_move and lifecycle_root is not None,"finder-dispatch-venue")
        row,dispatched=observe_finder(witness,bundle)
        if no_candidate(row,dispatched):
            guard(gate()=="assessments enabled","control-closure")
            set_phase("helper-diagnostic-finalization")
            receipt={"kind":"browser-quarantined-appkit-control","archiveSHA256":selection["sha256"],
                "launchRoute":"ordinary-Finder-Apple-Event","observerPassive":True,"finderDispatched":True,
                "processObservation":"no-fresh-candidate-at-deadline","promptObservation":"unobserved",
                "windowObservation":"not-observable-without-process","finderMoveBeforeOpen":True,
                "normalQuitObserved":False,"policyUnchanged":True,"hubLaunched":False,
                "externalDownloadProven":False,"firstOpenQualified":False}
            print("::notice title=Browser-quarantined app control::"+json.dumps(receipt,sort_keys=True),flush=True)
            return receipt
    else:
        row=run_observer(witness,"--control-open",str(bundle),timeout=40)
    pid,epoch,actual,image=launch_identity(row,selection)
    before=root_proc(pid)
    guard(before and before.split(None,5)[5]==str(image),"control-process-image")
    try:
        w=run_observer(witness,"--observe-window",str(pid),str(epoch),str(image),timeout=11)
        guard(root_proc(pid)==before,"control-process-change")
        window=w.get("outcome")
        guard(window in ("app-window-observed","app-window-unresolved","window-census-unavailable"),
              "control-window-result")
        mount_class="read-only" if os.statvfs(actual).f_flag&os.ST_RDONLY else "writable-mount"
        relocated=actual!=bundle
        lifecycle={}
        if lifecycle_root is not None:
            sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"hosted-macos-first-open"))
            from lifecycle_receipt import stages
            guard(root_proc(pid)==before,"lifecycle-process")
            lifecycle={"nativeStages":stages(lifecycle_root,pid),
                       "independentMarkers":True}
            guard(root_proc(pid)==before,"lifecycle-process")
    finally:
        quit=run_observer(witness,"--quit-observed",str(pid),str(epoch),str(image),timeout=22)
        guard(quit=={"outcome":"normal-quit-observed"},"control-quit")
    guard(root_proc(pid) is None and gate()=="assessments enabled","control-closure")
    if finder_dispatch:
        guard(dispatched,"finder-dispatch-unverified")
        lifecycle.update({"launchRoute":"ordinary-Finder-Apple-Event","observerPassive":True,
                          "finderDispatched":True,"promptObservation":"unobserved"})
    set_phase("helper-diagnostic-finalization")
    receipt={"kind":"browser-quarantined-"+selection.get("runtimeKind","electron")+"-control","archiveSHA256":selection["sha256"],
        "sameAcquisitionAsHubDiagnostic":True,"callbackObserved":row["outcome"]=="running-identity-observed",
        "windowObservation":window,"finderMoveBeforeOpen":finder_move,"runtimePathDiffers":relocated,"runtimeMount":mount_class,
        "normalQuitObserved":True,"policyUnchanged":True,"hubLaunched":False,
        "externalDownloadProven":False,"firstOpenQualified":False,**lifecycle}
    print("::notice title=Browser-quarantined app control::"+json.dumps(receipt,sort_keys=True),flush=True)
    return receipt

def main():
    root=Path(sys.argv[1]).resolve(strict=True)
    guard(root.parent==Path(os.environ["RUNNER_TEMP"]).resolve(strict=True),"control-workspace")
    p=root/"selection.json"; info=p.lstat()
    guard(stat.S_ISREG(info.st_mode) and info.st_nlink==1 and 0<info.st_size<=4096,"control-selection")
    selection=json.loads(p.read_bytes())
    with PinnedZip(root,root/ZIP,"arm64",selection["sha256"],selection["size"]) as archive:
        browser_fixture(archive,selection,expansion=expansion,post_download=open_control)
    print('::notice title=Browser-quarantined control teardown::{"completed":true,"hubLaunched":false}')

if __name__=="__main__":
    try:main()
    except (KeyError,ValueError,TypeError,subprocess.SubprocessError,OSError) as exc:
        import collect_venue
        reason=str(exc) if type(exc) is ValueError and str(exc) in {
            "finder-move-unavailable","finder-move-quarantine-or-custody-unverified",
            "finder-move-target-not-private-empty","finder-move-unmarked-source","finder-move-scope",
            "finder-dispatch-venue","finder-dispatch-unverified","finder-observer-not-ready",
            "finder-observer-response","control-launch-identity"
        } else "unverified"
        print("BROWSER_ELECTRON_CONTROL_UNVERIFIED phase="+collect_venue.phase+" reason="+reason,file=sys.stderr)
        sys.exit(1)
