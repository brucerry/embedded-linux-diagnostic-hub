"""Use only a newly built local AppKit control; no downloaded or modified metadata."""
import json
import os
from pathlib import Path
import plistlib
import subprocess
import sys

from archive_expansion import ZIP, UTILITY, QUARANTINE, expansion_argv
from collect_archive import read_attr
from collect_venue import guard, wait_for
from electron_quarantine_control import APP, match_control, launch_identity
from first_open import root_proc, run_observer
from finder_passive import observe_finder
from same_job_delivery import PinnedZip
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"hosted-macos-first-open"))
from lifecycle_receipt import stages,PHASES

def gate():
    r=subprocess.run(("/usr/sbin/spctl","--status"),check=True,timeout=5,capture_output=True)
    return r.stdout.strip()==b"assessments enabled"

def main():
    guard(os.environ.get("GITHUB_ACTIONS")=="true" and
        os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and
        os.environ.get("RUNNER_OS")=="macOS" and os.environ.get("RUNNER_ARCH")=="ARM64" and
        os.environ.get("GITHUB_REF")=="refs/heads/ci/v060-macos-finder-open-control-20261205" and
        os.environ.get("GITHUB_RUN_ATTEMPT")=="1","local-archive-venue")
    w=Path(sys.argv[1]).resolve(strict=True)
    guard(w.parent==Path(os.environ["RUNNER_TEMP"]).resolve(strict=True) and gate(),"local-archive-root")
    selection=json.loads((w/"selection.json").read_bytes())
    folder=w/"local-archive";source=folder/ZIP;app=folder/APP
    folder.mkdir(mode=0o700)
    src=w/ZIP
    guard(read_attr(src,QUARANTINE) is None,"not-new-local-fixture")
    os.rename(src,source)
    guard(UTILITY.resolve(strict=True)==UTILITY and UTILITY.is_dir(),"archive-utility-missing")
    with (UTILITY/"Contents/Info.plist").open("rb") as f:
        guard(plistlib.load(f).get("CFBundleIdentifier")=="com.apple.archiveutility","archive-utility-id")
    with PinnedZip(folder,source,"arm64",selection["sha256"],selection["size"]) as pin:
        def source_still_local():
            guard(read_attr(source,QUARANTINE) is None,"archive-origin-changed")
        source_still_local()
        subprocess.run(expansion_argv(folder,source),check=True,timeout=10,capture_output=True)
        def complete():
            return (app/"Contents/Resources/appkit-control-marker").is_file() and (app/"Contents/Info.plist").is_file()
        wait_for(complete,40,"local-archive-did-not-expand")
        subprocess.run(("/usr/bin/codesign","--verify","--deep","--strict",str(app)),
            check=True,timeout=20,capture_output=True)
        pin.recheck_native_metadata(source_still_local)
        source_still_local()
        image=match_control(app,selection)
        guard(read_attr(app,QUARANTINE) is None and gate(),"not-new-local-app")
    witness=w/"witness"
    row,dispatched=observe_finder(witness,app)
    pid,epoch,runtime,actual=launch_identity(row,selection)
    saved=root_proc(pid)
    guard(saved and saved.split(None,5)[5]==str(actual),"local-archive-runtime-identity")
    try:
        obs=run_observer(witness,"--observe-window",str(pid),str(epoch),str(actual),timeout=11)
        flags=stages(w/"lifecycle",pid)
        guard(root_proc(pid)==saved,"local-archive-process-changed")
    finally:
        guard(run_observer(witness,"--quit-observed",str(pid),str(epoch),str(actual),timeout=22)==
              {"outcome":"normal-quit-observed"},"local-archive-quit")
    guard(root_proc(pid) is None and gate(),"local-archive-closure")
    guard(dispatched and obs.get("outcome")=="app-window-observed"
          and set(flags)==set(PHASES),"finder-positive-unverified")
    print("::notice title=AppKit ordinary Finder open control::"+json.dumps({
        "archiveSHA256":selection["sha256"],"archiveUtilityUsed":True,"browserDownload":False,
        "launchRoute":"ordinary-Finder-Apple-Event","observerPassive":True,"finderDispatched":dispatched,
        "promptObservation":"unobserved","nativeStages":flags,
        "windowObservation":obs.get("outcome") if obs.get("outcome") in
            ("app-window-observed","app-window-unresolved","window-census-unavailable") else "unavailable",
        "runtimePathDiffers":runtime!=app,"normalQuitObserved":True,"policyUnchanged":True,
        "hubLaunched":False,"firstOpenQualified":False},sort_keys=True))

if __name__=="__main__":
    try:
        main()
    except (ValueError,KeyError,OSError,subprocess.SubprocessError) as e:
        reason=str(e) if isinstance(e,ValueError) and str(e) in {
          "local-archive-venue","local-archive-root","not-new-local-fixture","archive-utility-missing",
          "archive-utility-id","local-archive-did-not-expand","archive-origin-changed","not-new-local-app",
          "local-archive-runtime-identity","local-archive-process-changed","local-archive-quit","local-archive-closure",
          "finder-positive-unverified","finder-observer-not-ready","finder-observer-response","control-launch-identity"
        } else "unverified"
        print("LOCAL_APPKIT_ARCHIVE_UNVERIFIED reason="+reason,file=sys.stderr)
        sys.exit(1)
