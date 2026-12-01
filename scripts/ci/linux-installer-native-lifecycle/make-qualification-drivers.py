"""Use the existing verified install/firstboot witnesses with explicit predecessor pins."""
import ast,json,re,sys
from pathlib import Path
local=Path(__file__).resolve().parent
out=Path(sys.argv[1])
assert out.is_dir() and not list(out.iterdir())
a=json.loads((local/'qualification-a-pins.json').read_bytes())
b=json.loads((local.parent/'linux-installer-rebuild/pins.json').read_bytes())
assert a['version']=='0.6.0-qualification.0' and re.fullmatch('[a-f0-9]{40}',a['source'])
for name in ('smoke.py','firstboot.py'):
 text=(local/name).read_text()
 assert '0.6.0' in text
 text=text.replace("'envelope'","'envelope-a'").replace("'envelope/app/","'envelope-a/app/").replace('0.6.0',a['version'])
 if name=='smoke.py':
  for prev,new in [(b['source'],a['source']),(b['outputs']['preparedDescriptor'],a['descriptor']),
                   (b['entryOutputs']['linux-setup-install.cjs'],a['entries']['linux-setup-install.cjs'])]:
   assert prev in text
   text=text.replace(prev,new)
 assert 'envelope-a' in text
 ast.parse(text)
 (out/name).write_text(text)
