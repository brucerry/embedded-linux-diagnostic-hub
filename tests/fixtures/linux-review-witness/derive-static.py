import hashlib,importlib.util,json,os,re,stat,subprocess,sys
from pathlib import Path
d,envelope,parser=map(Path,sys.argv[1:])
root=envelope/"app"
baseline=envelope/"diagnostic-hub-setup-payload.json"
assert envelope.is_absolute() and envelope.resolve(strict=True)==envelope
assert parser.is_absolute() and parser.resolve(strict=True)==parser
spec=importlib.util.spec_from_file_location('elf',parser)
t=importlib.util.module_from_spec(spec); spec.loader.exec_module(t)
def run(*args):
    s=subprocess.check_output(args,timeout=6,text=True,env={**os.environ,'LC_ALL':'C'})
    assert len(s)<4*2**20
    return s
def digest(p):
    st=p.lstat()
    assert stat.S_ISREG(st.st_mode) and 0<st.st_size<=256*2**20
    with p.open('rb') as f: h=hashlib.file_digest(f,'sha256').hexdigest()
    end=p.lstat()
    assert (st.st_dev,st.st_ino,st.st_size,st.st_ctime_ns)==(end.st_dev,end.st_ino,end.st_size,end.st_ctime_ns)
    return h
assert digest(baseline)=='989e2cc869865910f5c6a2afa9193cebb5ef6e8c20492b6bf8189bb14d29c54e'
desc=json.loads(baseline.read_bytes())
assert len(desc["files"])==81 and desc["entryPoint"]=="app/diagnostic-hub"
expected={row["path"]:row for row in desc["files"]}
cache=t.cache_entries(run('/usr/sbin/ldconfig','-p'))
seen={};providers={};edges=[];missing=[]
def closure(p):
    if p in seen: return seen[p]
    assert len(seen)<200
    with p.open('rb') as f: header=f.read(20)
    assert header[:6]==b'\x7fELF\x02\x01' and header[18:20]==b'\x3e\x00'
    if p.is_relative_to(root):
        expected_row=expected['app/'+p.relative_to(root).as_posix()]
        assert p.stat().st_size==expected_row['bytes'] and digest(p)==expected_row['sha256']
    else:
        assert p.is_relative_to('/usr/lib') or p.is_relative_to('/lib')
    deps,paths=t.dynamic(run('/usr/bin/readelf','--wide','--dynamic',str(p)))
    requires,provides=t.versions(run('/usr/bin/readelf','--wide','--version-info',str(p)))
    seen[p]=provides
    assert set(requires)<=set(deps)
    for q in deps:
        source=None
        for pref in paths:
            if p.is_relative_to(root):
                assert pref=='$ORIGIN' or pref.startswith('$ORIGIN/')
                target=(p.parent/pref.removeprefix('$ORIGIN').lstrip('/')/q)
                assert target.resolve().is_relative_to(root)
                if target.is_file(): source=target; break
        if not source and p.is_relative_to(root) and (root/q).is_file(): source=root/q
        if not source: source=cache.get(q)
        if not source: missing.append((p.name,q,'not found'));continue
        resolved=source.resolve(strict=True)
        got=closure(resolved)
        if not requires.get(q,set())<=got: missing.append((p.name,q,'version missing'))
        edges.append((p.name,q))
        if not resolved.is_relative_to(root):
            row={'guest':'lib/x86_64-linux-gnu/'+q,'provider':str(resolved),'sha256':digest(resolved)}
            assert q not in providers or providers[q]==row
            providers[q]=row
    return provides
inputs=[]
for q in sorted(root.rglob('*')):
    if q.is_file() and not q.is_symlink():
        with q.open('rb') as f:
            if f.read(4)==b'\x7fELF': inputs.append(q)
assert len(inputs)<=15 and any(q.name=='diagnostic-hub' for q in inputs)
for q in inputs:closure(q)
print('packaged_elf',len(inputs),'provider_names',len(providers),'edges',len(edges),'missing',missing)
assert not missing
assert 'ld-linux-x86-64.so.2' in providers
with d.open('x',encoding='ascii') as f: f.write(json.dumps({'archiveSHA256':'cc77f61dccf5c035d48d8e22ea2a07dfede8a02943db480ba5bc5019897517dd','providers':providers,'packagedElfCount':len(inputs),'edges':len(edges),'scope':'static DT_NEEDED and versions; not dlopen, execution or qualification'},indent=2,sort_keys=True)+'\n')
