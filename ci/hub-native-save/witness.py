import base64,hashlib,json,os,re,stat,sys
from pathlib import Path
RAW_SHA='8ad89f6473d73183263f6bc01229412f05440018bbf9d9929ee917a86300681b'
UUID=r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
def need(ok,error):
    if not ok: raise ValueError(error)
def read(path,size):
    for p in [path.parent]:
        need(p.resolve(strict=True)==p,'linked folder')
    fd=os.open(path,os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_nlink==1 and 0<a.st_size<=size,'invalid owned file')
        with os.fdopen(fd,'rb',closefd=False) as f: b=f.read(size+1)
        z=os.fstat(fd); need(len(b)==a.st_size and (a.st_dev,a.st_ino,a.st_mtime_ns,a.st_ctime_ns)==(z.st_dev,z.st_ino,z.st_mtime_ns,z.st_ctime_ns),'evidence changed while reading')
        return b
    finally: os.close(fd)
def sha(data):return hashlib.sha256(data).hexdigest()
def start_ticks(pid):
    return Path(f'/proc/{pid}/stat').read_text().rsplit(') ',1)[1].split()[19]
def verify(root,pid,ticks,challenge,*,live=True,rounds=()):
    need(root==root.resolve(strict=True) and root.stat().st_uid==os.getuid() and stat.S_IMODE(root.stat().st_mode)==0o700 and os.getuid()>0,'invalid owner root')
    need(type(pid) is int and pid>=2 and re.fullmatch(r'[1-9][0-9]{0,19}',ticks) and re.fullmatch(r'[0-9a-f]{64}',challenge),'host binding incomplete')
    archive=root/'runtime/resources/app.asar'
    if live:
        need(start_ticks(pid)==ticks and Path(f'/proc/{pid}/exe').resolve(strict=True)==root/'runtime/diagnostic-hub','unbound app process')
        fds=Path(f'/proc/{pid}/fd').iterdir()
        def exact_link(f):
            try:return f.is_symlink() and Path(os.readlink(f))==archive
            except OSError:return False
        need(any(exact_link(p) for p in fds),'app archive fd missing')
    seed=json.loads(read(root/'seed.json',2048)); _id=seed['id']
    need(re.fullmatch(UUID,_id) and seed['sequence']==1 and seed['sha256']==RAW_SHA and seed['bytes']==262144,'wrong capture seed')
    r=json.loads(read(root/'q/save.json',4096))
    need(r.get('phase')=='recovered','native test did not recover')
    need(r.get('id')==_id and r.get('pid')==pid and r.get('archive')==str(archive) and r.get('startTicks')==ticks and r.get('errno')=='ENOSPC' and r.get('captureObserved') is True,'unbound app error receipt')
    dirs=root/'native-downloads'; baseline=read(dirs/'baseline.txt',1048576)
    need(r.get('reportBytes')==len(baseline) and r.get('reportSHA')==sha(baseline),'retry bytes differ')
    need(not rounds or (len(rounds)==2 and len(set(rounds))==2 and all(re.fullmatch(r'[0-9a-f]{32}',x) for x in rounds)),'invalid rounds')
    expected=rounds or (challenge[:32],)
    evidence=r.get('cycles')
    if rounds or evidence is not None:
        need(type(evidence) is list and len(evidence)==len(expected),'wrong cycle receipt count')
        for row,token in zip(evidence,expected):
            need(type(row) is dict and set(row)=={'token','errno','startTicks','freeBlocksRestored'}
                 and row['token']==token and row['errno']=='ENOSPC' and row['startTicks']==ticks
                 and (type(row['freeBlocksRestored']) is bool or row['freeBlocksRestored'] is None),'unbound cycle receipt')
    for token in expected:
        base=dirs/'save-fault'
        if rounds: base=base/token
        fail=base/'full'; retry=base/'retry'; leaf='export-'+token+'.txt'
        need(fail.resolve(strict=True)==fail and retry.resolve(strict=True)==retry,'linked cycle directory')
        need(not list(fail.iterdir()) and [x.name for x in retry.iterdir()]==[leaf],'partial or unexpected output')
        need(baseline==read(retry/leaf,1048576),'retry bytes differ')
    if rounds and live:
        devices=[(dirs/'save-fault'/r/'full').stat().st_dev for r in rounds]
        need(len(set(devices))==2,'cycle mount reused')
    if rounds and evidence is not None and live:
        print('cycles verified: 2; free blocks restored:',','.join(
            'unknown' if r['freeBlocksRestored'] is None else str(r['freeBlocksRestored']).lower() for r in evidence))
    marker=b'\nCommand:\nfixture\nReceived output (UTF-8 projection):\n'
    need(baseline.count(marker)==1,'unexpected report schema')
    b=baseline.split(marker,1)[1]
    need(len(b)==262145 and b[-1:]==b'\n' and sha(b[:-1])==RAW_SHA,'exact report body differs')
    cap=root/'profile/captures-v1'/_id
    m=json.loads(read(cap/'meta.json',65536))['capture']
    need(m['id']==_id and m['sequence']==1 and m['committedBytes']==262144 and m['state']=='complete','selected capture changed')
    frames=read(cap/'raw.jsonl',1048576).splitlines(); digest=hashlib.sha256();total=0
    for line in frames:
        row=json.loads(line);need(row['stream']=='serial','unexpected capture stream')
        data=base64.b64decode(row['bytes'],validate=True);total+=len(data);digest.update(data)
    need(total==262144 and digest.hexdigest()==RAW_SHA,'stored capture bytes changed')
    return 262144
if __name__=='__main__':
    if len(sys.argv)!=4:raise SystemExit(64)
    try:
        rounds=tuple(os.environ.get(name,'') for name in ('HUB_SAVE_ROUND_ONE','HUB_SAVE_ROUND_TWO'))
        if not any(rounds): rounds=()
        print('verified exact failure/retry bytes:',verify(Path(sys.argv[1]),int(sys.argv[2]),sys.argv[3],os.environ['HUB_CHECK_CHALLENGE'],rounds=rounds))
    except (OSError,ValueError,KeyError,TypeError,IndexError) as e:
        print('fault-retry independent witness refused',type(e).__name__,file=sys.stderr);raise SystemExit(2)
