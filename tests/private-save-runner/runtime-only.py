from pathlib import Path
import importlib.util, json, sys
script=Path(__file__).with_name('runner-preflight.py')
s=importlib.util.spec_from_file_location('preflight',script)
m=importlib.util.module_from_spec(s)
s.loader.exec_module(m)
src,archive=map(Path,sys.argv[1:])
m.checked(src/'package-lock.json',m.LOCK,2*1024*1024)
pkg=json.loads((src/'package-lock.json').read_bytes())
assert pkg['packages']['node_modules/electron']['version']==m.VERSION
checksums=json.loads((src/'node_modules/electron/checksums.json').read_bytes())
assert checksums['electron-v'+m.VERSION+'-linux-x64.zip']==m.ZIP
m.checked(archive,m.ZIP,300*1024*1024)
print(json.dumps({'identity':m.ZIP,'members':m.safe_zip_inventory(archive),'runtimeStarted':False,'packageAttached':False,'caseQualified':False}))
