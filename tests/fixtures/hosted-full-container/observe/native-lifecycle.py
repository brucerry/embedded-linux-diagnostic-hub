import hashlib, os, re, signal, subprocess, sys, time
from pathlib import Path
from x11_delete import select, request_delete

ASAR = 'cd959117eccac2a5a792f78d971c7b34a9a6622c950a2728e1c431a0ad1a178b'
TITLES = ('Diagnostic Hub · Embedded Linux', 'Diagnostic Hub')

def pstat(pid):
    try:
        row = Path('/proc', str(pid), 'stat').read_text().rsplit(') ', 1)[1].split()
        return row[0], int(row[1]), int(row[2]), int(row[19])
    except (OSError, ValueError, IndexError):
        return None

def descends(pid, root, lookup=pstat):
    seen = set()
    while pid > 1 and pid not in seen and len(seen) < 32:
        if pid == root:
            return True
        seen.add(pid)
        value = lookup(pid)
        if value is None: return False
        pid = value[1]
    return False

def same_live_identity(before, after):
    # Scheduler status may change while ownership stays the same.
    return bool(before and after and before[0] not in 'ZXx' and after[0] not in 'ZXx'
                and before[1:] == after[1:])

def fuse_at(path):
    out = subprocess.run(['/usr/bin/findmnt','--mountpoint',str(path),'-nro','FSTYPE'],
                         text=True,capture_output=True,timeout=2).stdout.strip()
    return out == 'fuse' or out.startswith('fuse.')

def windows(env):
    return sorted({x for t in TITLES for x in select(env,t)})

def window_pid(window,env):
    out = subprocess.check_output(['/usr/bin/xprop','-id',window,'_NET_WM_PID'],
                                  env=env,text=True,timeout=3).strip()
    match = re.fullmatch(r'_NET_WM_PID\(CARDINAL\) = ([0-9]+)',out)
    assert match and int(match[1]) > 1
    return int(match[1])

def group(pgid):
    found = {}
    for f in Path('/proc').iterdir():
        if f.name.isascii() and f.name.isdigit():
            pid=int(f.name)
            st=pstat(pid)
            if st and st[2]==pgid and st[0]!='Z':
                found[pid]=st[3]
    return found

def stop_owned_group(child, initial):
    if not initial:
        return
    for sig in (signal.SIGTERM,signal.SIGKILL):
        live=group(child.pid)
        for pid,t in initial.items():
            st=pstat(pid)
            if st and st[0]!='Z' and st[2]==child.pid and st[3]==t and live.get(pid)==t:
                try:
                    os.kill(pid,sig)
                except ProcessLookupError:
                    pass
        try:
            child.wait(timeout=2)
        except subprocess.TimeoutExpired:
            pass
        if not any((st:=pstat(p)) and st[0]!='Z' and st[2]==child.pid and st[3]==t
                   for p,t in initial.items()):
            return
        time.sleep(.25)

from collect import namespace, read_bounded, snapshot
from mount_id import select_mount
from teardown import verdict

def run(image, root):
    assert os.getuid() != 0 and root.is_dir() and root.stat().st_uid == os.getuid()
    assert root.stat().st_mode & 0o077 == 0
    for k in ('home','tmp','profile','xdg-run'):
        (root/k).mkdir(mode=0o700)
    env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8','HOME':str(root/'home'),
         'DISPLAY':os.environ['DISPLAY'],'XAUTHORITY':os.environ['XAUTHORITY'],
         'HUB_RUNTIME_ROOT':str(root),'TMPDIR':str(root/'tmp'),
         'XDG_RUNTIME_DIR':str(root/'xdg-run'),
         'DBUS_SESSION_BUS_ADDRESS':'unix:path='+str(root/'no-session-bus'),
         'ELECTRON_OZONE_PLATFORM_HINT':'x11'}
    stage='private-display'
    assert not windows(env)
    with (root/'stdout').open('xb') as out, (root/'stderr').open('xb') as err:
        child=subprocess.Popen([image,'--user-data-dir='+str(root/'profile')],
            env=env,cwd=root,stdin=subprocess.DEVNULL,stdout=out,stderr=err,start_new_session=True)
        owned=group(child.pid)
        accepted=False
        try:
            stage='native-window'
            for _ in range(120):
                assert child.poll() is None
                owned.update(group(child.pid))
                ids=windows(env)
                if ids: break
                time.sleep(.2)
            else: raise RuntimeError('window deadline')
            assert len(ids)==1
            win=ids[0]
            pid=window_pid(win,env)
            identity=pstat(pid)
            assert identity and descends(pid,child.pid) and identity[2]==child.pid
            stage='native-mount-and-bundle'
            exe=Path(os.readlink('/proc/'+str(pid)+'/exe'))
            mount=exe.parent
            assert exe.name=='diagnostic-hub' and mount.name.startswith('.mount_')
            assert mount.parent.resolve()==(root/'tmp').resolve() and fuse_at(mount)
            with (mount/'resources/app.asar').open('rb') as f:
                digest=hashlib.sha256()
                for block in iter(lambda:f.read(1 << 20),b''): digest.update(block)
                assert digest.hexdigest()==ASAR
            stage='close-owned-group'
            observed=group(child.pid)
            owned.update(observed)
            assert observed.get(pid)==identity[3]
            stage='admit-external-cleanup-witness'
            observed_ns=namespace()
            app_ns=os.stat('/proc/'+str(pid)+'/ns/mnt')
            assert (app_ns.st_dev,app_ns.st_ino)==observed_ns
            (mount_id, _, _)=select_mount(
                read_bounded('/proc/self/mountinfo',2*1024*1024).decode(),
                str(mount.parent),mount.name)
            assert observed.get(pid)==identity[3]
            pinned_cleanup=dict(namespace=observed_ns,started=time.monotonic_ns(),
                owned=list(observed.items()),mount_id=mount_id,mount_path=str(mount))
            stage='close-owned-window'
            assert same_live_identity(identity,pstat(pid)) and window_pid(win,env)==pid
            assert same_live_identity(identity,pstat(pid))
            print('native FUSE window and matching bundle admitted for close',flush=True)
            stage='close-protocol'
            request_delete(env,win)
            stage='close-exit-status'
            assert child.wait(timeout=12)==0
            stage='native-retirement'
            for _ in range(40):
                live=group(child.pid)
                original=[p for p,t in observed.items() if (v:=pstat(p)) and v[0]!='Z' and v[3]==t]
                if not live and not original and not fuse_at(mount) and not windows(env): break
                time.sleep(.2)
            else: raise RuntimeError('retirement deadline')
            stage='independent-process-and-mount-retirement'
            early=snapshot(mount.parent,mount,list(observed))
            time.sleep(.2)
            late=snapshot(mount.parent,mount,list(observed))
            assert verdict(pinned_cleanup,[early,late])=='cleanup_observed'
            accepted=True
        except (AssertionError,OSError,RuntimeError,subprocess.SubprocessError):
            raise SystemExit('native lifecycle failed at '+stage)
        finally:
            if not accepted:
                stop_owned_group(child, owned)
    print('native FUSE window, matching bundle and normal close verified')

if __name__=='__main__':
    run(Path(sys.argv[1]).absolute(),Path(sys.argv[2]).absolute())
