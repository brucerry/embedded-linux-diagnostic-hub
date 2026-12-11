"""Dedicated no-NIC guest fixture entry, after stock private display setup."""
import hashlib
import json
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
ENVELOPE=HOME/'envelope'
FIXTURE=Path('/fixture')
DESC=FIXTURE/'diagnostic-hub-witness-payload.json'
BUNDLE_SHA='23d69dcbd61b28b417095d05e624bb8fc7cd8c6f0aeb23f1a1ecd8cc3c995cf7'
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

def verify_observer(bundle):
    require(hashlib.sha256(bundle).hexdigest()==BUNDLE_SHA,'private observer mismatch')

def compare_loader(app,has_bundled_files):
    base={'PATH':'/usr/bin:/bin','LANG':'C','LC_ALL':'C'}
    bundled=app/'usr/lib'
    if has_bundled_files:
        st=bundled.lstat()
        require(stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and not st.st_mode&0o022 and
                bundled.resolve(strict=True)==bundled,'unverified bundled library directory')
    def resolves(env):
        outcome=subprocess.run(['/lib64/ld-linux-x86-64.so.2','--list',str(app/'diagnostic-hub')],
                               env=env,capture_output=True,timeout=8)
        return (outcome.returncode==0 and b'=>' in outcome.stdout and
                b'not found' not in outcome.stdout+outcome.stderr)
    plain=resolves(base)
    if not has_bundled_files:
        return ('NO_BUNDLED_LIBS', '') if plain else ('PACKAGED_UNRESOLVED', None)
    aligned={**base,'LD_LIBRARY_PATH':str(bundled)}
    packaged=resolves(aligned)
    if not packaged:
        return 'PACKAGED_UNRESOLVED',None
    return ('BOTH_RESOLVE' if plain else 'BUNDLED_PATH_REQUIRED'),str(bundled)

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
    require(verify_installed(ENVELOPE/'app',raw,uid)==81,'launcher source differs')
    bundle=fixed_read(FIXTURE/'cooperative-guest-arm-gated.cjs',4*1024*1024,0)
    verify_observer(bundle)
    has_bundled_files=any(row['path'].startswith('app/usr/lib/') for row in json.loads(raw)['files'])
    loader_status,bundled_path=compare_loader(ENVELOPE/'app',has_bundled_files)
    print('HUB_COOPERATIVE_LOADER',loader_status,flush=True)
    require(bundled_path is not None,'guest bundled loader dependencies unresolved')
    os.environ.clear()
    os.environ.update(HOME=str(HOME),PATH='/usr/bin:/bin',LANG='C.UTF-8',LC_ALL='C.UTF-8',
                      DISPLAY=display,XAUTHORITY=str(auth),ELECTRON_RUN_AS_NODE='1',
                      LIBGL_DRIVERS_PATH='/lib/x86_64-linux-gnu/dri',FONTCONFIG_FILE='/etc/fonts/fonts.conf',
                      PYTHONDONTWRITEBYTECODE='1')
    if bundled_path:
        os.environ['LD_LIBRARY_PATH']=bundled_path
    result=run_cooperative_terminal([str(ENVELOPE/'app/diagnostic-hub'),str(FIXTURE/'cooperative-packaged-guest.cjs')],secrets.token_hex(16),uid)
    require(result=={'appProtocolAccepted':True,'peerEOFObserved':True,'pidfdRetirementObserved':True,
                     'releaseQualified':False,'memoryQualified':False},'incomplete cooperative diagnostic')
    print('HUB_COOPERATIVE_GUEST_DIAGNOSTIC_ONLY',flush=True)

if __name__=='__main__':
    main()
