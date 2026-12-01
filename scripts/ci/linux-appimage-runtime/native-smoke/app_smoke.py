"""Observe only the known nonshipping Hub build in the private X11/cgroup scope."""
import hashlib,json,os,re,subprocess,time
from pathlib import Path
from x11_delete import select, request_delete

def h(path):
    out=hashlib.sha256()
    with Path(path).open('rb') as f:
        for part in iter(lambda:f.read(1<<20),b''):out.update(part)
    return out.hexdigest()

def observe_app(env,mark):
    env={**env,'HOME':'/work/app-home','XDG_CONFIG_HOME':'/work/app-home/config',
         'XDG_CACHE_HOME':'/work/app-home/cache','XDG_DATA_HOME':'/work/app-home/data',
         'DBUS_SESSION_BUS_ADDRESS':'unix:path=/work/no-host-bus'}
    Path(env['HOME']).mkdir(mode=0o700)
    known='9155dd17c16f0edeaadb74db4fd91e2730511cca83e8b130d59bab57aa4d4e4b'
    apk='345c0311f88423dacc1c88ad0880e0b4f83d54a8dc8d9927dbd2e1808df812be'
    assert os.access('/usr/bin/awk',os.X_OK)
    assert h('/app/diagnostic-hub')==known and h('/app/resources/app.asar')==apk
    titles=('Diagnostic Hub · Embedded Linux','Diagnostic Hub')
    def windows_for_hub():
        return sorted(set(x for title in titles for x in select(env,title)))
    assert not windows_for_hub()
    image='/capsule/Diagnostic-Hub-linux-x64.AppImage'
    imageHash='20486ab2bdc09a40caf6cec3666bd7485e1f5548fa3c67e98071a3dfbb6fd50a'
    assert h(image)==imageHash and not list(Path('/tmp').glob('appimage_extracted_*'))
    mark('image-admitted')
    args=[image,'--appimage-extract-and-run','--user-data-dir=/work/app-profile']
    with open('/work/app.stdout','xb') as o, open('/work/app.stderr','xb') as e:
        app=subprocess.Popen(args,env=env,cwd='/app',stdin=subprocess.DEVNULL,stdout=o,stderr=e)
        try:
            mark('app-started')
            until=time.monotonic()+20
            while time.monotonic()<until:
                assert app.poll() is None, 'private app exited before readiness'
                windows=select(env,titles[0])
                if windows: break
                time.sleep(.1)
            else:
                report=subprocess.run(['/usr/bin/xwininfo','-root','-tree'],env=env,check=True,
                                      timeout=3,capture_output=True).stdout
                Path('/work/private-x11-tree').write_bytes(report[:16384])
                raise RuntimeError('private app window not observed')
            assert len(windows)==1
            v=subprocess.run(['/usr/bin/xprop','-id',windows[0],'_NET_WM_PID'],env=env,
                             text=True,capture_output=True,check=True,timeout=2).stdout.strip()
            m=re.fullmatch(r'_NET_WM_PID\(CARDINAL\) = ([0-9]+)',v)
            assert m
            window_pid=int(m[1])
            owner=Path('/proc',str(window_pid))
            cursor=window_pid
            seen=set()
            while cursor!=app.pid and cursor>1 and cursor not in seen and len(seen)<8:
                seen.add(cursor)
                row=(Path('/proc',str(cursor))/'status').read_text()
                cursor=int(re.search(r'^PPid:[^\S\n]*(\d+)$',row,re.M)[1])
            assert cursor==app.pid,'window not descended from exact AppImage'
            exact_exe=os.readlink(owner/'exe')
            disk=Path(exact_exe)
            assert disk.name=='diagnostic-hub' and disk.parent.parent==Path('/tmp') and disk.parent.name.startswith('appimage_extracted_')
            assert disk.resolve()==disk and h(owner/'exe')==known
            assert h(disk.parent/'resources/app.asar')==apk
            assert h(disk.parent/'AppRun')==h('/app/AppRun')
            mark('window-verified')
            start=(owner/'stat').read_text().rsplit(') ',1)[1].split()[19]
            lookup={}
            eligible=[]
            count_proc_entries=0
            deadline=time.monotonic()+4
            while time.monotonic()<deadline and not eligible:
                pending={}
                for proc in Path('/proc').iterdir():
                    if not proc.name.isdigit(): continue
                    try:
                        text=(proc/'status').read_text()
                        stats={}
                        for k in ('Name','PPid','Uid','NSpid','NoNewPrivs','Seccomp','Seccomp_filters','CapEff'):
                            hit=re.search(r'^'+k+r':[^\S\n]*([^\n]+)$',text,re.M)
                            if hit:stats[k]=hit[1].strip()
                        pending[proc.name]=(proc,stats)
                    except OSError: continue
                count_proc_entries=max(count_proc_entries,len(pending))
                for pid,(proc,stats) in pending.items():
                    parent=stats.get('PPid')
                    ancestry=[]
                    while parent in pending and parent not in ancestry and len(ancestry)<12:
                        ancestry.append(parent)
                        parent=pending[parent][1].get('PPid')
                    if str(window_pid) not in ancestry:continue
                    try:
                        raw=(proc/'cmdline').read_bytes()
                        role=re.search(rb'(?:^|[\x00 ])--type=(renderer|zygote|gpu-process|utility)(?=$|[\x00 ])',raw)
                        role=role[1].decode('ascii') if role else 'unrecognized'
                        try: exact=os.readlink(proc/'exe')==exact_exe
                        except OSError as exc:exact='unreadable:'+str(exc.errno)
                        flag=bool(re.search(rb'(?:^|[\x00 ])--(?:no-sandbox|disable-setuid-sandbox)(?=$|[=\x00 ])',raw))
                        lookup[pid]={'role':role,'argc':len([x for x in raw.split(b'\0') if x]),'exactExe':exact,'forbiddenFlag':flag,'ancestry':ancestry,**stats}
                        if role=='renderer' and exact is True and not flag and stats.get('NoNewPrivs')=='1' and stats.get('Seccomp')=='2' and re.fullmatch('0+',stats.get('CapEff','')):
                            eligible.append(pid)
                    except OSError as exc:
                        lookup[pid]={'role':'unreadable','errno':exc.errno,'ancestry':ancestry,**stats}
                if not eligible:time.sleep(.15)
            Path('/work/renderer-evidence.json').write_text(json.dumps({'mainPID':app.pid,'procEntries':count_proc_entries,'rows':lookup,'qualified':eligible},indent=2)+'\n')
            assert eligible,'no sandboxed private renderer was observed'
            assert (owner/'stat').read_text().rsplit(') ',1)[1].split()[19]==start
            mark('renderer-verified')
            request_delete(env,windows[0])
            mark('close-requested')
            assert app.wait(timeout=5)==0
            assert not owner.exists() and not windows_for_hub()
            mark('app-exited')
            assert not disk.parent.exists(), 'runtime left extraction behind'
        finally:
            if app.poll() is None:
                app.terminate()
                try:app.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    app.kill();app.wait(timeout=2)
    assert h('/app/diagnostic-hub')==known and h('/app/resources/app.asar')==apk
    assert h(image)==imageHash
    mark('cleanup-verified')
    return {'appImageDigest':imageHash,'extractAndRun':True,'extractionRemoved':True,'private_exact_window_pid':True,'native_renderer_sandbox':True,'normal_close_exit':True,
            'input_hashes_unchanged':True,'version':'0.6.0',
            'installer_executed':False,'releaseAcceptance':False}
