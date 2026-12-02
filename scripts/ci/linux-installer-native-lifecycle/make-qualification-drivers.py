"""Use the existing verified install/firstboot witnesses with explicit predecessor pins."""
import ast,json,re,runpy,sys
from pathlib import Path
local=Path(__file__).resolve().parent
out=Path(sys.argv[1])
assert out.is_dir() and not list(out.iterdir())
a=json.loads((local/'qualification-a-pins.json').read_bytes())
b=runpy.run_path(str(local/'bind-folder-install.py'))
inventory=json.loads((local/'integrated/appdir-readback.json').read_bytes())['files']
entry=inventory['resources/linux-setup-install.cjs']['sha256']
assert a['version']=='0.6.0-qualification.0' and re.fullmatch('[a-f0-9]{40}',a['source'])
for name in ('smoke.py','firstboot.py'):
 text=(local/name).read_text()
 assert '0.6.0' in text
 text=text.replace("'envelope'","'envelope-a'").replace("'envelope/app/","'envelope-a/app/").replace('0.6.0',a['version'])
 if name=='smoke.py':
  for prev,new,count in [(b['BUILD_SOURCE'],a['source'],1),(b['DESCRIPTOR'],a['descriptor'],2),
                          (entry,a['entries']['linux-setup-install.cjs'],1)]:
   assert text.count(prev)==count,(name,count)
   text=text.replace(prev,new)
 assert 'envelope-a' in text and "root/'envelope'" not in text
 ast.parse(text)
 (out/name).write_text(text)
