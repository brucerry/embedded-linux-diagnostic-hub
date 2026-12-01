"""Read one bounded retained record; only fixed enums are allowed in Actions metadata."""
import json
import os
import stat
import sys
from pathlib import Path

allowed={
 'code':{'NATIVE_DEADLINE','NATIVE_IO_UNKNOWN','NATIVE_REFUSAL','NATIVE_REVIEW_CHANGED','NATIVE_DIRECTORY_IDENTITY','NATIVE_PAYLOAD_CHECKSUM','NATIVE_PARENT_CHANGED','NATIVE_SPACE'},
 'operation':{'hash-read','copy-read','copy-write','canonical-fd','file-sync','parent-sync','lstat','fstat','open','write'},
 'effect':{'journal','stage','move','release','observe','reserve'},
 'phase':{'copying','prepared','old-retained','candidate-active'},
}
values=[]
try:
    with os.fdopen(os.open(Path(sys.argv[1]),os.O_RDONLY|os.O_NONBLOCK|os.O_NOFOLLOW),'rb') as f:
        info=os.fstat(f.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid!=os.geteuid() or info.st_nlink!=1 or not 0<info.st_size<=221:
            raise ValueError()
        raw=f.read(222)
    j=json.loads(raw)
    if set(j)!=set(allowed):
        raise ValueError()
    values=[j[k] if j[k] in v else 'unobserved' for k,v in allowed.items()]
except (OSError,ValueError,TypeError,KeyError):
    values=['unobserved']*4
print('/'.join(values))
