"""One hosted synthetic seed, independently verified; owner-disabled until review."""
import base64
import datetime
import hashlib
import json
import os
import re
import resource
import stat
import subprocess
import sys
import time
import zlib

OWNER_APPROVED=True
FROZEN = '25940ec4a53b9fc16b681b75ffb31ee156298476'
FROZEN_TREE = '4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9'
BRANCH = 'refs/heads/ci/v060-appimage-one-capture-seed-20261226'
NODE_SHA = '67ca5783febb8bf85736c79fcdd92c8d6d465a0eb2a082672bcdfa76a506751c'
NODE_BYTES = 126816376
LOCK_SHA = '8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d'
ESBUILD_LOCK_SRI = 'sha512-4xTZr1FUmSoQW4XIWmit3tzQrUTZM+N3P0XV8xROKYF50XfI7xeO90+1bZvNwxIufQ9hDQVRJH5YhgPVF8A/HQ=='
SOURCE_PATH = 'tests/fixtures/v060-appimage-one-capture-seed.ts'
SRC = ["electron/capture-catalog.ts","electron/capture-store.ts","electron/physical-fs.ts","shared/automation-result.ts","shared/automation-time.ts","shared/automation.ts","shared/capture-export.ts","shared/capture-query.ts","shared/capture-report.ts","shared/capture-search.ts","shared/capture-store.ts","shared/capture-writer.ts","shared/ssh-console.ts"]
CAP = 65536
RAW = b'hub-native-prewrite-cancel-fixture\n'
RAW_SHA = '6ff9f93dc51cfd587154e052b3331696f18cc485705a170aa0dc5329c03181e9'
STAMP = '2026-12-22T12:00:00.000Z'
UUID = re.compile(r'[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}')
OID = re.compile(r'[a-f0-9]{40}')
PHASE = 'owner'
DEADLINE = 0.0
FD = set()
PENDING = False
CHILD = None

def need(x):
    if not x:
        raise ValueError('refused')

def remain():
    need(time.monotonic() < DEADLINE)

def digest(x):
    return hashlib.sha256(x).hexdigest()

def canonical(x):
    return json.dumps(x, ensure_ascii=True, allow_nan=False, separators=(',',':')).encode('ascii')

def unique(pairs):
    v = {}
    for k, item in pairs:
        need(k not in v)
        v[k] = item
    return v

def strict(raw):
    return json.loads(raw.decode('ascii'), object_pairs_hook=unique,
                      parse_constant=lambda _: need(False))

def info(s):
    return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,
            s.st_size,s.st_mtime_ns,s.st_ctime_ns)

def directory(p, private=True):
    remain()
    s = os.lstat(p)
    need(stat.S_ISDIR(s.st_mode) and os.path.realpath(p)==p)
    if private:
        need(s.st_uid==os.getuid() and s.st_gid==os.getgid()
             and stat.S_IMODE(s.st_mode)==0o700)
    return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid)

def read(p, cap=CAP, private=True, executable=False):
    global PENDING
    remain()
    s = os.lstat(p)
    need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and 0<s.st_size<=cap
         and os.path.realpath(p)==p)
    if private:
        need(s.st_uid==os.getuid() and s.st_gid==os.getgid()
             and stat.S_IMODE(s.st_mode)==(0o700 if executable else 0o600))
    else:
        need(s.st_uid==os.getuid() and not s.st_mode&0o022)
    PENDING = True
    fd = os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    FD.add(fd)
    PENDING = False
    need(info(os.fstat(fd))==info(s))
    chunks = []
    left = s.st_size
    while left:
        remain()
        raw = os.read(fd,min(65536,left))
        need(raw)
        chunks.append(raw)
        left -= len(raw)
    need(os.read(fd,1)==b'' and info(os.fstat(fd))==info(s)
         and info(os.lstat(p))==info(s))
    os.close(fd)
    FD.remove(fd)
    remain()
    return b''.join(chunks)

def put(p,b):
    global PENDING
    remain()
    need(0<len(b)<=CAP)
    PENDING = True
    fd = os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o600)
    FD.add(fd)
    PENDING = False
    data = memoryview(b)
    while data:
        remain()
        n=os.write(fd,data)
        need(n>0)
        data=data[n:]
    os.fsync(fd)
    need(info(os.fstat(fd))==info(os.lstat(p)))
    os.close(fd)
    FD.remove(fd)
    need(read(p)==b)

def names(p,expected):
    remain()
    with os.scandir(p) as it:
        actual=[]
        for row in it:
            need(len(actual)<len(expected))
            actual.append(row.name)
    need(sorted(actual)==sorted(expected))
    remain()

def direct(argv,root,slot,out_expected,timeout):
    global CHILD,PENDING
    remain()
    need(CHILD is None and not FD and not PENDING)
    env={'PATH':'/usr/bin:/bin','HOME':root+'/home','TMPDIR':root+'/tmp',
         'LANG':'C','LC_ALL':'C','TZ':'UTC'}
    # Each direct child has separate fresh files; no output relays or signals.
    out=root+'/'+slot+'.stdout'
    err=root+'/'+slot+'.stderr'
    PENDING=True
    a=os.open(out,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o600)
    FD.add(a)
    PENDING=False
    PENDING=True
    b=os.open(err,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o600)
    FD.add(b)
    PENDING=False
    def limits():
        # Protect temporary diagnostics and the tiny build; no core.
        resource.setrlimit(resource.RLIMIT_CORE,(0,0))
        resource.setrlimit(resource.RLIMIT_FSIZE,(8*1024*1024,8*1024*1024))
    PENDING=True
    CHILD=subprocess.Popen(argv,stdin=subprocess.DEVNULL,stdout=a,stderr=b,env=env,
                           cwd=os.getcwd(),close_fds=True,preexec_fn=limits)
    PENDING=False
    os.close(a)
    FD.remove(a)
    os.close(b)
    FD.remove(b)
    end=min(DEADLINE,time.monotonic()+timeout)
    while CHILD.poll() is None:
        need(time.monotonic()<end)
        time.sleep(0.05)
    rc=CHILD.wait()
    CHILD=None
    need(time.monotonic()<end and rc==0)
    # File output, not inheritable pipe: normal child close is required, raw never emitted.
    for p,expected in ((out,out_expected),(err,b'')):
        s=os.lstat(p)
        need(s.st_size==len(expected) and s.st_uid==os.getuid() and s.st_gid==os.getgid()
             and stat.S_ISREG(s.st_mode) and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==0o600)
        if expected:
            need(read(p)==expected)
        else:
            # Same protected name, exact held empty EOF, including pre/post identity.
            PENDING=True
            fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
            FD.add(fd)
            PENDING=False
            need(info(os.fstat(fd))==info(s) and os.read(fd,1)==b''
                 and info(os.fstat(fd))==info(s) and info(os.lstat(p))==info(s))
            os.close(fd)
            FD.remove(fd)
    remain()

def verify_report(root,start,finish):
    seed=root+'/seed'
    control=root+'/control'
    capdir=seed+'/captures-v1'
    root_stamp=directory(seed)
    cap_stamp=directory(capdir)
    names(seed,['captures-v1'])
    with os.scandir(capdir) as rows:
        observed=[]
        for row in rows:
            need(len(observed)<2)
            observed.append(row.name)
    need(len(observed)==2 and 'sequence.json' in observed)
    cid=next(i for i in observed if i!='sequence.json')
    need(UUID.fullmatch(cid))
    d=capdir+'/'+cid
    cap_leaf=directory(d)
    names(d,['meta.json','raw.jsonl'])
    seq=read(capdir+'/sequence.json')
    meta=read(d+'/meta.json')
    journal=read(d+'/raw.jsonl')
    expected_report=read(control+'/expected-report.json')
    names(control,['expected-report.json'])
    need(seq==b'{"sequence":1}' and digest(RAW)==RAW_SHA and len(RAW)==35)
    x=strict(meta)
    need(type(x) is dict and list(x)==['capture','offset'])
    actual=x['capture']
    finalized=actual['finalizedAt']
    need(type(finalized) is str and re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z',finalized))
    instant=datetime.datetime.fromisoformat(finalized[:-1]+'+00:00').timestamp()
    need(start-0.001<=instant<=finish)
    header=dict(transport='serial',receiveTimeSource='local-client',
                runId='packaged-cancel-fixture',stepId='report',
                command='fixture only (not executed)',name='Packaged cancel fixture',startedAt=STAMP)
    capture=dict(schema=1,id=cid,sequence=1,header=header,state='complete',
                 reason='prompt-observed',finalizedAt=finalized,failure=None,
                 committedBytes=35,committedFrames=1,observations=1,firstReceivedAt=STAMP,
                 lastReceivedAt=STAMP,observedBytes=35,pendingObservation=None)
    raw64=base64.b64encode(RAW).decode('ascii')
    frame=dict(observation=0,receivedAt=STAMP,stream='serial',offset=0,totalBytes=35)
    crc=format(zlib.crc32(RAW)&0xffffffff,'08x')
    journal_expected=canonical(dict(frame,bytes=raw64,crc32=crc))+b'\n'
    need(journal==journal_expected)
    need(meta==canonical(dict(capture=capture,offset=len(journal))))
    frame_report=dict(frame,crc32=crc,base64=raw64)
    scope=dict(ids=[cid],title='Selected Serial captures')
    summary=dict(captures=1,complete=1,incomplete=0,verifiedCommittedBytes=35)
    # Original streamCaptureJson ends one nested object with LF before the outer closing array.
    report=(b'{"schemaVersion":3,"throughSequence":1,"scope":'+canonical(scope)
            +b',"captures":[{"schemaVersion":3,"capture":'+canonical(capture)
            +b',"outcome":null,"rawObservations":['+canonical(frame_report)
            +b'],"captureComplete":true,"verifiedCommittedBytes":35}\n],"summary":'
            +canonical(summary)+b'}\n')
    need(expected_report==report and 0<len(report)<=CAP)
    rows=[]
    for rel,raw in (('captures-v1/sequence.json',seq),
                    ('captures-v1/'+cid+'/meta.json',meta),
                    ('captures-v1/'+cid+'/raw.jsonl',journal)):
        need(read(seed+'/'+rel)==raw)
        rows.append(dict(path=rel,bytes=len(raw),sha256=digest(raw)))
    need(directory(seed)==root_stamp and directory(capdir)==cap_stamp and directory(d)==cap_leaf)
    names(seed,['captures-v1'])
    names(capdir,['sequence.json',cid])
    names(d,['meta.json','raw.jsonl'])
    return cid,finalized,rows,report

def verify_bundle(root,meta_path,bundle_path):
    raw=read(meta_path,8*1024*1024,False)
    m=strict(raw)
    need(type(m) is dict and set(m)=={'inputs','outputs'})
    need(set(m['inputs'])==set(SRC+[SOURCE_PATH]))
    outputs=m['outputs']
    need(type(outputs) is dict and len(outputs)==1)
    k,row=next(iter(outputs.items()))
    need(os.path.abspath(k)==bundle_path and row['entryPoint']==SOURCE_PATH
         and set(row['inputs'])==set(SRC+[SOURCE_PATH]))
    need(all(i.get('external') is True and i.get('path','').startswith('node:')
             for i in row['imports']))
    # No additional module, asset or dynamic external dependency.
    blob=read(bundle_path,2*1024*1024,False)
    need(row['bytes']==len(blob))
    return digest(blob),len(blob),digest(raw)

def main():
    global PHASE,DEADLINE
    need(OWNER_APPROVED and os.getuid()==os.geteuid()>0 and os.getgid()==os.getegid()
         and os.umask(0o077)==0o077 and sys.platform=='linux')
    DEADLINE=time.monotonic()+120
    need(os.environ['GITHUB_REF']==BRANCH and os.environ['GITHUB_RUN_ATTEMPT']=='1'
         and OID.fullmatch(os.environ['GITHUB_SHA']))
    if sys.argv[1:]==['admit']:
        print('HUB_SYNTHETIC_SEED_SOURCE_ADMITTED',flush=True)
        return
    need(sys.argv[1:]==['make'])
    root=os.environ['HUB_SEED_ROOT']
    workspace=os.path.realpath(os.environ['GITHUB_WORKSPACE'])
    need(os.getcwd()==workspace and root.startswith(os.environ['RUNNER_TEMP']+'/hub-one-capture-seed.')
         and os.path.realpath(root)==root)
    rs=directory(root)
    names(root,[])
    for n in ('home','tmp','seed','control','build'):
        remain()
        os.mkdir(root+'/'+n,0o700)
        directory(root+'/'+n)
    PHASE='stock-node'
    node=os.environ['HUB_PRIVATE_NODE']
    need(node==os.environ['HUB_PRIVATE_SDK_ROOT']+'/bin/node')
    need(digest(read(node,NODE_BYTES,True,True))==NODE_SHA)
    lock=read(workspace+'/package-lock.json',231759,False)
    need(len(lock)==231759 and digest(lock)==LOCK_SHA)
    selected=strict(lock)['packages']['node_modules/@esbuild/linux-x64']
    need(selected['version']=='0.28.2' and selected['integrity']==ESBUILD_LOCK_SRI
         and selected['resolved']=='https://registry.npmjs.org/@esbuild/linux-x64/-/linux-x64-0.28.2.tgz'
         and selected['cpu']==['x64'] and selected['os']==['linux'])
    esbuild=workspace+'/node_modules/@esbuild/linux-x64/bin/esbuild'
    # Exact lock-authenticated npm-native platform package from the prior hosted closure.
    esbuild_sha=digest(read(esbuild,32*1024*1024,False))
    src=workspace+'/'+SOURCE_PATH
    need(digest(read(src,CAP,False))=='afe3e761859ebcadc86f737949f57e9dd8d8f6707fa54e999bf850cc3df2e385')
    PHASE='bundle'
    bundle=root+'/build/seed.cjs'
    metap=root+'/build/metafile.json'
    direct([esbuild,SOURCE_PATH,'--bundle','--platform=node','--format=cjs','--target=node24',
            '--log-level=error','--outfile='+bundle,'--metafile='+metap],root,'build',b'',30)
    proof=verify_bundle(root,metap,bundle)
    names(root+'/build',['seed.cjs','metafile.json'])
    PHASE='seed'
    before=time.time()
    direct([node,'--disable-warning=ExperimentalWarning',bundle,root],root,'seed',
           b'HUB_SYNTHETIC_SEED_CHILD_OK\n',45)
    after=time.time()
    PHASE='verify'
    cid,finalized,rows,report=verify_report(root,before,after)
    need(verify_bundle(root,metap,bundle)==proof and digest(read(node,NODE_BYTES,True,True))==NODE_SHA
         and digest(read(esbuild,32*1024*1024,False))==esbuild_sha
         and read(workspace+'/package-lock.json',231759,False)==lock)
    manifest=dict(schemaVersion=1,kind='hub-stock-positive-export-synthetic-seed',
                  frozenCommit=FROZEN,frozenTree=FROZEN_TREE,sourceCommit=os.environ['GITHUB_SHA'],
                  runId=os.environ['GITHUB_RUN_ID'],runAttempt='1',
                  nodeVersion='24.22.0',nodeSHA256=NODE_SHA,
                  esbuildLockVersion='0.28.2',esbuildLockIntegrity=ESBUILD_LOCK_SRI,esbuildSHA256=esbuild_sha,
                  bundle=dict(bytes=proof[1],sha256=proof[0],metafileSHA256=proof[2]),
                  captureId=cid,finalizedAt=finalized,rawBytes=35,rawSHA256=RAW_SHA,
                  expectedReport=dict(bytes=len(report),sha256=digest(report),
                                      throughSequence=1,captures=1,complete=1,incomplete=0,
                                      verifiedCommittedBytes=35),
                  files=rows,storeRetired=True,independentVerification=True,
                  productRuntime=False,releaseAcceptance=False)
    need(re.fullmatch(r'[1-9][0-9]{0,19}',manifest['runId']))
    body=canonical(manifest)+b'\n'
    need(sum(x['bytes'] for x in rows)+len(body)<=4*CAP and len(body)<=CAP)
    PHASE='catalog'
    put(root+'/seed/seed-manifest.json',body)
    need(directory(root)==rs and not FD and not PENDING and CHILD is None)
    names(root+'/seed',['captures-v1','seed-manifest.json'])
    names(root+'/seed/captures-v1',['sequence.json',cid])
    names(root+'/seed/captures-v1/'+cid,['meta.json','raw.jsonl'])
    for row in rows:
        raw=read(root+'/seed/'+row['path'])
        need(len(raw)==row['bytes'] and digest(raw)==row['sha256'])
    need(read(root+'/seed/seed-manifest.json')==body)
    remain()
    print('HUB_SYNTHETIC_SEED_VERIFIED_ONLY',flush=True)

if __name__=='__main__':
    try:
        main()
    except BaseException:
        print('HUB_SYNTHETIC_SEED_REFUSED phase='+PHASE,file=sys.stderr,flush=True)
        # No force or cleanup of an unresolved acquisition/child.
        while FD or PENDING or CHILD is not None:
            try:
                time.sleep(60)
            except BaseException:
                pass
        sys.exit(1)
