"""Admit only the pinned AppImage bytes as a timing input; does not launch it."""
import argparse, hashlib, json, os, stat, sys
from pathlib import Path
ARCHIVE_SHA = "7229b9e18d6a07f032c84497218533fc43dd5e0e7047ecb1c6d93f08b368d3db"
SOURCE = "d883ccc7af6c95bd2510eda1b1bbe9ab91bee330"
SIZE = 132123128
p=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
p.add_argument("--image",type=Path,required=True)
p.add_argument("--source",required=True)
p.add_argument("--declared-sha256",required=True)
args=p.parse_args()
def require(condition,msg):
    if not condition: raise ValueError(msg)
try:
    require(args.source==SOURCE,"unexpected frozen source")
    require(args.declared_sha256==ARCHIVE_SHA,"known nonmatching AppImage identity")
    with os.fdopen(os.open(args.image,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as f:
        before=os.fstat(f.fileno())
        require(stat.S_ISREG(before.st_mode) and before.st_size==SIZE,"wrong AppImage size or file type")
        h=hashlib.sha256(); total=0
        while total<SIZE:
            block=f.read(min(1024*1024,SIZE-total))
            require(bool(block),"image truncated while measuring")
            h.update(block);total+=len(block)
        after=os.fstat(f.fileno())
        named=args.image.stat(follow_symlinks=False)
        identity=lambda x:(x.st_ino,x.st_dev,x.st_size,x.st_mode,x.st_mtime_ns,x.st_ctime_ns)
        require(identity(before)==identity(after)==identity(named),"image changed while measuring")
        require(h.hexdigest()==ARCHIVE_SHA,"on-disk AppImage digest does not match")
except (OSError,ValueError) as e:
    print(str(e),file=sys.stderr);sys.exit(1)
print(json.dumps({"source":SOURCE,"appImageSHA256":h.hexdigest(),"bytes":SIZE,
                  "admissibleTimingInput":True,"timingExecuted":False,"releaseAcceptance":False}))
