#!/usr/bin/env python3
"""Produce only approved fixed-enum aggregate availability, after successful PID1 observation."""
import collections
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import stat
import sys

SOURCE = runpy.run_path(str(Path(__file__).with_name("observe-stock-appimage-pid1.py")))
REQUESTS = SOURCE["REQUESTS"]
ROLE_STAGES = SOURCE["ROLE_STAGES"]
ROW_KEYS = {"pid","startTicks","appType","procType","classification","commandShape",
            "stockExecutableMatch","availability","loaderQualification","forcedApplicability","isolateCoverage"}
VALUES = (set(SOURCE["APP_TYPES"]) | {"unknown","not-reported"}, SOURCE["PROC_ENUM"],
          {"main","renderer","utility","gpu-process","zygote","ppapi","ppapi-broker","unconfirmed"},
          SOURCE["CMD_SHAPES"])
RECEIPT_KEYS = {"schema","mode","source","tree","archiveSHA256","namespace","outerNamespace","worker",
                "workerExit","adoptedWaits","captureCensusSHA256","checkpoints","roleInventory",
                "roleQualification","selfOnlyBeforeExit","wholeNamespaceCensus","releaseAcceptance"}

def require(condition):
    if not condition:
        raise ValueError("Redacted summary refused.")

def unique(pairs):
    out = {}
    for k,v in pairs:
        require(k not in out)
        out[k] = v
    return out

def decode(raw):
    return json.loads(raw, object_pairs_hook=unique, parse_constant=lambda _:require(False))

def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def stable(st):
    return (st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns,st.st_ctime_ns,st.st_nlink,st.st_uid,st.st_mode)

def open_private_dir(directory):
    require(directory.is_absolute() and directory.resolve(strict=True) == directory)
    fd = os.open(directory,os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
    st = os.fstat(fd)
    require(st.st_uid == os.getuid() and stat.S_ISDIR(st.st_mode) and stat.S_IMODE(st.st_mode) == 0o700)
    return fd

def read_leaf(directory, leaf, limit):
    fd = open_private_dir(directory)
    try:
        f = os.open(leaf, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC, dir_fd=fd)
        with os.fdopen(f,"rb") as handle:
            first = os.fstat(handle.fileno())
            require(stat.S_ISREG(first.st_mode) and first.st_uid == os.getuid() and first.st_nlink == 1 and stat.S_IMODE(first.st_mode) == 0o600 and 0 < first.st_size <= limit)
            raw = handle.read(limit+1)
            require(len(raw) == first.st_size and stable(os.fstat(handle.fileno())) == stable(first))
            require(stable(os.stat(leaf,dir_fd=fd,follow_symlinks=False)) == stable(first))
            return raw
    finally:
        os.close(fd)

def summarize(audit_raw, receipt_raw, expected):
    require(__debug__)
    audit, receipt = decode(audit_raw), decode(receipt_raw)
    require(set(expected)=={"commit","tree","runId","runAttempt","archiveSHA256"})
    for key in ("commit","tree"):
        require(re.fullmatch(r"[a-f0-9]{40}",expected[key]) is not None)
    require(re.fullmatch(r"[a-f0-9]{64}",expected["archiveSHA256"]) is not None)
    require(re.fullmatch(r"[1-9][0-9]{0,19}",expected["runId"]) is not None and expected["runAttempt"]=="1")
    require(set(receipt)==RECEIPT_KEYS and receipt["schema"]=="stock-appimage-private-pid1-mixed/v1")
    require(receipt["mode"]=="normal" and receipt["source"]==expected["commit"] and receipt["tree"]==expected["tree"] and receipt["archiveSHA256"]==expected["archiveSHA256"])
    require(type(receipt["workerExit"]) is int and receipt["workerExit"]==0 and receipt["roleQualification"] is False and receipt["wholeNamespaceCensus"] is True and receipt["selfOnlyBeforeExit"] is True and receipt["releaseAcceptance"] is False)
    require(receipt["captureCensusSHA256"]==digest(audit_raw))
    require(set(audit)=={"schemaVersion","kind","status","releaseAcceptance","wholeGroupVerified","loaderQualified","forcedGC","exactScope","mode","forcedQualification","roleQualification","isolateCoverage","workloadIdentity","ssh","export","captureInput","source","package","runtime","loader","profileToken","checkpointCoverage","retirement","diagnostic"})
    require(audit["wholeGroupVerified"] is False and audit["forcedGC"] is False)
    require(type(audit["schemaVersion"]) is int and audit["schemaVersion"]==1 and audit["kind"]=="stock-linux-observed-census" and audit["status"]=="diagnostic-only" and audit["exactScope"]=="stock-AppImage-role-observation-diagnostic")
    require(audit["mode"]=="normal" and audit["releaseAcceptance"] is False and audit["roleQualification"] is False and audit["loaderQualified"] is False and audit["forcedQualification"] is False and audit["isolateCoverage"]=="unproven")
    require(audit["runtime"]["sandbox"] is True and audit["runtime"]["packageApp"] is True and audit["retirement"]["knownRetired"] is True)
    require(set(audit["source"])=={"version","commit","tree","runId","runAttempt"} and audit["source"]["version"]=="0.6.0")
    require(all(audit["source"][key]==expected[key] for key in ("commit","tree","runId","runAttempt")))
    require(set(audit["package"])=={"name","bytes","sha256"} and type(audit["package"]["bytes"]) is int and audit["package"]["bytes"]>0)
    require(audit["package"]["sha256"]==expected["archiveSHA256"] and audit["package"]["name"]=="Diagnostic-Hub-linux-x64.AppImage")
    app, kernel = audit["checkpointCoverage"],receipt["checkpoints"]
    require([x["stage"] for x in app]==list(REQUESTS) and [x["stage"] for x in kernel]==list(REQUESTS))
    replay=[SOURCE["verify_role_observation"](a,k) for a,k in zip(app,kernel,strict=True)]
    require(replay==receipt["roleInventory"])
    stages=[]
    for stage,rows in zip(REQUESTS,replay,strict=True):
        if stage not in ROLE_STAGES:
            require(rows==[])
            continue
        require(type(rows) is list and 1 <= len(rows) <= 64)
        counts=collections.Counter()
        for row in rows:
            require(set(row)==ROW_KEYS)
            values=tuple(row[k] for k in ("appType","procType","classification","commandShape"))
            require(all(type(v) is str and v in allow for v,allow in zip(values,VALUES,strict=True)))
            require(type(row["stockExecutableMatch"]) is bool and row["loaderQualification"] is False and row["forcedApplicability"]=="unproven" and row["isolateCoverage"]=="unproven")
            a=row["availability"]
            require(set(a)=={"smaps","maps","managed"} and a["smaps"] in ("observed","unavailable") and a["maps"] in ("observed","unavailable") and a["managed"] in ("main-node-memory","current-window-v8-heap-only","unavailable"))
            counts[(*values,row["stockExecutableMatch"],a["smaps"],a["maps"],a["managed"])]+=1
        groups=[]
        for (app_type,proc_type,classification,shape,stock,smaps,maps,managed),count in sorted(counts.items()):
            groups.append({"appType":app_type,"procType":proc_type,"classification":classification,"commandShape":shape,
                "stockExecutableMatch":stock,"availability":{"smaps":smaps,"maps":maps,"managed":managed},"count":count})
        require(sum(group["count"] for group in groups)==len(rows))
        stages.append({"stage":stage,"total":len(rows),"groups":groups})
    require([s["stage"] for s in stages]==[s for s in REQUESTS if s in ROLE_STAGES])
    result={"schema":"stock-linux-role-availability-summary/v1","source":{"commit":expected["commit"],"tree":expected["tree"],"runId":expected["runId"],"runAttempt":expected["runAttempt"]},
        "archiveSHA256":expected["archiveSHA256"],"receiptSHA256":digest(receipt_raw),"auditSHA256":digest(audit_raw),
        "releaseAcceptance":False,"roleQualification":False,"loaderQualification":False,"forcedApplicability":"unproven","isolateCoverage":"unproven","stages":stages}
    raw=(json.dumps(result,sort_keys=True,separators=(",",":"),ensure_ascii=True)+"\n").encode("ascii")
    require(0<len(raw)<=64*1024)
    return raw

def main():
    require(len(sys.argv)==4 and __debug__)
    root,custody,summary_dir=map(Path,sys.argv[1:])
    require(len({root,custody,summary_dir})==3)
    parent=Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    require(all(d.parent==parent for d in (root,custody,summary_dir)))
    require(root.name.startswith(".hub-native-cancel-") and custody.name.startswith(".hub-pid1-custody-") and summary_dir.name.startswith(".hub-redacted-role-"))
    identities=[]
    for d in (root,custody,summary_dir):
        fd=open_private_dir(d)
        try:
            st=os.fstat(fd)
            identities.append((st.st_dev,st.st_ino))
        finally:
            os.close(fd)
    require(len(set(identities))==3)
    expected={"commit":os.environ["GITHUB_SHA"],"tree":os.environ["HUB_TEST_SOURCE_TREE"],"runId":os.environ["GITHUB_RUN_ID"],"runAttempt":os.environ["GITHUB_RUN_ATTEMPT"],"archiveSHA256":os.environ["HUB_TEST_NATIVE_CANCEL_APPIMAGE_SHA256"]}
    audit=read_leaf(root,"native-stock-linux-observed-mixed.json",512*1024)
    receipt=read_leaf(custody,"native-stock-census-pid1.json",256*1024)
    result=summarize(audit,receipt,expected)
    fd=open_private_dir(summary_dir)
    try:
        with os.fdopen(os.open("role-availability.json",os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=fd),"wb") as out:
            out.write(result)
            out.flush()
            os.fsync(out.fileno())
    finally:
        os.close(fd)
    require(read_leaf(summary_dir,"role-availability.json",64*1024)==result)
    print("HUB_STOCK_REDACTED_ROLE_SUMMARY=ready",flush=True)

if __name__=="__main__":
    try:
        main()
    except Exception:
        print("HUB_STOCK_REDACTED_ROLE_SUMMARY=refused",file=sys.stderr,flush=True)
        sys.exit(1)
