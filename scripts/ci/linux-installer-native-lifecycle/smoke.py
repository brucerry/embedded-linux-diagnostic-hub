import errno,hashlib,json,os,pty,re,select,socket,stat,subprocess,time
from pathlib import Path
root=Path('/home/hub-install-ci'); env=os.environ.copy()
def witness(stage):
    assert re.fullmatch(r'[a-z-]{4,40}',stage)
    with (root/'result/stage.txt').open('w') as f:
        f.write(stage+'\n')
        f.flush()
        os.fsync(f.fileno())
def require(condition, assertion):
    if not condition:
        witness('rejected-'+assertion)
        raise AssertionError(assertion)
witness('entered')
envelope=root/'envelope'; target=root/'apps/Diagnostic-Hub'; config=root/'config'; data=root/'data'
exe=envelope/'app/diagnostic-hub'; cjs=envelope/'app/resources/linux-setup-install.cjs'
entry=root/'diagnostic.cjs'; manifest=envelope/'diagnostic-hub-setup-payload.json'
h=lambda p:hashlib.file_digest(p.open('rb'),'sha256').hexdigest() if hasattr(hashlib,'file_digest') else hashlib.sha256(p.read_bytes()).hexdigest()
require(os.getuid()==os.geteuid()==21394 and env['HOME']==str(root), 'identity-home')
require(Path('/proc').stat().st_uid==0, 'procfs-owner')
# Fresh namespaces may expose an empty /proc/net/route, even on a healthy
# kernel. Check the namespace and interface inventory directly instead.
outer_ns=env.get('OUTER_NETNS','')
inner_ns=os.readlink('/proc/self/ns/net')
require(bool(re.fullmatch(r'net:\[[0-9]+\]',outer_ns)) and inner_ns!=outer_ns, 'network-namespace')
require([name for _,name in socket.if_nameindex()]==['lo'], 'network-interfaces')
# Ask the kernel for an external route, without sending any packet. A guest may
# legitimately display loopback routes or blank records without having egress.
for family, address in [('-4','192.0.2.1'),('-6','2001:db8::1')]:
    lookup=subprocess.run(['/usr/sbin/ip',family,'route','get',address],env={'LANG':'C','PATH':'/usr/sbin:/usr/bin'},
                          stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=3)
    blocked=lookup.returncode==2 and not lookup.stdout and b'Network is unreachable' in lookup.stderr
    require(blocked,'network-kernel-route')
require(env.get('EXPECTED_ENTRY')=='f56412d4874ee73bf19898bad8be6fcc05fd5c9887c71524d62469f824002c76', 'entry-env')
require(root.resolve()==root and not (root.stat().st_mode & 0o077), 'private-home-mode')
fs=os.statvfs(root/'apps')
require(fs.f_bavail*fs.f_frsize>=3*1024**3, 'minimum-free-space')
require(h(manifest)=='80e23624ca75016e66681cd470fcd088dcadc2cde027122c5ef1470c7e1cbc8b', 'manifest-digest')
require(h(exe)=='9155dd17c16f0edeaadb74db4fd91e2730511cca83e8b130d59bab57aa4d4e4b', 'binary-digest')
require(h(cjs)==env['EXPECTED_ENTRY'], 'entry-digest')
def state():
    out={}
    for base in (root/'apps',config,data):
        items=[base,*base.rglob('*')]
        for f in items:
            st=f.lstat(); assert stat.S_ISDIR(st.st_mode) or stat.S_ISREG(st.st_mode)
            out[str(f)]=(st.st_ino,st.st_mode,st.st_uid,0 if f.is_dir() else st.st_size,None if f.is_dir() else h(f))
    return out
witness('checking-input-tree')
before=state(); assert not target.exists()
witness('inputs-verified')
sent=False; buf=bytearray(); submitted=time.monotonic(); end=submitted+135; eof=False; status=None; consent_at=None; closed_at=None
pid,master=pty.fork()
if not pid:
    os.execve(str(exe),[str(exe),str(entry),'--install-directory',str(target),'--version','0.6.0','--operation','install','--terminal','--no-menu','--no-launch'],{**env,'ELECTRON_RUN_AS_NODE':'1','LD_LIBRARY_PATH':str(envelope/'app/usr/lib')+(':'+env['LD_LIBRARY_PATH'] if env.get('LD_LIBRARY_PATH') else '')})
os.set_blocking(master,False)
witness('child-submitted')
with (root/'result/transcript').open('xb') as log:
    while time.monotonic()<end and (not eof or status is None):
        if status is None:
            done,code=os.waitpid(pid,os.WNOHANG)
            if done:status=code;closed_at=time.monotonic()
        if eof:
            time.sleep(.05);continue
        if not select.select([master],[],[],.1)[0]:continue
        try: chunk=os.read(master,16384)
        except OSError as err:
            if err.errno!=errno.EIO:raise
            chunk=b''
        if not chunk:
            eof=True;continue
        log.write(chunk); log.flush()
        buf.extend(chunk); assert len(buf) < 65536
        marker=b'Enter/cancel leaves everything unchanged: '
        if not sent and marker in buf:
            assert str(target).encode() in buf and b'0.6.0' in buf
            witness('prompt-seen')
            text=buf.replace(b'\r\n',b'\n')
            prefix=(f'\nDiagnostic Hub Linux setup\nOperation: install\nApplication: {target}\nCandidate version: 0.6.0\nInstalled version: none\nSettings/reports: {config}/DiagnosticHub/profiles/').encode()
            tail=b'\nPrevious payloads are retained. No Finalize or removal is performed.\nType "apply menu" or "apply no-menu" to apply this operation; Enter/cancel leaves everything unchanged: '
            assert text.startswith(prefix) and text.endswith(tail)
            token=text[len(prefix):len(text)-len(tail)]
            assert re.fullmatch(rb'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',token)
            assert not target.exists()
            assert os.write(master,b'apply no-menu\n')==14
            consent_at=time.monotonic()
            witness('consent-sent')
            sent=True
    if b'Linux setup stopped with retained unresolved ownership.' in buf:
        witness('retained-after-consent' if sent else 'retained-before-consent')
        records=[line[13:] for line in buf.splitlines() if line.startswith(b'HUB_RETAINED ')]
        if len(records)==1 and len(records[0])<=220:
            (root/'result/retained.json').write_bytes(records[0]+b'\n')
    elif b'error while loading shared libraries' in buf:
        witness('runtime-loader-failure')
    elif status is not None and os.waitstatus_to_exitcode(status)!=0:
        witness('child-nonzero')
    assert sent and eof and status is not None,'installer completion/EOF/exit not observed'
    os.close(master)
    assert os.waitstatus_to_exitcode(status)==0, status
    assert b'Linux setup operation completed' in buf
    witness('installer-exited')
    assert target.is_dir() and not target.is_symlink()
    assert (config/'sentinel').read_bytes()==b'private profile sentinel\n'
    assert not list(data.rglob('*'))
    assert not Path('/proc',str(pid)).exists()
    assert h(manifest)=='80e23624ca75016e66681cd470fcd088dcadc2cde027122c5ef1470c7e1cbc8b'
release=target/'.diagnostic-hub-release.json'
recordp=target/'.diagnostic-hub-installation.json'
ownerp=target/'.diagnostic-hub-ownership.json'
read=lambda p:json.loads(p.read_text())
raw=read(release); original=read(manifest); rec=read(recordp); owner=read(ownerp)
assert raw==original and raw['version']=='0.6.0' and raw['sourceCommit']=='8078fb5f83b4d87c70e9806b1f90881a5c26da05'
assert rec['manifestSHA256']==h(release) and rec['profile']=='dedicated'
assert owner['installationId']==rec['installationId'] and owner['root']==str(target)
witness('installed-metadata-matched')
assert owner['options']=={'startMenu':False,'desktop':False,'launch':False} and owner['integrations']==[]
wanted={p['path']:p for p in raw['files']}; assert len(wanted)==80
seen=set(); modes={}
for f in target.rglob('*'):
    st=f.lstat()
    assert st.st_uid==21394 and not f.is_symlink()
    if f.is_dir():continue
    rel=f.relative_to(target).as_posix()
    assert f.is_file() and st.st_nlink==1
    if f in (release,recordp,ownerp):assert stat.S_IMODE(st.st_mode)==0o600;continue
    expected=wanted[rel]
    assert expected['kind']=='file' and expected['bytes']==st.st_size and expected['sha256']==h(f)
    seen.add(rel);modes[rel]=stat.S_IMODE(st.st_mode)
assert seen==set(wanted)
witness('installed-files-matched')
assert modes['app/AppRun']&0o100 and modes['app/diagnostic-hub']&0o100
work=target.parent/('.DiagnosticHub-maintenance-'+hashlib.sha256(str(target).encode()).hexdigest()[:20])
j=read(work/'journal.json')
assert j['phase']=='candidate-active' and j['root']==str(target) and j['uid']==21394
assert owner['transactionId']==j['transactionId'] and owner['installationId']==j['installationId']
assert re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',j['transactionId'])
assert not any((work/(z+'-'+j['transactionId'])).exists() for z in ('stage','previous'))
p={'installed':True,'helperExit':0,'instrumentedEntry':True,'explicitNoMenuConsent':True,'appLaunched':False,'childWaitedAndPTYEOF':True,'filesIndependentlyVerified':len(seen),'durablePhase':j['phase'],'metadataMatchesSource':True,'profileSentinelPreserved':True,'noMenuOutput':True,'originalManifestUnchanged':True,'consentSeconds':round(consent_at-submitted,3),'installerExitSeconds':round(closed_at-submitted,3),'releaseAcceptance':False,'transcriptSHA256':hashlib.sha256(buf).hexdigest()}
(root/'result/receipt.json').write_text(json.dumps(p)+'\n')
witness('diagnostic-install-finished')
print(p)
