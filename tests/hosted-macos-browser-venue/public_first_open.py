"""Ordinary first open of already-published v0.5.2, hosted diagnostics only."""
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import stat
import subprocess
import time
from archive_expansion import APP, QUARANTINE, UTILITY, classify_propagation, expansion_argv
from check_venue import SHA, SIZE
from collect_venue import accession, browser_fixture, guard
from public_payload import from_zip, verify_expansion
from witness_projection import public_window_evidence

def observe(witness,*args,timeout):
    q=subprocess.run((str(witness),*args),capture_output=True,check=True,timeout=timeout)
    guard(not q.stderr and 0<len(q.stdout)<=4096,"native-witness-output")
    row=json.loads(q.stdout)
    guard(type(row) is dict,"native-witness-shape")
    return row

def census():
    p=subprocess.run(("/bin/ps","-axo","pid=,ppid=,lstart=,comm="),capture_output=True,check=True,timeout=5)
    guard(0<len(p.stdout)<=1048576,"native-census-size")
    data={}
    for raw in p.stdout.decode().splitlines():
        a=raw.split(None,7)
        guard(len(a)==8 and a[0].isdigit() and a[1].isdigit(),"native-census-row")
        key=int(a[0]);guard(key not in data,"native-census-duplicate")
        data[key]=(int(a[1])," ".join(a[2:7]),a[7])
    return data

def scoped(rows,pid,bundle):
    known=set([pid]) if pid in rows else set()
    known.update(i for i,(_,_,exe) in rows.items() if exe.startswith(str(bundle)+"/Contents/"))
    for _ in range(len(rows)):
        extra={i for i,(parent,_,_) in rows.items() if parent in known}-known
        if not extra:break
        known.update(extra)
    return {i:rows[i][1:] for i in known}

def attr(p):
    x=subprocess.run(("/usr/bin/xattr","-p","-x",QUARANTINE,str(p)),capture_output=True,timeout=5)
    if x.returncode:
        if len(x.stderr)<1024 and b"No such xattr" in x.stderr:return None
        raise ValueError("native-quarantine-unreadable")
    guard(0<len(x.stdout)<=4096,"native-quarantine-bound")
    return bytes.fromhex(x.stdout.decode("ascii"))

def unchanged(file,q0,o0):
    q,o,sha,n=accession(file)
    guard((q,o,sha,n)==(q0,o0,SHA,SIZE),"public-archive-changed")

def fingerprint(st):
    return (st.st_dev,st.st_ino,st.st_mode,st.st_uid,st.st_nlink,st.st_size,st.st_ctime_ns,st.st_mtime_ns)

def target(bundle):
    with (bundle/"Contents/Info.plist").open("rb") as f:
        raw=f.read(65537)
    guard(0<len(raw)<=65536,"native-plist-size")
    info=plistlib.loads(raw)
    bundle_id,exe=info.get("CFBundleIdentifier"),info.get("CFBundleExecutable")
    guard(type(bundle_id) is str and re.fullmatch("[A-Za-z0-9.-]{1,128}",bundle_id) and
          type(exe) is str and len(exe)<=128 and exe==Path(exe).name and exe not in (".",".."),"native-plist-values")
    return bundle_id,exe

def stage(file,q0,o0,gate):
    unchanged(file,q0,o0)
    args=expansion_argv(file.parent,file)
    s=file.lstat()
    with os.fdopen(os.open(file,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as fp:
        guard(fingerprint(s)==fingerprint(os.fstat(fp.fileno())),"public-archive-replaced")
        expected=from_zip(fp,SHA,SIZE)
        guard(fingerprint(s)==fingerprint(os.fstat(fp.fileno()))==fingerprint(file.lstat()),"public-archive-replaced")
    guard(UTILITY.is_dir() and UTILITY.resolve(strict=True)==UTILITY and gate()=="assessments enabled","native-venue")
    with (UTILITY/"Contents/Info.plist").open("rb") as f:
        guard(plistlib.load(f).get("CFBundleIdentifier")=="com.apple.archiveutility","native-archive-utility-id")
    subprocess.run(args,check=True,timeout=15,capture_output=True)
    bundle=file.parent/APP
    last=time.monotonic()+40
    while time.monotonic()<last:
        if bundle.is_dir() and not bundle.is_symlink() and classify_propagation(q0,attr(bundle))=="browser-event-matches":
            try:
                receipt=verify_expansion(expected,bundle)
            except (OSError,ValueError):
                pass
            else:
                allowed={bundle,file}
                extra=set(file.parent.iterdir())-allowed
                if extra:
                    guard(extra=={file.parent/".DS_Store"},"native-unexpected-sibling")
                    meta=next(iter(extra)).lstat()
                    guard(stat.S_ISREG(meta.st_mode) and meta.st_uid==os.getuid() and meta.st_nlink==1 and meta.st_size<1048576,"native-finder-sidecar")
                unchanged(file,q0,o0)
                return bundle,expected,receipt
        time.sleep(.25)
    raise ValueError("public-expansion-unverified")

def open_public(file,q0,o0,gate):
    witness=Path(os.environ["HUB_PUBLIC_FIRST_OPEN_WITNESS"])
    guard(witness.is_absolute() and witness.resolve(strict=True)==witness and os.access(witness,os.X_OK),"public-witness")
    bundle,expected,expansion=stage(file,q0,o0,gate)
    bundle_id,exe=target(bundle)
    guard(gate()=="assessments enabled","native-policy-changed")
    row=observe(witness,"--first-open",str(bundle),timeout=40)
    outcome=row.get("outcome")
    receipt={**expansion,"version":"0.5.2","sha256":SHA,"archiveUtilityUsed":True,
      "externalDownloadProven":True,"quarantineEventLinked":True,"witnessAttempted":True,
      "outcome":outcome,"runtimeBytesMatched":False,"windowObserved":False,
      "normalQuitObserved":False,"ownedProcessesGone":False}
    guard(outcome in ("open-error","open-unresolved","bundle-path-unverified",
                      "matching-app-already-running","running-identity-unverified",
                      "running-identity-observed"),"public-native-outcome")
    matched=(outcome=="running-identity-observed" or
             (outcome=="open-unresolved" and row.get("bundleProcessObservation")=="one-fresh-candidate"))
    if matched:
        pid,birth=row.get("pid"),row.get("launchEpochMs")
        guard(type(pid) is int and pid>1 and type(birth) is int and birth>0,"public-native-pid")
        actual=Path(row["runtimeBundle"]); image=Path(row["executable"])
        guard(actual.is_absolute() and actual.name==APP and actual.resolve(strict=True)==actual and
              image==actual/"Contents/MacOS"/exe,"public-native-path")
        origin=census(); initial=scoped(origin,pid,actual)
        guard(pid in initial and initial[pid][1]==str(image),"public-native-census")
        birth_tuple=initial[pid]
        current=lambda:census().get(pid,(None,None,None))[1:]
        guard(current()==birth_tuple,"public-native-identity")
        guard(verify_expansion(expected,actual)==expansion and target(actual)==(bundle_id,exe) and
              current()==birth_tuple,"public-native-bytes")
        receipt["runtimeBytesMatched"]=True
        try:
            window=observe(witness,"--observe-window",str(pid),str(birth),str(image),timeout=11)
            guard(current()==birth_tuple,"public-native-identity")
            receipt.update(public_window_evidence(window,current()==birth_tuple,bundle,actual,row))
        finally:
            quit=observe(witness,"--quit-observed",str(pid),str(birth),str(image),timeout=22)
            receipt["normalQuitObserved"]=quit=={"outcome":"normal-quit-observed"}
            if receipt["normalQuitObserved"]:
                end=time.monotonic()+8
                while time.monotonic()<end:
                    rows=census()
                    if pid not in rows and not scoped(rows,pid,actual) and not any(initial.get(k)==v[1:] for k,v in rows.items()):
                        receipt["ownedProcessesGone"]=True
                        break
                    time.sleep(.25)
    receipt["policyUnchanged"]=gate()=="assessments enabled"
    unchanged(file,q0,o0)
    print("::notice title=Public v0.5.2 HTTPS first-open control::"+json.dumps(receipt,sort_keys=True),flush=True)
    guard(receipt["runtimeBytesMatched"] and receipt["normalQuitObserved"] and
          receipt["ownedProcessesGone"] and receipt["policyUnchanged"],"public-native-outcome-incomplete")
    return receipt

if __name__=="__main__":
    try:
        _,evidence=browser_fixture(post_download=open_public)
    except Exception as e:
        code=str(e) if isinstance(e,ValueError) and re.fullmatch(r"[a-z-]{1,60}",str(e)) else "public-native-unverified"
        print("PUBLIC_CONTROL_UNVERIFIED "+code)
        raise SystemExit(1)
