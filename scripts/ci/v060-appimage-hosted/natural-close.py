import hashlib,json,os,re,subprocess,sys,time
from pathlib import Path
from x11_delete import select,request_delete
pid=int(sys.argv[1]); temporary,downloaded,evidence=map(Path,sys.argv[2:])
tmp=temporary.parent
proc=Path('/proc')/str(pid)
assert proc.stat().st_uid==os.getuid()
app=Path(os.readlink(proc/'exe'))
assert app.name=='diagnostic-hub' and app.parent.parent==tmp and re.fullmatch(r'appimage_extracted_[0-9a-f]+',app.parent.name)
assert (app.parent/'resources/app.asar').is_file()
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
assert sha(app.parent/'resources/app.asar')=='b168e09a808436097ab8738579621763f5e0b929addf07d7a60a6e6540fe9ade'
def fields(p): return (p/'stat').read_text().split(') ',1)[1].split()
identity=fields(proc)[19]
parent=Path('/proc')/fields(proc)[1]
assert parent.stat().st_uid==os.getuid() and Path(os.readlink(parent/'exe'))==downloaded
parent_identity=fields(parent)[19]
windows=select(os.environ,'Diagnostic Hub · Embedded Linux')
assert len(windows)==1
actual=subprocess.run(['/usr/bin/xprop','-id',windows[0],'_NET_WM_PID'],env=os.environ,text=True,capture_output=True,timeout=3,check=True)
assert re.fullmatch(r'_NET_WM_PID\(CARDINAL\) = '+str(pid)+r'\n',actual.stdout),actual.stdout
request_delete(os.environ,windows[0])
def gone(p,start):
    try:
        f=fields(p)
        return f[19]!=start or f[0]=='Z'
    except FileNotFoundError:return True
end=time.monotonic()+12
while time.monotonic()<end:
    if gone(proc,identity) and gone(parent,parent_identity) and not app.parent.exists():break
    time.sleep(.1)
else:raise RuntimeError('own app/runtime did not retire or candidate extraction persisted')
left=sorted(tmp.glob('appimage_extracted_*'))
assert len(left)==1 and left[0].is_dir() and not left[0].is_symlink()
remaining=sha(left[0]/'resources/app.asar')
assert remaining=='64849e14dd4156e561c4f20335e9d0ca82e26177446ce5bce973b2afed7bbf7f'
r={'kind':'public-upgrade-normal-close','appRetired':True,'runtimeRetired':True,
   'candidateExtractionRemoved':True,'remainingExtractionCount':1,'remainingVersion':'0.5.2',
   'remainingAsarSHA256':remaining,'normalWindowClose':True,'releaseAcceptance':False}
(evidence/'normal-close.json').write_text(json.dumps(r)+'\n')
print(json.dumps(r))
