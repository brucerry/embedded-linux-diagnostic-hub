#!/usr/bin/python3
"""Dormant hosted x64 Landlock ABI version-only observation."""
import ctypes
import os
import re
import sys

ACTIVE = True
STAGE = "admission"

def need(ok):
    if not ok:
        raise ValueError(STAGE)

def main():
    global STAGE
    need(ACTIVE and len(sys.argv)==1 and os.getuid()==os.geteuid()!=0 and os.getgid()==os.getegid())
    need(os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64")
    need(os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GITHUB_ACTOR")=="brucerry")
    im=os.environ.get("ImageOS","")
    ver=os.environ.get("ImageVersion","")
    need(im=="ubuntu24" and re.fullmatch(r"[0-9]{8}\.[0-9]{1,5}\.[0-9]{1,5}",ver))
    u=os.uname()
    need(u.sysname=="Linux" and u.machine=="x86_64" and re.fullmatch(r"[A-Za-z0-9.+_-]{1,100}",u.release))
    STAGE="abi-query"
    # x86-64 landlock_create_ruleset(NULL,0,LANDLOCK_CREATE_RULESET_VERSION).
    # Exactly one version query; no ruleset, FD, policy or namespace mutation.
    need(ctypes.sizeof(ctypes.c_void_p)==8 and ctypes.sizeof(ctypes.c_long)==8)
    libc=ctypes.CDLL(None,use_errno=True)
    libc.syscall.restype=ctypes.c_long
    ctypes.set_errno(0)
    ret=libc.syscall(ctypes.c_long(444),ctypes.c_void_p(None),ctypes.c_size_t(0),ctypes.c_uint(1))
    err=ctypes.get_errno()
    if ret==-1:
        need(err in (38,95,1,13,22))
        status="unavailable-or-denied"
        version="none"
        abi9="false"
    else:
        need(1<=ret<=1024 and err==0)
        status="version-observed"
        version=str(ret)
        abi9="true" if ret>=9 else "false"
    STAGE="notice"
    msg="arch=x86_64 kernel="+u.release+" imageOS="+im+" imageVersion="+ver+" status="+status+" abi="+version+" errno="+str(err)+" abi9OrLater="+abi9+" policyCreated=false namespaceChanged=false socketCreated=false appExecuted=false closureQualified=false releaseAcceptance=false"
    need(len(msg)<=512 and re.fullmatch(r"[A-Za-z0-9._+= -]+",msg))
    print("::notice title=HUB_LINUX_ABI_OBSERVED::"+msg)

if __name__=="__main__":
    try:
        main()
    except (OSError,ValueError):
        print("::error title=HUB_LINUX_ABI_REFUSED::stage="+STAGE+" releaseAcceptance=false")
        sys.exit(1)
