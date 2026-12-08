import hashlib,json,os,re,shutil,subprocess,sys
from pathlib import Path
pin_path=Path(__file__).with_name('provenance.json')
def die(msg):
    print('TOOLCHAIN REFUSED:',msg,file=sys.stderr);raise SystemExit(78)
def sha(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
if sha(pin_path)!='795ecea81550a839a8947aaf6ef73f2c2f78f77e2e7c9f932343c82df3a91480': die('provenance bytes do not match')
pins=json.loads(pin_path.read_bytes())
env={'PATH':'/usr/bin:/bin','LANG':'C','LC_ALL':'C'}
def out(*args):
    return subprocess.check_output(args,env=env,text=True,timeout=8).strip()
cc='/usr/bin/cc'
if out(cc,'-dumpmachine')!=pins['machine']:die('compiler machine')
if out(cc,'-dumpfullversion')!=pins['compiler_version']:die('compiler version')
specs=subprocess.check_output([cc,'-dumpspecs'],env=env,timeout=8)
if hashlib.sha256(specs).hexdigest()!='38643a17cda50b1141770f173eb78a0a11738dd574e7ae0bf1d77f62507f1268':die('compiler raw specs')
if hashlib.sha256(specs.rstrip(b'\n')).hexdigest()!=pins['specs_sha256']:die('compiler normalized specs')
def find_prog(p):
    path=Path(p)
    if not path.is_absolute():
        candidate=shutil.which(p,path=env['PATH'])
        if not candidate:die('missing compiler program')
        path=Path(candidate)
    return path.resolve(strict=True)
cc_path=Path(cc).resolve(strict=True)
paths={
  'cc': cc_path,
  'cc1':find_prog(out(cc,'-print-prog-name=cc1')),
  'collect2':find_prog(out(cc,'-print-prog-name=collect2')),
  'assembler':find_prog(out(cc,'-print-prog-name=as')),
  'linker':find_prog(out(cc,'-print-prog-name=ld')),
  'gcc_support':find_prog(out(cc,'-print-libgcc-file-name')),
  'libc_linker_script':find_prog(out(cc,'-print-file-name=libc.so')),
  'startup_begin':find_prog(out(cc,'-print-file-name=crtbeginS.o')),
  'startup_end':find_prog(out(cc,'-print-file-name=crtendS.o')),
}
for name,pin in pins['tools'].items():
    p=paths[name]
    if not p.is_file() or p.stat().st_size!=pin['bytes'] or sha(p)!=pin['sha256']:die(name)
if out(str(paths['linker']),'--version').splitlines()[0]!=pins['linker_version']:die('linker version')
node=Path(sys.argv[1]).resolve(strict=True)
if out(str(node),'-v')!='v24.22.3':die('node version')
for n,expected in pins['headers'].items():
    if not re.fullmatch(r'[a-z_]+\.h',n):die('invalid header')
    if sha(node.parent.parent/'include/node'/n)!=expected:die(n)
print(json.dumps(dict(toolchain='pinned',tools=len(paths),headers=len(pins['headers']),install_verified=False),sort_keys=True))
