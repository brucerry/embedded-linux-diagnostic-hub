import errno, hashlib, json, os, pty, re, select, stat, sys, tarfile, tempfile, time
from pathlib import Path
from accept_archive import admit
from normalize import prefix, sealed
from receipt import classify, read_witness

def fail(msg):
    raise RuntimeError(msg)

a=Path(sys.argv[1]).resolve(strict=True)
admit(a)
uid=os.getuid()
root_home=Path(os.environ['HOME'])
root_info=root_home.lstat()
proc=Path('/proc').lstat()
if uid==0 or uid!=os.geteuid() or not root_home.is_absolute() or root_home!=root_home.resolve() or root_info.st_uid!=uid or proc.st_uid not in (0,uid) or proc.st_mode&0o7022:
    fail('nonroot private Linux venue or proc owner preflight refused')
p=sealed('installed-projection.json','729937999be7d32fb60f8b30ffdde9e8bc63461101f2ce08d272cacca8c23462')
if p['source']!='84eaa2f27949c3964950bea0f371b512aab75d91':fail('installed projection source mismatch')
home=Path(tempfile.mkdtemp(prefix='hub-frozen-native-ci.',dir=root_home))
need=3*sum(v['bytes'] for v in p['files'].values())+64*1024**2
v=os.statvfs(home)
if v.f_bavail*v.f_frsize < need+512*1024**2: fail('workspace staging capacity refused')
os.umask(0o077)
envroot=home/'envelope'
app=envroot/'app'
app.mkdir(mode=0o700,parents=True)
for name in ('config','data','runtime'):
    (home/name).mkdir(mode=0o700)
e=sealed('expected.json','f148e9a21126e72d31b877571b5b559a84c0e28d91b9d701463fa4099c0d4abb')
members=e['members']; found=set()
with tarfile.open(a,'r:gz') as t:
    for m in t:
        if m.name in found or m.name not in members:fail('duplicate/unexpected archive member')
        found.add(m.name)
        if m.name==prefix and m.isdir(): continue
        if not m.name.startswith(prefix+'/'): fail('archive prefix mismatch')
        r=m.name[len(prefix)+1:]
        if not r or any(x in ('.','..','') for x in r.split('/')): fail('archive path refused')
        f=app/r; expected=members[m.name]
        if m.isdir() and expected['type']=='directory':
            f.mkdir(mode=0o700)
            continue
        if not m.isfile() or expected['type']!='file' or m.size!=expected['bytes'] or m.mode!=expected['mode']:
            fail('archive member layout refused')
        h=hashlib.sha256()
        with t.extractfile(m) as inp, f.open('xb') as out:
            for block in iter(lambda:inp.read(65536),b''):
                h.update(block);out.write(block)
        if h.hexdigest()!=expected['sha256']: fail('archive member digest refused')
        f.chmod(m.mode)
if found!=members.keys(): fail('archive members missing')
new=(app/'resources/linux-installed-AppRun').read_bytes()
if hashlib.sha256(new).hexdigest()!=p['files']['AppRun']['sha256']:fail('installed launcher digest')
with (app/'AppRun').open('r+b') as f:f.seek(0);f.write(new);f.truncate()
descriptor=dict(schemaVersion=1,product='dev.diagnostichub.desktop',layout='linux-folder',platform='linux',arch='x64',version='0.6.0',
 sourceCommit=p['source'],entryPoint='app/diagnostic-hub',files=[dict(kind='file',path='app/'+n,bytes=q['bytes'],sha256=q['sha256']) for n,q in sorted(p['files'].items())])
encoded=(json.dumps(descriptor,indent=2)+'\n').encode()
if hashlib.sha256(encoded).hexdigest()!='989e2cc869865910f5c6a2afa9193cebb5ef6e8c20492b6bf8189bb14d29c54e':fail('sealed source descriptor not reproduced')
# Only an isolated, identified diagnostic envelope changes. Exact archive remains untouched.
observer=Path(sys.argv[2]).resolve(strict=True)
obs_info=observer.lstat()
if not stat.S_ISREG(obs_info.st_mode) or obs_info.st_uid!=uid or obs_info.st_nlink!=1 or not 1<=obs_info.st_size<=1024**2:
    fail('observer identity refused')
obs=observer.read_bytes()
obs_sha=hashlib.sha256(obs).hexdigest()
if obs_sha!='8b98c6db22cd791fbe603053eb0fec89f71cb13eefdef909f4a83ea995f9aac5':fail('observer digest refused')
original=app/'resources/linux-setup-install.cjs'
osize=original.stat().st_size
row=next(r for r in descriptor['files'] if r['path']=='app/resources/linux-setup-install.cjs')
if osize!=row['bytes'] or hashlib.sha256(original.read_bytes()).hexdigest()!=row['sha256'] or obs_sha==row['sha256']:
    fail('diagnostic-only replacement refused')
with original.open('r+b') as fp:
    fp.write(obs); fp.truncate()
row.update(bytes=len(obs),sha256=obs_sha)
if hashlib.sha256(original.read_bytes()).hexdigest()!=obs_sha:fail('overlay recheck')
encoded=(json.dumps(descriptor,indent=2)+'\n').encode()
(envroot/'diagnostic-hub-setup-payload.json').write_bytes(encoded)
print('DIAGNOSTIC_ENVELOPE '+obs_sha,flush=True)
dest=home/'installed'
entry=app/'resources/linux-setup-install.sh'
args=[str(entry),'--install-directory',str(dest),'--version','0.6.0','--operation','install','--terminal','--no-menu','--no-launch']
env=dict(PATH='/usr/bin:/bin',HOME=str(home),LANG='C',LC_ALL='C',TERM='dumb',XDG_CONFIG_HOME=str(home/'config'),XDG_DATA_HOME=str(home/'data'),XDG_RUNTIME_DIR=str(home/'runtime'))
pid,fd=pty.fork()
if pid==0: os.execve(entry,args,env)
print('INSTALLER_CHILD_STARTED',flush=True)
output=b''; cancelled=False; held=False; end=time.monotonic()+145
while time.monotonic()<end:
    if not select.select([fd],[],[],0.5)[0]:continue
    try:data=os.read(fd,4096)
    except OSError as ex:
        if ex.errno!=errno.EIO:raise
        data=b''
    if not data:break
    output+=data
    if len(output)>32768:fail('installer transcript bound')
    if b'Linux setup stopped with retained unresolved ownership.' in output and not held:
        held=True  # From here, neither parsing nor classification can retire custody.
        try:
            witness=read_witness(output,target_absent=not os.path.lexists(dest),no_apply=True)
        except (ValueError, UnicodeError):
            print('DIAGNOSTIC_HOLD_RECEIPT_INVALID',flush=True)
        else:
            call,pending,phase,reason,census=witness  # Strictly allowlisted values only, no transcript.
            print(f'DIAGNOSTIC_HOLD_FACTS {call} {str(pending).lower()} {phase} {reason} {census}',flush=True)
            try:
                kind,phase=classify(witness)
            except ValueError:
                print('DIAGNOSTIC_HOLD_UNCLASSIFIED',flush=True)
            else:
                print(f'DIAGNOSTIC_HOLD {kind} {phase}',flush=True)
    if held:continue
    if b'Enter/cancel leaves everything unchanged:' in output and not cancelled:
        text=output.replace(b'\r\n',b'\n')
        if not all(k in text for k in (
            b'Diagnostic Hub Linux setup\nOperation: install\n',
            ('Application: '+str(dest)+'\n').encode(),
            b'Candidate version: 0.6.0\nInstalled version: none\n',
        )) or os.path.lexists(dest):fail('cancel prompt identity refused')
        if os.write(fd,b'\n')!=1:fail('cancel write incomplete')
        cancelled=True
else:
    print('DIAGNOSTIC_HELD_NO_APPLY' if held else 'DIAGNOSTIC_TIMEOUT_NO_APPLY',flush=True)
    # Retain custody in the isolated disposable runner until its overall deadline.
    while True:time.sleep(60)
os.close(fd); got,rc=os.waitpid(pid,0)
if not (got==pid and os.waitstatus_to_exitcode(rc)==1 and cancelled and not held and
        b'Linux setup cancelled before changes.' in output and not os.path.lexists(dest)):
    fail('review did not cancel cleanly')
print('DIAGNOSTIC_PROMPT_CANCELLED_NO_INSTALL',flush=True)
