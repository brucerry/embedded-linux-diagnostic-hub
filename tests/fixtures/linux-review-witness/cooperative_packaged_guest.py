"""Dedicated no-NIC inventory calibration; never launches the application."""
import os
import re
import stat
import time
import subprocess
from pathlib import Path
from admit_launch import admit
from verify_installed import verify_installed

HOME=Path('/home/tester')
ROOT=HOME/'installed'
ENVELOPE=HOME/'envelope'
FIXTURE=Path('/fixture')
DESC=FIXTURE/'diagnostic-hub-witness-payload.json'
def require(ok, stage):
    if not ok:
        raise ValueError(stage)
def fixed_read(path, cap, owner):
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as stream:
        file=os.fstat(stream.fileno())
        require(stat.S_ISREG(file.st_mode) and file.st_uid==owner and not file.st_mode&0o022 and
                0<file.st_size<=cap,'unreviewed guest input')
        data=stream.read(cap+1)
    require(len(data)==file.st_size,'unexpected guest input size')
    return data

def inventory_timing(roots, raw, uid, *, verify=verify_installed, clock=time.monotonic_ns):
    elapsed=[]
    for root in roots:
        started=clock()
        require(verify(root,raw,uid)==81,'inventory calibration identity')
        stopped=clock()
        require(type(started) is int and type(stopped) is int and
                0 <= stopped-started <= 60_000_000_000,'inventory calibration duration')
        elapsed.append((stopped-started+999_999)//1_000_000)
    return tuple(elapsed)

def main():
    uid=os.getuid()
    require(uid==os.geteuid()==int(os.environ['HUB_EXPECT_UID'])!=0,'wrong guest UID')
    require(os.getgid()==os.getegid()==int(os.environ['HUB_EXPECT_GID']),'wrong guest GID')
    require(os.environ.get('HUB_RECORDS_MODE')=='authentic','authentic installed records required')
    require([x.name for x in Path('/sys/class/net').iterdir()]==['lo'],'guest network not isolated')
    cap=re.search(r'^CapEff:\s+([0-9a-f]+)$',Path('/proc/self/status').read_text(),re.M)
    require(cap and int(cap[1],16)==0,'unexpected guest capabilities')
    require(subprocess.run(['/usr/bin/unshare','--user','--map-root-user','--mount','--pid','--fork','--net','/bin/busybox','true'],
                           timeout=8).returncode==0,'guest namespace guard')
    display=os.environ.get('DISPLAY','')
    require(re.fullmatch(r':[0-9]+(?:\.0)?',display),'expected private display')
    auth=HOME/'.display-auth'
    require(os.environ.get('XAUTHORITY')==str(auth) and stat.S_IMODE(auth.lstat().st_mode)==0o600,'expected display cookie')
    fixed_read(auth,4096,uid)
    raw=fixed_read(DESC,4*1024*1024,0)
    admit(ROOT,raw,uid)
    installed,envelope=inventory_timing((ROOT/'app',ENVELOPE/'app'),raw,uid)
    print('HUB_COOPERATIVE_INVENTORY_TIMING',installed,envelope,flush=True)
    print('HUB_COOPERATIVE_INVENTORY_ONLY',flush=True)

if __name__=='__main__':
    main()
