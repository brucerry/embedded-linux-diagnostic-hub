"""Calibration on one owned, inert control, not the Hub app."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import stat
import subprocess
import time
from arg_observation import observe_owned_argument
from archive_expansion import ZIP, QUARANTINE, classify_propagation
from collect_archive import browser_fixture, read_attr
from collect_venue import guard
from electron_quarantine_control import APP, approved_input, expansion, launch_identity, match_control
from first_open import census, root_proc, run_observer, scope
from same_job_delivery import PinnedZip
from verdict import classify

def get_marker(node,witness,owned,nonce,pid,birth,image,digest):
    helper=Path(__file__).with_name("read-native-startup.cjs").resolve(strict=True)
    try:
        p=subprocess.run((str(node),str(helper),str(owned),nonce,str(witness),str(pid),str(birth),str(image),digest),
                         capture_output=True,check=True,timeout=20)
        if p.stderr or not 0<len(p.stdout)<=512:return False
        r=json.loads(p.stdout)
        return (type(r) is dict and set(r)=={"status","count","reached","digest","qualifying"} and
                r["status"]=="observed_prefix" and type(r["count"]) is int and r["count"]==1 and
                r["reached"]=="module-body" and r["qualifying"] is False and
                type(r["digest"]) is str and len(r["digest"])==64 and all(c in "0123456789abcdef" for c in r["digest"]))
    except (OSError,ValueError,subprocess.SubprocessError):
        return False

def allowed_private_root(root):
    st=root.lstat()
    return (root.is_absolute() and root.resolve(strict=True)==root and stat.S_ISDIR(st.st_mode) and
            st.st_uid==os.getuid() and stat.S_IMODE(st.st_mode)==0o700)

def run_arm(bundle, selection, gate, private_root, browser):
    label="browser-first" if browser else "pristine-build-control"
    expected_image=match_control(bundle,selection)
    before_quarantine=read_attr(bundle,QUARANTINE)
    guard((before_quarantine is not None)==browser and gate()=="assessments enabled","calibration-origin")
    witness=Path(os.environ["HUB_CONTROL_WITNESS"])
    node=Path(os.environ["HUB_NODE"])
    guard(allowed_private_root(private_root) and witness.resolve(strict=True)==witness and
          os.access(witness,os.X_OK) and node.is_absolute() and os.access(node,os.X_OK),"calibration-observer")
    nonce=secrets.token_hex(16)
    owned=private_root/("hub-mac-startup-"+nonce)
    owned.mkdir(mode=0o700)
    row=run_observer(witness,"--diagnostic-control-open",str(bundle),str(owned),timeout=40)
    pid,birth,actual,image=launch_identity(row,selection)
    before=root_proc(pid)
    guard(before and before.split(None,5)[5]==str(image),"calibration-process-image")
    initial=scope(census(),pid,actual)
    guard(pid in initial and initial[pid][1]==str(image),"calibration-owned-root")
    remaining=True
    try:
        guard(browser or (actual==bundle and image==expected_image),"calibration-plain-path-mismatch")
        arg=observe_owned_argument(pid,image,owned,root_proc,before)
        stage=get_marker(node,witness,owned,nonce,pid,birth,image,selection["exec"])
        guard(root_proc(pid)==before,"calibration-process-changed")
        trial=run_observer(witness,"--observe-window",str(pid),str(birth),str(image),timeout=11)
        window=trial.get("outcome")
        guard(window in ("app-window-observed","app-window-unresolved","window-census-unavailable"),
              "calibration-window-status")
        guard(root_proc(pid)==before,"calibration-process-changed")
    finally:
        quit=run_observer(witness,"--quit-observed",str(pid),str(birth),str(image),timeout=22)
        guard(quit=={"outcome":"normal-quit-observed"},"calibration-quit")
        end=time.monotonic()+8
        while time.monotonic()<end:
            rows=census()
            if root_proc(pid) is None and not scope(rows,pid,actual) and not any(
                    initial.get(p)==(b,img) for p,(_,b,img) in rows.items()):
                remaining=False
                break
            time.sleep(.25)
    guard(not remaining and gate()=="assessments enabled" and
          read_attr(bundle,QUARANTINE)==before_quarantine,"calibration-closure")
    combined=hashlib.sha256("|".join(selection[k] for k in ("exec","asar","info")).encode("ascii")).hexdigest()
    summary={"route":label,"policyUnchanged":True,"runtimeBytesMatched":True,"normalQuitObserved":True,
             "ownedProcessesGone":True,"controlPayloadSHA256":combined,"browserQuarantineVerified":browser,
             "codeBodyObserved":stage,"windowObserved":window=="app-window-observed","windowEvidence":window,
             "argumentDisplayEvidence":arg,"callbackObserved":row["outcome"]=="running-identity-observed",
             "controlOnly":True}
    print("::notice title=Owned macOS control route::"+json.dumps(summary,sort_keys=True),flush=True)
    return summary

def run_calibration(root,selection):
    guard(selection.get("runtimeKind")=="appkit" and allowed_private_root(root),"calibration-private-root")
    out=[]
    def downloaded(folder,result,chosen,gate):
        guard(chosen==selection and approved_input(result,chosen) and result.get("quarantineEventLinked") is True,
              "calibration-browser-binding")
        bundle=folder/APP
        guard(classify_propagation(read_attr(folder/ZIP,QUARANTINE),read_attr(bundle,QUARANTINE))
              =="browser-event-matches","calibration-browser-quarantine")
        out.append(run_arm(bundle,chosen,gate,root,True))
        return out[0]
    with PinnedZip(root,root/ZIP,"arm64",selection["sha256"],selection["size"]) as archive:
        browser_fixture(archive,selection,expansion=expansion,post_download=downloaded)
    guard(len(out)==1 and out[0]["ownedProcessesGone"],"calibration-first-arm")
    def gate():
        p=subprocess.run(("/usr/sbin/spctl","--status"),capture_output=True,timeout=3,check=True)
        return p.stdout.decode("ascii").strip()
    local=run_arm(root/APP,selection,gate,root,False)
    result=classify(out[0],local)
    print("::notice title=Mac launch control calibration only::"+json.dumps(result,sort_keys=True),flush=True)
    guard(result["result"] not in ("inadmissible","positive-control-unverified"),"calibration-positive-missing")
    return result
