"""Bounded observation helpers for the disposable same-version repair test."""
import errno,hashlib,json,os,pty,re,select,socket,stat,time
from pathlib import Path
root=Path('/home/hub-install-ci'); target=root/'apps/Diagnostic-Hub'; result=root/'result'
entry=root/'envelope/app/resources/linux-setup-install.sh'
A='0.6.0-qualification.0'; B='0.6.0'; uid=os.getuid()
manifest='.diagnostic-hub-release.json'
name='.diagnostic-hub-installation.json'
def mark(label):
    assert re.fullmatch('[a-z-]{4,42}',label)
    (result/'transition-stage.txt').write_text(label+'\n')
def bounded(path,cap):
    n=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        st=os.fstat(n)
        assert stat.S_ISREG(st.st_mode) and st.st_uid==uid and st.st_nlink==1 and 0<st.st_size<=cap
        data=os.read(n,cap+1);assert len(data)==st.st_size
        return data
    finally:os.close(n)
def payload(slot,expected):
    assert slot.resolve()==slot and slot.is_dir() and slot.stat().st_uid==uid
    m=json.loads(bounded(slot/manifest,65536))
    assert m==expected and 1 <= len(m['files']) <= 4096
    wanted={row['path']:row for row in m['files']}
    assert len(wanted)==len(m['files'])
    seen=set()
    for f in slot.rglob('*'):
        st=f.lstat();assert st.st_uid==uid and not f.is_symlink()
        if stat.S_ISDIR(st.st_mode):continue
        assert stat.S_ISREG(st.st_mode) and st.st_nlink==1
        rel=f.relative_to(slot).as_posix()
        if rel in (name,manifest,'.diagnostic-hub-ownership.json'):continue
        row=wanted[rel];assert st.st_size==row['bytes']
        h=hashlib.sha256()
        n=os.open(f,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
        with os.fdopen(n,'rb') as stream:
            assert os.fstat(stream.fileno()).st_ino==st.st_ino
            for block in iter(lambda:stream.read(1<<20),b''):h.update(block)
        assert h.hexdigest()==row['sha256'];seen.add(rel)
    assert seen==set(wanted)
def rebind():
    key=hashlib.sha256((str(uid)+'\0'+str(target)).encode()).hexdigest()
    with socket.socket(socket.AF_UNIX) as s:s.bind('\0dh-linux-'+key);s.listen(1)
def operation(op, installed, profile):
    body=(f'\nDiagnostic Hub Linux setup\nOperation: {op}\nApplication: {target}\nCandidate version: {B}\n'
          f'Installed version: {installed}\nSettings/reports: {profile}'
          '\nPrevious payloads are retained. No Finalize or removal is performed.'
          '\nType "apply menu" or "apply no-menu" to apply this operation; Enter/cancel leaves everything unchanged: ').encode()
    marker=b'Enter/cancel leaves everything unchanged: '
    env=os.environ.copy(); pid,master=pty.fork()
    if not pid:
        os.execve(str(entry),[str(entry),'--install-directory',str(target),'--version',B,
                  '--operation',op,'--terminal','--no-menu','--no-launch'],env)
    os.set_blocking(master,False)
    mark(op+'-started')
    limit=time.monotonic()+134; consent=False; eof=False; code=None; transcript=bytearray()
    while time.monotonic()<limit and not (eof and code is not None):
        if code is None:
            child,status=os.waitpid(pid,os.WNOHANG)
            if child:code=os.waitstatus_to_exitcode(status)
        if not eof and select.select([master],[],[],.10)[0]:
            try:data=os.read(master,8192)
            except OSError as e:
                if e.errno!=errno.EIO:raise
                data=b''
            if not data:eof=True
            transcript.extend(data);assert len(transcript)<=32768
        elif eof:time.sleep(.03)
        if b'Linux setup stopped with retained unresolved ownership.' in transcript:
            mark(op+('-retained-after-consent' if consent else '-retained-before-consent'));break
        if not consent and marker in transcript:
            assert transcript.replace(b'\r\n',b'\n')==body
            assert os.write(master,b'apply no-menu\n')==14
            consent=True;mark(op+'-consented')
    (result/(op+'-transcript')).write_bytes(transcript)
    assert consent and eof and code==0 and b'Linux setup operation completed' in transcript
    os.close(master)
    assert not (Path('/proc')/str(pid)).exists()
    rebind()
    mark(op+'-exit-observed')
