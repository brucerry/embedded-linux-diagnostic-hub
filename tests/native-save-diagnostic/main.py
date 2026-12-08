import hashlib,json,pathlib,re,sys,subprocess

source=pathlib.Path(sys.argv[1]); root=pathlib.Path(sys.argv[2])
head="84eaa2f27949c3964950bea0f371b512aab75d91"; tree="e7fc38f30ae099fb966899d8881c383d4e77393b"
spec="frozen-save-84eaa2f"
def git(*a): return subprocess.check_output(['git','-C',source,*a])
assert git('rev-parse',head+'^{tree}').decode().strip()==tree
p=root/'tests/fixtures'
def replace1(s,a,b):
 assert s.count(a)==1,a
 return s.replace(a,b,1)
def edit(name,fn):
 f=p/name; original=git('show',head+':tests/fixtures/'+name).decode()
 assert f.read_text()==original,name
 f.write_text(fn(original))
paths=sorted(re.findall(r"'([^']+\.ts)'\s*:",(p/'memory-product-native-main-transform.ts').read_text().split('const currentNativeMainSourcePins')[0]))
assert len(set(paths))==14
pins={}
for path in paths+['electron/linux-setup-readback-native.ts','electron/linux-setup-readback.ts']:
 data=git('show',head+':'+path); assert (root/path).read_bytes()==data
 pins[path]=hashlib.sha256(data).hexdigest()
manifest=json.dumps({'scope':'native-save-source-only','commit':head,'tree':tree,'files':pins},indent=2,sort_keys=True)+'\n'
assert hashlib.sha256(manifest.encode()).hexdigest()=='fadc77b205667d61fe5f4ec372a52c2c078142a72b86a4fdc3f75fc39441f6d1'
(root/'identity.json').write_text(manifest)
pins={x:pins[x] for x in paths}
def extend_identity(s):
 s=replace1(s," | 'current-e9bb9bc';"," | 'current-e9bb9bc' | '"+spec+"';")
 s=replace1(s,'export function observerSourceIdentity','export const frozenSavePins = Object.freeze('+json.dumps(pins,indent=4)+');\nexport function observerSourceIdentity')
 s=replace1(s,"    if (profile !== 'current-e9bb9bc')",f"    if (profile === '{spec}') return {{protocol: 3, production: '{head}', sourceTree: '{tree}'}};\n    if (profile !== 'current-e9bb9bc')")
 return replace1(s,'    observerSourceIdentity(profile);\n    return profile',f"    observerSourceIdentity(profile);\n    if (profile === '{spec}') return frozenSavePins['electron/main.ts'];\n    return profile")
edit('memory-product-source-profile.ts',extend_identity)
def extend_host(s):
 s=replace1(s,'    currentNativePinChanges,','    currentNativePinChanges,\n    frozenSavePins,')
 return replace1(s,"    if (realm !== 'gateway'",f"    if (profile === '{spec}') {{\n        if (realm !== 'native') throw Error('Frozen Save profile is native-only.');\n        return {{'backend/ssh/stream-host.ts': frozenSavePins['backend/ssh/stream-host.ts'], 'backend/ssh/session.ts': frozenSavePins['backend/ssh/session.ts']}};\n    }}\n    if (realm !== 'gateway'")
edit('memory-product-host-ownership.ts',extend_host)
def extend_main(s):
 s=replace1(s,'    currentNativePinChanges,','    currentNativePinChanges,\n    frozenSavePins,')
 s=replace1(s,'    return profile ===',f"    if (profile === '{spec}') return frozenSavePins;\n    return profile ===")
 needle="            profile === 'current-e9bb9bc'"
 assert s.count(needle)==3
 return s.replace(needle,"            profile === '"+spec+"' ? 'memory-product-frozen-save-observer' : profile === 'current-e9bb9bc'")
edit('memory-product-native-main-transform.ts',extend_main)
w=replace1((p/'memory-product-current-observer.ts').read_text(),"const profile = 'current-e9bb9bc'","const profile = '"+spec+"'")
(p/'memory-product-frozen-save-observer.ts').write_text(w)
