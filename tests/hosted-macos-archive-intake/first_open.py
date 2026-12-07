"""Stock hosted first-open witness. No security policy or xattr writes."""
import hashlib
import json
import os
import plistlib
from pathlib import Path
import re
import secrets
import stat
import subprocess
import time
from archive_expansion import APP, ZIP, QUARANTINE, classify_propagation
from collect_venue import guard
from same_job_delivery import PinnedZip, identity

def check_session(selection, result, gate):
    guard(result.get("archiveSHA256")==selection["sha256"] and
          result.get("bytes")==selection["size"] and
          result.get("expandedPayloadSHA256")==selection["payloadIdentity"]["inventorySHA256"] and
          result.get("expandedPayloadFiles")==selection["payloadIdentity"]["files"],"open-input-mismatch")
    guard(all(result.get(k) is False for k in ("appOpened","appLaunched","externalDownloadProven",
                                               "releaseAcceptance","gatekeeperQualified")) and
          result.get("archiveUtilityUsed") is True and result.get("expandedRootModeClass")=="safe",
          "open-input-not-pristine")
    guard(result.get("originClass")=="exact-loopback" and result.get("quarantineClass")=="browser-marked" and
          result.get("expandedBundleQuarantine")=="browser-event-matches" and
          result.get("quarantineEventLinked") is True and gate()=="assessments enabled",
          "open-input-quarantine-unbound")

def file_hash(path, limit):
    guard(path.resolve(strict=True)==path,"open-image-path")
    info=path.lstat()
    guard(stat.S_ISREG(info.st_mode) and info.st_nlink==1 and 0<info.st_size<=limit,"open-image-size")
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as f:
        guard(identity(os.fstat(f.fileno()))==identity(info),"open-image-changed")
        value=hashlib.file_digest(f,"sha256").hexdigest()
        guard(identity(os.fstat(f.fileno()))==identity(info) and identity(path.lstat())==identity(info),
              "open-image-changed")
    return value

def verify_images(bundle, image, payload):
    guard(bundle.is_absolute() and bundle.name==APP and
          bundle.resolve(strict=True)==bundle and image.parent==bundle/"Contents/MacOS",
          "open-runtime-path")
    guard(file_hash(image,134217728)==payload["executableSHA256"] and
          file_hash(bundle/"Contents/Resources/app.asar",536870912)==payload["asarSHA256"],
          "open-runtime-digest")

def root_proc(pid):
    result=subprocess.run(("/bin/ps","-p",str(pid),"-o","lstart=","-o","comm="),capture_output=True,timeout=4)
    if result.returncode==1 and not result.stdout:return None
    guard(result.returncode==0 and 0<len(result.stdout)<4096,"open-process-unverified")
    row=result.stdout.decode().strip()
    guard(len(row.split(None,5))==6,"open-process-unverified")
    return row

def census():
    r=subprocess.run(("/bin/ps","-axo","pid=,ppid=,lstart=,comm="),capture_output=True,timeout=5,check=True)
    guard(len(r.stdout)<=1048576,"open-census-too-large")
    rows={}
    for line in r.stdout.decode().splitlines():
        p=line.split(None,7)
        guard(len(p)==8 and p[0].isdigit() and p[1].isdigit(),"open-census-shape")
        rows[int(p[0])]=(int(p[1])," ".join(p[2:7]),p[7])
    return rows

def scope(rows, pid, bundle):
    tracked={pid} if pid in rows else set()
    tracked.update(p for p,(_,_,exe) in rows.items() if exe.startswith(str(bundle)+"/Contents/"))
    for _ in range(len(rows)):
        add={p for p,(parent,_,_) in rows.items() if parent in tracked}-tracked
        if not add:break
        tracked.update(add)
    return {p: (rows[p][1],rows[p][2]) for p in tracked}

def run_observer(path, *args, timeout):
    result=subprocess.run((str(path),*args),capture_output=True,timeout=timeout,check=True)
    guard(0<len(result.stdout)<=4096,"open-witness-output")
    row=json.loads(result.stdout)
    guard(type(row) is dict,"open-witness-output")
    return row

def window_evidence(witness, pid, epoch, image, launch_before, probe=run_observer, process=root_proc, details=None):
    try:
        if process(pid)!=launch_before:
            return "window-identity-unverified"
        row=probe(witness,"--observe-window",str(pid),str(epoch),str(image),timeout=11)
        if process(pid)!=launch_before:
            return "window-identity-unverified"
        outcome=row.get("outcome") if type(row) is dict else None
        if outcome not in ("app-window-observed","window-identity-unverified",
                            "window-census-unavailable","app-window-unresolved"):
            return "window-observer-invalid-response"
        keys={"outcome","appKitFinished","appHidden","activationClass"}
        if set(row)==keys and outcome in ("window-census-unavailable","app-window-unresolved"):
            if (type(row["appKitFinished"]) is not bool or type(row["appHidden"]) is not bool or
                row["activationClass"] not in ("regular","accessory","prohibited","other")):
                return "window-observer-invalid-response"
            if details is not None:
                details.update({k:row[k] for k in keys-{"outcome"}})
        elif set(row)!={"outcome"}:
            return "window-observer-invalid-response"
        return outcome
    except subprocess.TimeoutExpired:
        return "window-observer-timeout"
    except (OSError, subprocess.SubprocessError, ValueError):
        return "window-observer-error"

def window_observed(witness, pid, epoch, image, launch_before, probe=run_observer, process=root_proc):
    return window_evidence(witness,pid,epoch,image,launch_before,probe,process)=="app-window-observed"

def bundle_identifier(bundle):
    p=bundle/"Contents/Info.plist"
    guard(p.resolve(strict=True)==p,"open-bundle-info-path")
    with os.fdopen(os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as f:
        st=os.fstat(f.fileno())
        guard(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and 0<st.st_size<=65536,"open-bundle-info-file")
        raw=f.read(65537)
        guard(len(raw)==st.st_size and identity(os.fstat(f.fileno()))==identity(st) and
              identity(p.lstat())==identity(st),"open-bundle-info-changed")
    name=plistlib.loads(raw).get("CFBundleIdentifier")
    guard(type(name) is str and re.fullmatch(r"[A-Za-z0-9.-]{1,128}",name),"open-bundle-identifier")
    return name

def safe_prompt_result(row):
    if row=={"status":"unavailable"}:
        return row
    if (type(row) is dict and set(row)=={"status","newSystemWindows","exactAppTitleMatches","windowMs","namedKinds","axBodyAttempts","axBodyNamedKinds"}
        and row["status"]=="observed" and type(row["newSystemWindows"]) is int
        and type(row["exactAppTitleMatches"]) is int
        and 0<=row["exactAppTitleMatches"]<=row["newSystemWindows"]<=256
        and type(row["windowMs"]) is int and 34900<=row["windowMs"]<=35750
        and type(row["namedKinds"]) is list and len(row["namedKinds"])<=4
        and all(type(k) is str and k in ("download-confirmation","trust-warning","malware-warning","app-named-other")
                for k in row["namedKinds"])
        and len(set(row["namedKinds"]))==len(row["namedKinds"])
        and bool(row["namedKinds"])==bool(row["exactAppTitleMatches"])
        and type(row["axBodyAttempts"]) is int and 0<=row["axBodyAttempts"]<=2
        and type(row["axBodyNamedKinds"]) is list and len(row["axBodyNamedKinds"])<=4
        and all(type(k) is str and k in row["namedKinds"] for k in row["axBodyNamedKinds"])
        and len(set(row["axBodyNamedKinds"]))==len(row["axBodyNamedKinds"])
        and (row["axBodyAttempts"]>0 or not row["axBodyNamedKinds"])):
        return row
    return {"status":"unavailable"}

def candidate_runtime(row, expected_bundle_id, expected_executable, *, system_client=False):
    if system_client:
        eligible=(row.get("outcome") in ("open-unresolved","running-identity-observed") and
                  row.get("requestAcknowledged") is True and "callbackReturned" not in row)
    else:
        eligible=row.get("outcome")=="open-unresolved" and row.get("callbackReturned") is False
    if not (eligible and row.get("bundleProcessObservation")=="one-fresh-candidate"):
        return None
    if not all(k in row for k in ("pid","launchEpochMs","runtimeBundle","executable","runtimeBundleIdentifier")):
        return None
    guard(row["runtimeBundleIdentifier"]==expected_bundle_id and type(row["pid"]) is int and row["pid"]>1 and
          type(row["launchEpochMs"]) is int and row["launchEpochMs"]>0, "open-candidate-identity")
    bundle,image=Path(row["runtimeBundle"]),Path(row["executable"])
    guard(bundle.is_absolute() and bundle.name==APP and image.name==expected_executable and
          image.parent==bundle/"Contents/MacOS","open-candidate-path")
    return row["pid"],row["launchEpochMs"],bundle,image

EARLY_STAGES=("module-body","selection-entry","selection-returned","profile-lock-owned",
              "ready-handler-registered","ready-callback","window-construction-entry",
              "window-constructed","load-url-entry","load-url-resolved")
EARLY_FAILURES={"not_observed","incomplete","changed","identity_unconfirmed","unavailable",
                "malformed","input_refused","directory_refused","file_refused"}

def safe_startup_result(row):
    if type(row) is dict and row.get("qualifying") is False:
        status=row.get("status")
        if type(status) is str and status in EARLY_FAILURES and set(row)=={"status","reached","qualifying"} and row["reached"] is None:
            return row
        if status=="observed_prefix" and set(row)=={"status","count","reached","digest","qualifying"}:
            size=row["count"]
            if (type(size) is int and 1<=size<=len(EARLY_STAGES) and row["reached"]==EARLY_STAGES[size-1] and
                    type(row["digest"]) is str and re.fullmatch("[a-f0-9]{64}",row["digest"])):
                return row
    return {"status":"unavailable","reached":None,"qualifying":False}

def owned_startup_result(witness, root, nonce, pid, birth, image, sha256):
    node=os.environ.get("HUB_NODE")
    if not node:return safe_startup_result(None)
    try:
        r=subprocess.run((node,str(Path(__file__).with_name("read-native-startup.cjs").resolve(strict=True)),
                          str(root),nonce,str(witness),str(pid),str(birth),str(image),sha256),
                         capture_output=True,timeout=20,check=True)
        if r.stderr or not 0<len(r.stdout)<=512:return safe_startup_result(None)
        return safe_startup_result(json.loads(r.stdout))
    except (OSError,ValueError,subprocess.SubprocessError):
        return safe_startup_result(None)

def native_main_sample(witness, pid, epoch, image, expected, folder, gate, *, probe=run_observer,
                       hash_file=file_hash, sampler=None):
    if sampler is None:
        from sample_stage import observe
        sampler=observe
    def owned(pid_check):
        if pid_check != pid:
            return None
        row=probe(witness,"--verify-runtime",str(pid),str(epoch),str(image),timeout=4)
        if row!={"outcome":"runtime-identity-matched"} or hash_file(image,134217728)!=expected:
            return None
        return "exact-native-launch"
    try:
        return sampler(pid,"exact-native-launch",folder,identity=owned,read_gate=gate)
    except (OSError,ValueError,subprocess.SubprocessError):
        return {"status":"native-sample-unavailable"}

def observe_first_open(witness, folder, selection, result, read_attr, gate, *, original=None, inventory=None, finder_bundle=None):
    summary={"attempted":False,"outcome":"not-attempted","runtimeBytesMatched":False,
             "normalQuitObserved":False,"ownedProcessesGone":False,"gatekeeperPolicyUnchanged":False,
             "gatekeeperQualified":False,"windowVerified":False}
    policy_hash=started=None
    try:
        if finder_bundle is not None:
            from finder_compare import admission, anchor
            guard(original is None and inventory is not None and admission(os.environ) == "finder" and
                  finder_bundle.name == APP and finder_bundle.parent.name.startswith("hub-first-open-finder-") and
                  finder_bundle.parent.parent == Path.home().resolve(strict=True) / "Applications" and
                  not os.path.lexists(folder / APP), "finder-open-path")
            anchor(finder_bundle.parent, True)
            anchor(finder_bundle)
        if original is None:
            check_session(selection,result,gate)
        else:
            from untouched_pair import admission
            admission(os.environ,original)
            guard(inventory is not None and gate()=="assessments enabled" and
                  not os.environ.get("HUB_MAC_STARTUP_DIAGNOSTIC_ROOT"),"comparison-original-unverified")
        guard(witness.is_absolute() and witness.resolve(strict=True)==witness and os.access(witness,os.X_OK),
              "open-witness-path")
        source=folder/ZIP
        bundle=(finder_bundle or folder/APP) if original is None else original
        payload=selection["payloadIdentity"]
        images=list((bundle/"Contents/MacOS").iterdir())
        guard(len(images)==1,"open-executable-selection")
        metadata=("com.apple.quarantine","com.apple.metadata:kMDItemWhereFroms")
        if original is None:
            with PinnedZip(folder,source,"arm64",selection["sha256"],selection["size"]) as pin:
                verify_images(bundle,images[0],payload)
                guard(classify_propagation(read_attr(source,QUARANTINE),read_attr(bundle,QUARANTINE))
                      =="browser-event-matches","open-quarantine-changed")
                pin.require_unchanged()
        else:
            guard(all(read_attr(bundle,k) is None for k in metadata),"comparison-original-marked")
            verify_images(bundle,images[0],payload)
        expected_bundle_id=bundle_identifier(bundle)
        if inventory is not None:
            summary["inventorySHA256"]=inventory(bundle,payload)
            summary["quarantineClass"]="browser-event-matches" if original is None else "none-ever-download"
            attr_baseline=tuple(read_attr(bundle,k) for k in metadata)
        if inventory is not None and os.environ.get("HUB_CAPTURE_BOUND_POLICY")=="1":
            from policylog import signature_hash
            from datetime import datetime
            started=datetime.now()
            policy_hash=signature_hash(bundle)
        summary["attempted"]=True
        diagnostic_path=os.environ.get("HUB_MAC_STARTUP_DIAGNOSTIC_ROOT")
        requester=os.environ.get("HUB_MAC_LAUNCH_REQUESTER","workspace")
        guard(requester in ("workspace","system-client"),"open-launch-requester")
        system_client=requester=="system-client"
        guard(not (system_client and diagnostic_path),"open-launch-requester")
        if system_client: summary["launchRequester"]=requester
        startup_root=nonce=None
        if diagnostic_path:
            parent=Path(diagnostic_path)
            st=parent.lstat()
            guard(parent.is_absolute() and parent.resolve(strict=True)==parent and
                  stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and stat.S_IMODE(st.st_mode)==0o700,
                  "open-private-witness-root")
            nonce=secrets.token_hex(16)
            startup_root=parent/("hub-mac-startup-"+nonce)
            startup_root.mkdir(mode=0o700)
            summary["startupDiagnostic"]=safe_startup_result(None)
            row=run_observer(witness,"--diagnostic-first-open",str(bundle),str(startup_root),timeout=40)
        else:
            row=run_observer(witness,"--system-client-first-open" if system_client else "--first-open",
                             str(bundle),timeout=40)
        outcome=row.get("outcome")
        guard(outcome in ("open-error","open-unresolved","bundle-path-unverified",
                          "matching-app-already-running","running-identity-unverified",
                          "running-identity-observed") or (system_client and outcome in (
                          "open-client-unavailable","open-client-failed-unclassified","open-client-timeout")),
              "open-witness-output")
        summary["outcome"]=outcome
        if os.environ.get("HUB_CAPTURE_PROMPT_METADATA")=="1":
            summary["systemPromptObservation"]=safe_prompt_result(row.get("systemPromptObservation"))
        if system_client and type(row.get("requestAcknowledged")) is bool:
            summary["openRequestAcknowledged"]=row["requestAcknowledged"]
        if outcome=="open-unresolved":
            category=row.get("bundleProcessObservation")
            if row.get("callbackReturned") is False and category in ("none-visible","one-fresh-candidate","ambiguous"):
                summary.update(callbackReturned=False,bundleProcessObservation=category)
                for key in ("launchEventObserved","terminationEventObserved"):
                    if type(row.get(key)) is bool:
                        summary[key]=row[key]
        if outcome=="open-error":
            if row.get("errorKind") in ("osstatus","cocoa") and type(row.get("errorCode")) is int:
                summary.update(errorKind=row["errorKind"],errorCode=row["errorCode"])
        candidate=candidate_runtime(row,expected_bundle_id,images[0].name,system_client=system_client)
        if system_client and outcome=="running-identity-observed":
            guard(candidate is not None,"open-system-client-identity")
        if outcome=="running-identity-observed" or candidate is not None:
            pid,epoch=row.get("pid"),row.get("launchEpochMs")
            guard(type(pid) is int and pid>0 and type(epoch) is int and epoch>0,"open-witness-identity")
            image=Path(row["executable"])
            actual=Path(row["runtimeBundle"])
            before=root_proc(pid)
            guard(before and before.split(None,5)[5]==str(image),"open-process-image")
            verify_images(actual,image,payload)
            guard(bundle_identifier(actual)==expected_bundle_id,"open-runtime-bundle-id")
            guard(root_proc(pid)==before,"open-process-identity")
            if inventory is not None:
                guard(inventory(actual,payload)==summary["inventorySHA256"],"comparison-runtime-inventory")
                guard(root_proc(pid)==before,"open-process-identity")
                if original is not None:
                    guard(actual==bundle,"comparison-original-relocated")
            summary["runtimeBytesMatched"]=True
            summary["runtimePathDiffers"]=actual!=bundle
            if startup_root is not None:
                summary["startupDiagnostic"]=owned_startup_result(witness,startup_root,nonce,pid,epoch,image,
                                                                 payload["executableSHA256"])
                guard(root_proc(pid)==before,"open-process-identity")
            summary["windowObservation"]=window_evidence(witness,pid,epoch,image,before,details=summary)
            summary["windowVerified"]=summary["windowObservation"]=="app-window-observed"
            owned=scope(census(),pid,actual)
            guard(pid in owned and owned[pid][1]==str(image),"open-census-root")
            guard(root_proc(pid)==before,"open-process-identity")
            if os.environ.get("HUB_CAPTURE_OWNED_MAIN_SAMPLE")=="1":
                summary["mainThreadObservation"]=native_main_sample(
                    witness,pid,epoch,image,payload["executableSHA256"],folder,gate)
            quit_result=run_observer(witness,"--quit-observed",str(pid),str(epoch),str(image),timeout=22)
            summary["normalQuitObserved"]=quit_result.get("outcome")=="normal-quit-observed"
            if summary["normalQuitObserved"]:
                end=time.monotonic()+8
                while time.monotonic()<end:
                    rows=census()
                    alive={p for p,(_,t,e) in rows.items() if owned.get(p)==(t,e)}
                    if not alive and not scope(rows,pid,actual):
                        summary["ownedProcessesGone"]=True
                        break
                    time.sleep(.3)
            if inventory is not None and summary["ownedProcessesGone"]:
                guard(inventory(bundle,payload)==summary["inventorySHA256"] and
                      tuple(read_attr(bundle,k) for k in metadata)==attr_baseline,"comparison-postflight")
                summary["fullInventoryMatched"]=True
    except Exception as exc:
        code=str(exc)
        summary["failure"]=code if type(exc) is ValueError and re.fullmatch("[a-z-]{1,48}",code) else "open-observation-incomplete"
    if started is not None:
        from datetime import datetime
        from policylog import sample
        ended=datetime.now()
        # Allow collection time, without widening the allowed event interval.
        time.sleep(1)
        summary["policyObservation"]=sample(started,ended,policy_hash) if policy_hash else {"status":"signature-hash-unavailable"}
    try:summary["gatekeeperPolicyUnchanged"]=gate()=="assessments enabled"
    except Exception:pass
    return summary

def require_successful_observation(summary):
    guard(summary.get("outcome")=="running-identity-observed" and
          all(summary.get(key) is True for key in ("attempted","runtimeBytesMatched","windowVerified",
              "normalQuitObserved","ownedProcessesGone","gatekeeperPolicyUnchanged")) and
          summary.get("gatekeeperQualified") is False and "failure" not in summary,
          "stock-first-open-unverified")
