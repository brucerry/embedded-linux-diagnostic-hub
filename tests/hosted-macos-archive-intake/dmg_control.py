"""Ordinary hosted disk-image mount of one exact disposable native control."""
import json
import os
from pathlib import Path
import plistlib
import re
import stat
import subprocess
import sys

from archive_expansion import QUARANTINE, classify_propagation
from collect_archive import browser_fixture, control_admission, poll_marker_classes, read_attr
import collect_venue as venue
from collect_venue import guard, set_phase, wait_for
from electron_quarantine_control import APP, launch_identity, match_control
from first_open import root_proc, run_observer
from same_job_delivery import PinnedDmg

ASSET = "Diagnostic-Hub-macos-arm64.dmg"
ORIGIN = "com.apple.metadata:kMDItemWhereFroms"
HDITOOL = "/usr/bin/hdiutil"

def plist_output(*args):
    p=subprocess.run(args,timeout=12,capture_output=True,check=True)
    guard(0<len(p.stdout)<=4*1024*1024,"dmg-native-plist-size")
    result=plistlib.loads(p.stdout)
    guard(type(result) is dict,"dmg-native-plist-shape")
    return result

def owned_mount(info, source, expected):
    images=info.get("images")
    guard(type(images) is list and all(type(x) is dict for x in images),"dmg-mount-list")
    owned=[x for x in images if x.get("image-path")==str(source)]
    if not owned:
        return None
    guard(len(owned)==1,"dmg-image-ambiguous")
    entities=owned[0].get("system-entities")
    guard(type(entities) is list and all(type(x) is dict for x in entities),"dmg-mount-entities")
    mounted=[x for x in entities if x.get("mount-point")]
    if not mounted:
        return None
    guard(len(mounted)==1 and mounted[0].get("mount-point")==str(expected),"dmg-mount-unexpected")
    return expected

def inspect_browser(folder,result,selection,server):
    marker,origin,row=poll_marker_classes(folder/ASSET,server,read_attr,require_event=True)
    guard(row["quarantineClass"]=="browser-marked" and row["originClass"]=="exact-loopback" and
          bool(marker and origin) and result["archiveSHA256"]==selection["sha256"] and
          result["bytes"]==selection["size"],"dmg-browser-custody")
    # Compact metadata stays private in process, never included in the result notice.
    return {"sourceMarkerBytes":marker,"sourceOriginBytes":origin}

def inspect_open(folder,result,selection,gate):
    path=folder/ASSET
    marker=result.pop("sourceMarkerBytes")
    origin=result.pop("sourceOriginBytes")
    vol=selection["volume"]
    guard(type(vol) is str and re.fullmatch(r"HubDmg-[0-9a-f]{16}",vol) is not None,"dmg-volume-name")
    mount=Path("/Volumes")/vol
    def mounts():
        return owned_mount(plist_output(HDITOOL,"info","-plist"),path,mount)
    def markers():
        guard(read_attr(path,QUARANTINE)==marker and read_attr(path,ORIGIN)==origin,"dmg-browser-marker-changed")
    def enabled():
        guard(gate()=="assessments enabled","dmg-gatekeeper-policy")
    row={"imageMountedReadOnly":False,"browserQuarantineLinked":True,"appQuarantineLinked":False,
         "launchRequested":False,"appLaunched":False,"normalQuitObserved":False,"windowVerified":False,
         "appKitFinished":False,"detached":False,"releaseAcceptance":False}
    with PinnedDmg(folder,path,"arm64",selection["sha256"],selection["size"]) as pin:
        markers()
        enabled()
        guard(mounts() is None and not os.path.lexists(mount),"dmg-mount-already-present")
        set_phase("dmg-mount")
        subprocess.run(("/usr/bin/open",str(path)),capture_output=True,check=True,timeout=12)
        guard(wait_for(lambda:mounts() is not None,35,"dmg-mount-not-observed"),"dmg-mount-not-observed")
        try:
            guard(mount.resolve(strict=True)==mount and stat.S_ISDIR(mount.lstat().st_mode) and
                  bool(os.statvfs(mount).f_flag & os.ST_RDONLY),"dmg-mount-not-readonly")
            pin.recheck_native_metadata(markers)
            markers()
            enabled()
            row["imageMountedReadOnly"]=True
            app=mount/APP
            match_control(app,selection)
            row["appQuarantineLinked"]=classify_propagation(marker,read_attr(app,QUARANTINE))=="browser-event-matches"
            print("::notice title=Browser-downloaded native disk-image custody::"+
                  json.dumps({**row,"sha256":selection["sha256"]},sort_keys=True),flush=True)
            if row["appQuarantineLinked"]:
                set_phase("stock-first-open")
                witness=Path(os.environ["HUB_CONTROL_WITNESS"])
                guard(witness.is_absolute() and witness.resolve(strict=True)==witness and
                      os.access(witness,os.X_OK),"dmg-native-witness")
                row["launchRequested"]=True
                obs=run_observer(witness,"--control-open",str(app),timeout=40)
                pid,epoch,bundle,image=launch_identity(obs,selection)
                row["appLaunched"]=True
                proc=root_proc(pid)
                guard(proc and proc.split(None,5)[5]==str(image),"dmg-native-process")
                try:
                    w=run_observer(witness,"--observe-window",str(pid),str(epoch),str(image),timeout=11)
                    guard(root_proc(pid)==proc and type(w.get("appKitFinished")) is bool,"dmg-native-window-result")
                    row["windowVerified"]=w.get("outcome")=="app-window-observed"
                    row["appKitFinished"]=w["appKitFinished"]
                    row["runtimePathDiffers"]=bundle!=app
                finally:
                    quit=run_observer(witness,"--quit-observed",str(pid),str(epoch),str(image),timeout=22)
                    row["normalQuitObserved"]=quit=={"outcome":"normal-quit-observed"} and root_proc(pid) is None
                    guard(row["normalQuitObserved"],"dmg-native-quit")
                match_control(app,selection)
                enabled()
        finally:
            if (not row["launchRequested"] or row["normalQuitObserved"]) and mounts()==mount:
                set_phase("dmg-detach")
                pin.require_unchanged()
                subprocess.run((HDITOOL,"detach",str(mount)),capture_output=True,check=True,timeout=20)
                row["detached"]=mounts() is None
                guard(row["detached"],"dmg-native-detach")
        enabled()
        markers()
    print("::notice title=Browser-downloaded native disk-image result::"+
          json.dumps({**row,"sha256":selection["sha256"],"externalDownloadProven":False},sort_keys=True),flush=True)
    return row

def main():
    control_admission(os.environ)
    root=Path(sys.argv[1]).resolve(strict=True)
    guard(root.parent==Path(os.environ["RUNNER_TEMP"]).resolve(strict=True),"dmg-control-root")
    sel=root/"selection.json"
    st=sel.lstat()
    guard(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and 0<st.st_size<=4096,"dmg-selection-file")
    selection=json.loads(sel.read_bytes())
    with PinnedDmg(root,root/ASSET,"arm64",selection["sha256"],selection["size"]) as image:
        browser_fixture(image,selection,expansion=inspect_browser,post_download=inspect_open)

if __name__=="__main__":
    try:
        main()
    except (OSError,ValueError,KeyError,TypeError,IndexError,subprocess.SubprocessError) as exc:
        code=str(exc) if type(exc) is ValueError and re.fullmatch(r"[a-z-]{1,48}",str(exc)) else "unverified-native-step"
        print("BROWSER_DMG_UNVERIFIED reason="+code+" phase="+venue.phase,file=sys.stderr)
        sys.exit(1)
