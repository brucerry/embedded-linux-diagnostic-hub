"""Private runner build. No install, app execution, artifact upload, or release."""
import argparse
import base64
import concurrent.futures
import hashlib
import importlib.util
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import subprocess
import tarfile
import urllib.parse
import zipfile

p=argparse.ArgumentParser()
p.add_argument('--plan',action='store_true')
p.add_argument('--root',type=Path)
a=p.parse_args()
here=Path(__file__).resolve().parent
project=here.parents[2]
pins=json.loads((here/'pins.json').read_bytes())
archive=json.loads((here/'appdir-pins.json').read_bytes())['files']
source=pins['source']
assert source=='8078fb5f83b4d87c70e9806b1f90881a5c26da05'
assert pins['tree']=='e2b3d22a30a5a20be0c299a337dcf2144c13603d'
assert len(archive)==80
def digest(p):
    with p.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest() if hasattr(hashlib,'file_digest') else hashlib.sha256(f.read()).hexdigest()
for k,h in pins['sourceProjections'].items():
    assert digest(here/'projection'/k)==h
assert len(pins['dependencies'])==59 and len(pins['entryOutputs'])==5
if a.plan:
    print('Source projections and expected output inventory verified; nothing compiled.')
    raise SystemExit(0)
assert os.environ.get('RUNNER_ENVIRONMENT')=='github-hosted'
root=a.root.resolve()
assert root.parent==Path.home().resolve() and root.name.startswith('.hub-rebuild.')
assert root.is_dir() and not list(root.iterdir())
def run(*args,cwd=project,env=None,timeout=240):
    subprocess.run([str(arg) for arg in args],cwd=cwd,env=env,check=True,timeout=timeout)
def member(name):
    n=PurePosixPath(name)
    assert n.parts and not n.is_absolute() and '..' not in n.parts and '\\' not in name
    return n
def fetch(v,path,hosts):
    url=v.get('officialURL',v.get('officialRegistryURL'))
    assert urllib.parse.urlsplit(url).hostname in hosts
    cap=v.get('bytes',80*1024**2)
    cmd=['curl','--disable','--proto','=https','--proto-redir','=https','--fail','--silent','--show-error','--location','--max-redirs','3','--connect-timeout','12','--max-time','130','--max-filesize',str(cap),'--output',str(path),'--write-out','%{url_effective}',url]
    r=subprocess.check_output(cmd,text=True,timeout=135)
    assert urllib.parse.urlsplit(r).hostname in hosts
    assert path.stat().st_size<=cap and digest(path)==v['sha256'],url
    if 'bytes' in v: assert path.stat().st_size==v['bytes']
    if 'sri' in v: assert 'sha512-'+base64.b64encode(hashlib.sha512(path.read_bytes()).digest()).decode()==v['sri']
def put(file,data,mode=0o600):
    file.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    with file.open('xb') as f:f.write(data)
    file.chmod(mode)
def git(*args):
    return subprocess.check_output(['git','-C',str(project),*args],timeout=35)
assert git('rev-parse',source+'^{tree}').decode().strip()==pins['tree']
assert all(row.split()[0] in (b'100644',b'100755') for row in git('ls-tree','-r',source).splitlines())
src=root/'src';src.mkdir(mode=0o700)
snapshot=root/'source.tar'
with snapshot.open('xb') as dest:
    subprocess.run(['git','-C',str(project),'archive','--format=tar',source],stdout=dest,check=True,timeout=40)
with tarfile.open(snapshot,'r:') as t:
    for m in t:
        n=member(m.name)
        assert m.isfile() or m.isdir()
        if m.isfile() and n.as_posix() not in pins['sourceProjections']:put(src/n,t.extractfile(m).read())
for k in pins['sourceProjections']:put(src/k,(here/'projection'/k).read_bytes())
put(src/'tsconfig.app-only.preview.json',(here/'tsconfig.app-only.json').read_bytes())
data=root/'inputs';data.mkdir(mode=0o700)

def npm(pair):
    i,(key,v)=pair
    name=member(key)
    assert str(name).startswith('node_modules/') and v['name'] not in {'ssh2','esbuild','electron-builder','app-builder-lib','cpu-features'} and not v['name'].startswith('@esbuild/')
    clean=v['name'];assert v['officialRegistryURL']==f"https://registry.npmjs.org/{clean}/-/{clean.rsplit('/',1)[-1]}-{v['version']}.tgz"
    file=data/f'{i}.tgz';fetch(v,file,{'registry.npmjs.org'})
    return key,v,file
with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
    for key,v,file in pool.map(npm,enumerate(sorted(pins['dependencies'].items()))):
        with tarfile.open(file,'r:gz') as t:
            seen=set();roots=set()
            for m in t:
                n=member(m.name);roots.add(n.parts[0])
                assert n not in seen and len(seen)<12000 and (m.isfile() or m.isdir()) and not m.mode&0o7000
                seen.add(n)
                if m.isfile():put(src/key/Path(*n.parts[1:]),t.extractfile(m).read())
            assert len(roots)==1
        d=json.loads((src/key/'package.json').read_bytes())
        assert d['name']==v['name'] and d['version']==v['version']
declaration=data/'electron-types.tgz'
fetch({
  'officialURL':'https://registry.npmjs.org/electron/-/electron-44.5.1.tgz',
  'bytes':199909,'sha256':'b71522155a4fb1209cd6eddaa4fccea1ff1f2187723efbb5a249c2440a7e14d9'
},declaration,{'registry.npmjs.org'})
with tarfile.open(declaration,'r:gz') as t:
    m=t.getmember('package/electron.d.ts');assert m.isfile() and m.size==1146298
    b=t.extractfile(m).read()
assert hashlib.sha256(b).hexdigest()=='6bfa87243d506741fdf4195f87538306c45496c6af07fa4552e8e8ffff54c820'
put(src/'.linux-package-inputs/electron.d.ts',b)
nodeArchive=data/'node.tgz'
fetch(pins['node'],nodeArchive,{'nodejs.org'})
helper=src/'scripts/ci/linux-native-inputs.py'
spec=importlib.util.spec_from_file_location('verified_native_input',helper)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
sdk=root/'sdk';m.materialize_node(sdk,m.inspect_node(nodeArchive.read_bytes(),json.loads(helper.with_suffix('.json').read_bytes())))
node=sdk/'bin/node'
assert digest(node)=='904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52'
electronzip=data/'electron.zip';fetch(pins['electron'],electronzip,{'github.com','release-assets.githubusercontent.com'})

stage=src/'dist-linux-native'
base=root/'Diagnostic-Hub-linux-x64'
base.mkdir(mode=0o700)
with zipfile.ZipFile(electronzip) as z:
    seen=set()
    for f in z.infolist():
        n=member(f.filename);assert n not in seen and not stat.S_ISLNK(f.external_attr>>16)
        seen.add(n)
        if f.is_dir() or str(n)=='resources/default_app.asar':continue
        put(base/('diagnostic-hub' if str(n)=='electron' else str(n)),z.read(f))
# No downloads can happen below. Only the compiler binary runs; no app or add-on is loaded.
env={'HOME':str(root),'PATH':str(sdk/'bin')+':/usr/bin:/bin','LANG':'C.UTF-8','TZ':'UTC',
     'CI':'true','NODE_DISABLE_COMPILE_CACHE':'1','NPM_CONFIG_IGNORE_SCRIPTS':'true',
     'NPM_CONFIG_OFFLINE':'true','PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD':'1'}
def offline(*args,cwd=src,timeout=200):
    run('sudo','-n','unshare','--net','--','/usr/bin/setpriv','--reuid='+str(os.getuid()),
        '--regid='+str(os.getgid()),'--clear-groups','--no-new-privs','--','/usr/bin/env','-i',
        *[f'{k}={v}' for k,v in env.items()],*args,cwd=cwd,timeout=timeout)
offline(node,src/'node_modules/typescript/bin/tsc','--noEmit','--project','tsconfig.app-only.preview.json')
offline(node,src/'node_modules/vite/bin/vite.js','build')
offline(node,src/'scripts/build-desktop-rolldown.mjs')
for k,h in pins['entryOutputs'].items():assert digest(src/'dist-electron'/k)==h,('desktop bundle',k)
print('Five compiler entries match exact local bytes.',flush=True)
offline(node,src/'scripts/build-linux-native.mjs','--output-dir',stage)
assert digest(stage/'diagnostic_hub_rename_noreplace.node')==pins['outputs']['nativeHelper']
payload=root/'payload';payload.mkdir(mode=0o700)
put(payload/'package.json',(here/'payload-package.json').read_bytes())
for name in ('dist','dist-electron'):
    shutil.copytree(src/name,payload/name)
for name in ['@automattic/ssh2','@xterm/addon-fit','@xterm/xterm','asn1','bcrypt-pbkdf','lucide-react','react','react-dom','safer-buffer','scheduler','semver','tweetnacl']:
    shutil.copytree(src/'node_modules'/name,payload/'node_modules'/name)
for f in payload.rglob('*'):
    assert not f.is_symlink()
    if f.is_file(): f.chmod(0o600)
assert len([f for f in payload.rglob('*') if f.is_file()])==4459
offline(node,here/'finish.cjs',src,payload,base)
assert digest(base/'resources/app.asar')==pins['outputs']['appASAR']
actual={f.relative_to(base).as_posix():f for f in base.rglob('*') if f.is_file()}
assert set(actual)==set(archive)
for k,f in actual.items():
    expected=archive[k]
    assert f.stat().st_size==expected['bytes'] and digest(f)==expected['sha256'],k
    f.chmod(int(expected['mode'],8))
for f in [base,*base.rglob('*')]:
    if f.is_dir():f.chmod(0o700)
offline(node,here/'tar.cjs',root)
assert digest(root/'Diagnostic-Hub-linux-x64.tar.gz')==pins['outputs']['portableArchive']
print(json.dumps({'exactAppDirFiles':80,'exactPortableArchiveSHA256':pins['outputs']['portableArchive'],
    'installed':False,'artifactUploaded':False,'releaseAcceptance':False}),flush=True)
