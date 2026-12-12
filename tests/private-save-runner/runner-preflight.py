import hashlib, json, os, pathlib, re, stat, sys, zipfile
from pathlib import Path
LOCK='8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d'
ASAR='963972aa12f48990fbea9492c71f6c1033d9d6e4b955553b555330f83aad0e22'
RECEIPT='e9920a26c16f51f79a4bcf6e39d1ddab6a76d10116720c148211b0f9848a483c'
VERSION='44.5.1'
ZIP='5bcd217611d6843ececd6c9e9c1fcd1da3ab066c43d8b1a9e4b44689a1fba6f5'
def checked(file,digest,maxbytes):
 p=Path(file)
 if not p.is_absolute() or p.resolve(strict=True)!=p: raise ValueError('exact file path required')
 with os.fdopen(os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
  a=os.fstat(f.fileno())
  if not stat.S_ISREG(a.st_mode) or a.st_nlink!=1 or not 0<a.st_size<=maxbytes:
   raise ValueError('not a bounded regular input')
  digest_state=hashlib.sha256()
  for chunk in iter(lambda: f.read(1024*1024), b''):
   digest_state.update(chunk)
  h=digest_state.hexdigest()
  b=os.fstat(f.fileno()); c=p.lstat()
  if any(getattr(a,k)!=getattr(x,k) for x in (b,c) for k in ('st_dev','st_ino','st_size','st_mtime_ns','st_ctime_ns','st_nlink')):
   raise ValueError('input changed during verification')
  if h!=digest: raise ValueError('wrong pinned digest')
 return h
def safe_zip_inventory(path):
 seen=set()
 with zipfile.ZipFile(path) as z:
  for entry in z.infolist():
   raw=entry.filename; key=raw.rstrip('/')
   if not key or '\\' in raw or '\x00' in raw or raw.startswith('/') or ':' in raw or any(p in ('','.','..') for p in key.split('/')) or key in seen:
    raise ValueError('invalid or duplicate runtime archive member')
   mode=stat.S_IFMT(entry.external_attr>>16)
   if mode not in (0,stat.S_IFREG,stat.S_IFDIR) or entry.flag_bits&1:
    raise ValueError('unsupported runtime archive entry')
   seen.add(key)
   if len(seen)>512: raise ValueError('runtime archive inventory exceeds cap')
  if sum(x.file_size for x in z.infolist())>1073741824 or not {'electron','resources/default_app.asar'}.issubset(seen):
   raise ValueError('missing or oversized runtime payload')
 return len(seen)
def run(source,root,candidate=None):
 checked(source/'package-lock.json',LOCK,2*1024*1024)
 lock=json.loads((source/'package-lock.json').read_bytes())
 if lock['packages']['node_modules/electron']['version']!=VERSION: raise ValueError('unexpected Electron version')
 checksum=json.loads((source/'node_modules/electron/checksums.json').read_bytes())
 if checksum.get('electron-v'+VERSION+'-linux-x64.zip')!=ZIP: raise ValueError('unexpected Electron distribution checksum')
 checked(root/'build-receipt.json',RECEIPT,65536)
 checked(root/'app.asar',ASAR,16*1024*1024)
 receipt={'applicationArchiveVerified':True,'electronVersion':VERSION,'electronZipVerified':False,'runtimeStarted':False,'faultVolumeProbed':False}
 if candidate:
  checked(candidate,ZIP,300*1024*1024)
  receipt.update(electronZipVerified=True,electronMembers=safe_zip_inventory(candidate))
 return receipt
if __name__=='__main__':
 print(json.dumps(run(*map(Path,sys.argv[1:])),sort_keys=True))
