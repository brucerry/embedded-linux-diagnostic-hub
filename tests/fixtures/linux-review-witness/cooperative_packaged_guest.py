"""Dedicated no-NIC guest fixture entry, after stock private display setup."""
import hashlib
import os
import re
import secrets
import stat
import subprocess
from pathlib import Path
from admit_launch import admit
from verify_installed import verify_installed
from run_cooperative_terminal import run_cooperative_terminal

HOME=Path('/home/tester')
ROOT=HOME/'installed'
FIXTURE=Path('/fixture')
DESC=Path('/sealed-source/diagnostic-hub-setup-payload.json')
BUNDLE_SHA='3b8b1531939b7a646f5d7a3b26cb69c98e3e11f6fe63d666e02cb0e93f772555'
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
    require(verify_installed(ROOT/'app',raw,uid)==81,'installed app differs')
    bundle=fixed_read(FIXTURE/'cooperative-guest-arm-gated.cjs',4*1024*1024,0)
    require(hashlib.sha256(bundle).hexdigest()==BUNDLE_SHA,'private observer mismatch')
    os.environ.clear()
    os.environ.update(HOME=str(HOME),PATH='/usr/bin:/bin',LANG='C.UTF-8',LC_ALL='C.UTF-8',
                      DISPLAY=display,XAUTHORITY=str(auth),ELECTRON_RUN_AS_NODE='1',
                      LIBGL_DRIVERS_PATH='/lib/x86_64-linux-gnu/dri',FONTCONFIG_FILE='/etc/fonts/fonts.conf',
                      PYTHONDONTWRITEBYTECODE='1')
    result=run_cooperative_terminal([str(ROOT/'app/diagnostic-hub'),str(FIXTURE/'cooperative-packaged-guest.cjs')],secrets.token_hex(16),uid)
    require(result=={'appProtocolAccepted':True,'peerEOFObserved':True,'pidfdRetirementObserved':True,
                     'releaseQualified':False,'memoryQualified':False},'incomplete cooperative diagnostic')
    print('HUB_COOPERATIVE_GUEST_DIAGNOSTIC_ONLY',flush=True)

if __name__=='__main__':
    main()
