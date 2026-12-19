import json,os,sys
from pathlib import Path
from proc_memory import identity
from proc_tree import descendants
pid,start=map(int,sys.argv[1:3])
g,t,s=identity(Path('/proc')/str(pid))
if t != start or s == 'Z': raise ValueError('main identity mismatch')
if (Path('/proc')/str(pid)).stat().st_uid != os.getuid(): raise ValueError('test UID mismatch')
rows=descendants(pid,g,start)
if (Path('/proc')/str(pid)).stat().st_uid != os.getuid(): raise ValueError('test UID changed')
if identity(Path('/proc')/str(pid))[:2] != (g,start): raise ValueError('test identity changed')
print(json.dumps({'scope':'app-descendants-only','rows':rows,'pssKiB':sum(x['memoryKiB']['Pss'] for x in rows),'rssKiB':sum(x['memoryKiB']['Rss'] for x in rows)},separators=(',',':')))
