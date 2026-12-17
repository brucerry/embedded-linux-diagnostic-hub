"""One bounded stage receipt, from the owned temporary output directory."""
import json,os,select,sys
from pathlib import Path
from stage import Watch
output=Path(sys.argv[1])
private=Path(os.environ['HUB_ROUNDTRIP_ROOT'])
assert output.parent==private and output.name=='exports'
with Watch(output) as watch:
    print('ready',flush=True)
    ready,_,_=select.select([sys.stdin],[],[],25)
    assert ready and sys.stdin.readline(32)=='verify\n'
    print(json.dumps(watch.receipt(),separators=(',',':')),flush=True)
