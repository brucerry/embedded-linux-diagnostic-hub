import errno, hashlib, json, os, pty, re, select, stat, sys, tarfile, tempfile, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from accept_archive import admit
from normalize import prefix, sealed

def fail(msg):
    raise RuntimeError(msg)

a=Path(sys.argv[1])
if not a.is_absolute() or a!=a.resolve(strict=True):fail('absolute non-aliased archive required')
admit(a)
uid=os.getuid()
home=Path(sys.argv[2])
if uid==0 or uid!=os.geteuid() or not home.is_absolute() or home!=home.resolve() or home.lstat().st_uid!=uid or stat.S_IMODE(home.lstat().st_mode)!=0o700 or any(home.iterdir()):
    fail('empty, private, owner-created output required')
p=sealed('installed-projection.json','729937999be7d32fb60f8b30ffdde9e8bc63461101f2ce08d272cacca8c23462')
if p['source']!='84eaa2f27949c3964950bea0f371b512aab75d91':fail('installed projection source mismatch')
need=3*sum(v['bytes'] for v in p['files'].values())+64*1024**2
v=os.statvfs(home)
if v.f_bavail*v.f_frsize < need+512*1024**2: fail('workspace staging capacity refused')
os.umask(0o077)
envroot=home/'envelope'
app=envroot/'app'
app.mkdir(mode=0o700,parents=True)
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
if len(descriptor['files'])!=81:fail('unexpected file count')
for row in descriptor['files']:
    fp=envroot/row['path']
    st=fp.lstat()
    if not stat.S_ISREG(st.st_mode) or st.st_nlink!=1 or st.st_uid!=uid or st.st_size!=row['bytes']:
        fail('installed layout identity differs')
    with fp.open('rb') as stream:
        if hashlib.file_digest(stream,'sha256').hexdigest()!=row['sha256']:fail('installed layout digest differs')
print('FROZEN_INSTALL_ENVELOPE_VERIFIED 81 989e2cc869865910f5c6a2afa9193cebb5ef6e8c20492b6bf8189bb14d29c54e NO_INSTALLER')
