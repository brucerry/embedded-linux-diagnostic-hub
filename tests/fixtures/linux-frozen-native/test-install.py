import errno, hashlib, json, os, pty, re, select, stat, sys, tarfile, tempfile, time
from pathlib import Path
from accept_archive import admit
from normalize import prefix, sealed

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
(envroot/'diagnostic-hub-setup-payload.json').write_bytes(encoded)
dest=home/'installed'
entry=app/'resources/linux-setup-install.sh'
args=[str(entry),'--install-directory',str(dest),'--version','0.6.0','--operation','install','--terminal','--no-menu','--no-launch']
env=dict(PATH='/usr/bin:/bin',HOME=str(home),LANG='C',LC_ALL='C',TERM='dumb',XDG_CONFIG_HOME=str(home/'config'),XDG_DATA_HOME=str(home/'data'),XDG_RUNTIME_DIR=str(home/'runtime'))
pid,fd=pty.fork()
if pid==0: os.execve(entry,args,env)
print('INSTALLER_CHILD_STARTED',flush=True)
output=b''; proof=False; seen_hold=False; end=time.monotonic()+145
while time.monotonic()<end:
    if not select.select([fd],[],[],0.5)[0]:continue
    try:data=os.read(fd,4096)
    except OSError as ex:
        if ex.errno!=errno.EIO:raise
        data=b''
    if not data:
        print('INSTALLER_PTY_EOF',flush=True)
        break
    output+=data
    if len(output)>32768: fail('installer transcript bound')
    if not seen_hold and b'retained unresolved ownership' in output:
        print('INSTALLER_HOLD_AFTER_APPLY_WRITE' if proof else 'INSTALLER_HOLD_BEFORE_APPLY_WRITE',flush=True)
        seen_hold=True
    if not seen_hold and b'Enter/cancel leaves everything unchanged:' in output and not proof:
        canonical=output.replace(b'\r\n',b'\n')
        wants=(b'Diagnostic Hub Linux setup\nOperation: install\n',
               ('Application: '+str(dest)+'\n').encode(),b'Candidate version: 0.6.0\nInstalled version: none\n',
               b'Type "apply menu" or "apply no-menu" to apply this operation; Enter/cancel leaves everything unchanged:')
        if not all(k in canonical for k in wants) or dest.exists():fail('unexpected fresh review')
        print('INSTALLER_REVIEW_VERIFIED',flush=True)
        consent=b'apply no-menu\n'
        if os.write(fd,consent)!=len(consent): fail('installer consent write incomplete')
        proof=True
        print('INSTALLER_APPLY_WRITTEN_TO_PTY',flush=True)
else:
    # Preserve this ephemeral runner's state while its job deadline governs disposal. Never signal the installer or report success.
    print('INSTALLER_TIMEOUT_UNRESOLVED',flush=True)
    while True:time.sleep(60)
os.close(fd); got,rc=os.waitpid(pid,0)
clean_exit=got==pid and os.waitstatus_to_exitcode(rc)==0
print('INSTALLER_CHILD_EXIT_ZERO' if clean_exit else 'INSTALLER_CHILD_EXIT_NONZERO',flush=True)
if not (clean_exit and proof and not seen_hold and dest.is_dir() and not dest.is_symlink()):fail('fresh installation did not complete')
need={r['path']:r for r in descriptor['files']}
names={'.diagnostic-hub-release.json','.diagnostic-hub-installation.json','.diagnostic-hub-ownership.json'}
directory_names={str(Path(n).parent) for n in need}
observed=set()
for f in dest.rglob('*'):
    r=str(f.relative_to(dest)); s=f.lstat()
    if f.is_symlink() or s.st_uid!=uid or s.st_mode&0o7022:fail('installed member ownership refused')
    if stat.S_ISDIR(s.st_mode):
        if r not in directory_names or stat.S_IMODE(s.st_mode)!=0o700:fail('installed directory mismatch')
        continue
    if not stat.S_ISREG(s.st_mode) or s.st_nlink!=1:fail('installed member not an owned file')
    observed.add(r)
    if r in names:continue
    m=need[r]; frow=p['files'][r[4:]]
    with f.open('rb') as inp:
        if s.st_size!=m['bytes'] or stat.S_IMODE(s.st_mode)!=frow['mode'] or hashlib.file_digest(inp,'sha256').hexdigest()!=m['sha256']: fail('installed member mismatch')
if observed!=need.keys()|names:fail('installed member set mismatch')
release=(dest/'.diagnostic-hub-release.json').read_bytes()
rec=json.loads((dest/'.diagnostic-hub-installation.json').read_bytes())
owner=json.loads((dest/'.diagnostic-hub-ownership.json').read_bytes())
if json.loads(release)!=descriptor or rec['manifestSHA256']!=hashlib.sha256(release).hexdigest() or rec['profile']!='dedicated':fail('installed manifest binding')
if owner['root']!=str(dest) or owner['installationId']!=rec['installationId'] or owner['integrations']!=[] or owner['options']!={'startMenu':False,'desktop':False,'launch':False}:fail('installed ownership binding')
print('Verified fresh 0.6.0 installation, 81 file checksums/modes, no menu or launch. Launch and release qualification remain separate.',flush=True)
