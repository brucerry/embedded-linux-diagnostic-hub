"""Check exact native A→B update and B→A rollback of a disposable app only."""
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
def main():
    mark('transition-entered')
    env=os.environ
    assert uid==os.geteuid()==21394 and env['HOME']==str(root) and Path('/proc').stat().st_uid==0
    assert os.readlink('/proc/self/ns/net')!=env['OUTER_NETNS'] and [n for _,n in socket.if_nameindex()]==['lo']
    assert (result/'stage.txt').read_text().strip()=='passed'
    assert (result/'firstboot-stage.txt').read_text().strip()=='firstboot-passed'
    ma=json.loads(bounded(root/'envelope-a/diagnostic-hub-setup-payload.json',65536))
    mb=json.loads(bounded(root/'envelope/diagnostic-hub-setup-payload.json',65536))
    assert ma['version']==A and mb['version']==B and ma['sourceCommit']!=mb['sourceCommit']
    assert ma['sourceCommit']=='f30d8780919ea777fd72952b3e4442bb896e39d2' and mb['sourceCommit']=='2192dccd5eb17772f632e64d27ead4a6698a51d1'
    payload(target,ma)
    original=bounded(target/name,8192)
    t=json.loads(original)['installationId']
    assert re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',t)
    profile=root/'config/DiagnosticHub/profiles'/t
    assert profile.resolve()==profile and profile.is_dir() and profile.stat().st_uid==uid
    sample=profile/'transition-report.md'
    report=b'# Disposable transition fixture\n'
    settings=bounded(root/'config/sentinel',128)
    with sample.open('xb') as f:f.write(report);f.flush();os.fsync(f.fileno())
    work=target.parent/('.DiagnosticHub-maintenance-'+hashlib.sha256(str(target).encode()).hexdigest()[:20])
    completed=work/'completed-journal.json'; preserved=bounded(completed,8192)
    live=work/'journal.json'
    assert not live.exists()
    operation('update',A,profile)
    payload(target,mb)
    updated=json.loads(bounded(live,8192)); tx=updated['transactionId']
    assert updated['phase']=='candidate-active'
    assert re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',tx)
    assert bounded(completed,8192)==preserved and bounded(sample,128)==report
    payload(work/('previous-'+tx),ma)
    assert json.loads(bounded(target/name,8192))['installationId']==t
    mark('update-verified')
    if env.get('TRANSITION_SCENARIO')=='finalize-update':
        mark('update-only-passed')
        return
    assert 'TRANSITION_SCENARIO' not in env
    operation('rollback',B,profile)
    payload(target,ma)
    payload(work/('stage-'+tx),mb)
    restored=json.loads(bounded(live,8192))
    assert restored=={**updated,'phase':'rolled-back'}
    assert not (work/('previous-'+tx)).exists()
    assert bounded(completed,8192)==preserved and bounded(sample,128)==report
    assert bounded(target/name,8192)==original
    assert bounded(root/'config/sentinel',128)==settings
    receipt={'kind':'linux-folder-transition-diagnostic','releaseAcceptance':False,
             'from':ma['sourceCommit'],'to':mb['sourceCommit'],'restoredFiles':len(ma['files']),
             'retainedCandidateFiles':len(mb['files']),'settingsAndReportUnchanged':True,
             'originalJournalUnchanged':True,'originalInstallationRecordRestored':True,
             'updateTranscriptSHA256':hashlib.sha256(bounded(result/'update-transcript',32768)).hexdigest(),
             'rollbackTranscriptSHA256':hashlib.sha256(bounded(result/'rollback-transcript',32768)).hexdigest()}
    with (result/'transition-receipt.json').open('x') as f:json.dump(receipt,f)
    mark('transition-passed')
if __name__=='__main__':main()
