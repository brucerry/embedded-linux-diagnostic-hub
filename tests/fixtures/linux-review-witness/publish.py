"""Seal real installer output after the exact host install and retirement succeed."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import tempfile

import bridge

ARCHIVE = "cc77f61dccf5c035d48d8e22ea2a07dfede8a02943db480ba5bc5019897517dd"
PRODUCT_HEAD = "84eaa2f27949c3964950bea0f371b512aab75d91"
MANIFEST = bridge.PIN
MARKERS = (
    "FRESH_INSTALL_EXPECTED_PROMPT_CONFIRMED",
    "FRESH_INSTALL_PROCESS_RESULT 0 True False True",
    "FRESH_INSTALL_PAYLOAD_AND_RETIREMENT_OK 81 NO_APP_LAUNCH",
    "FRESH_INSTALL_TEST_CONTAINER_RETIRED",
)
RECEIPT_SCHEMA = 1

def read_owned(p,limit):
    s=p.lstat()
    bridge.require(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.getuid()
                   and s.st_gid==os.getgid() and s.st_mode&0o077==0 and 0<s.st_size<=limit,
                   "host receipt or input identity")
    with os.fdopen(os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
        bridge.require(bridge.snapshot(os.fstat(f.fileno()))==bridge.snapshot(s),"host input changed before read")
        b=f.read(limit+1)
        bridge.require(len(b)==s.st_size and bridge.snapshot(os.fstat(f.fileno()))==bridge.snapshot(s),"host input changed while reading")
    return b

def check_markers(b):
    bridge.require(b.decode('ascii').splitlines()==list(MARKERS),"native install receipt incomplete or unexpected")

def sha(path):
    with path.open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()

def atomic_seal(home,descriptor,markers,output,*,synthetic_control=False):
    uid,gid=os.getuid(),os.getgid()
    bridge.require(uid==os.geteuid()!=0 and gid==os.getegid()>0,"host standard account")
    os.umask(0o077)
    for p in (home,output):
        st=p.lstat()
        bridge.require(p.is_absolute() and p.resolve(strict=True)==p and stat.S_ISDIR(st.st_mode)
                       and (st.st_uid,st.st_gid,stat.S_IMODE(st.st_mode))==(uid,gid,0o700),
                       "isolated host directories")
    bridge.require(not output.is_relative_to(home),"host/guest custody overlap")
    check_markers(read_owned(markers,8192))
    raw=read_owned(descriptor,4*1024*1024)
    bridge.require(hashlib.sha256(raw).hexdigest()==MANIFEST,"exact descriptor mismatch")
    base=output/"install.cpio"
    meta=output/"install-handoff.json"
    bridge.require(not os.path.lexists(base) and not os.path.lexists(meta),"sealed output already exists")
    with tempfile.TemporaryDirectory(dir=output,prefix=".handoff-") as d:
        tmp=Path(d)/"candidate.cpio"
        count,seen_uid,seen_gid=bridge.exact_copy(home/"installed",raw,tmp)
        bridge.require((count,seen_uid,seen_gid)==(84,uid,gid),"verified host payload and metadata counts")
        receipt=dict(schemaVersion=RECEIPT_SCHEMA,productCommit=PRODUCT_HEAD,archiveSHA256=ARCHIVE,
                     manifestSHA256=MANIFEST,cpioSHA256=sha(tmp),cpioBytes=tmp.stat().st_size,
                     checkedFiles=count,uid=uid,gid=gid,recordSource="synthetic-control" if synthetic_control else "verified-host-installer")
        pending=Path(d)/"receipt.json"
        with pending.open("x",encoding="ascii") as f:
            json.dump(receipt,f,sort_keys=True,separators=(',',':'))
            f.write('\n'); f.flush(); os.fsync(f.fileno())
        os.link(tmp,base)
        try:
            os.link(pending,meta)
        except BaseException:
            base.unlink()
            raise
    print(("HOST_SYNTHETIC_HANDOFF_CONTROL_SEALED" if synthetic_control else "HOST_REAL_INSTALL_HANDOFF_SEALED"),count,uid,gid,receipt["cpioSHA256"],flush=True)
    return receipt

def main():
    p=argparse.ArgumentParser()
    for flag in ("home","descriptor","markers","output"):
        p.add_argument("--"+flag,type=Path,required=True)
    p.add_argument("--synthetic-control",action="store_true")
    a=p.parse_args()
    atomic_seal(a.home,a.descriptor,a.markers,a.output,synthetic_control=a.synthetic_control)

if __name__=="__main__":
    main()
