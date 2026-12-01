"""Remove only the disposable confirmed CI install through its real packaged entry."""
import errno,hashlib,json,os,pty,re,select,socket,stat,time
from pathlib import Path
root=Path('/home/hub-install-ci'); target=root/'apps/Diagnostic-Hub'
entry=root/'envelope/app/resources/linux-setup-install.sh'
result=root/'result'; uid=os.getuid()
def witness(stage):
    assert re.fullmatch('[a-z-]{4,45}',stage)
    (result/'remove-stage.txt').write_text(stage+'\n')
def own(path,cap):
    n=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(n)
        assert stat.S_ISREG(s.st_mode) and s.st_uid==uid and s.st_nlink==1 and 0<s.st_size<=cap
        out=os.read(n,cap+1);assert len(out)==s.st_size
        return out
    finally:os.close(n)
def exclusive(path,data):
    with path.open('xb') as f:
        f.write(data);f.flush();os.fsync(f.fileno())
def main():
    env=os.environ.copy()
    witness('remove-entered')
    assert uid==os.geteuid()==21394 and env['HOME']==str(root)
    assert Path('/proc').stat().st_uid==0
    assert os.readlink('/proc/self/ns/net')!=env['OUTER_NETNS'] and [n for _,n in socket.if_nameindex()]==['lo']
    assert (result/'stage.txt').read_text().strip()=='passed'
    assert (result/'firstboot-stage.txt').read_text().strip()=='firstboot-passed'
    versions=('.diagnostic-hub-installation.json','.diagnostic-hub-release.json','.diagnostic-hub-ownership.json')
    original={n:own(target/n,65536) for n in versions}
    installation=json.loads(original[versions[0]])
    token=installation['installationId']
    assert re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',token)
    settings=root/'config/DiagnosticHub/profiles'/token
    assert settings.resolve()==settings and settings.is_dir() and settings.stat().st_uid==uid
    sentinel=own(root/'config/sentinel',128)
    test_files={settings/'test-settings.json':b'{"scope":"fixture-settings"}\n',
                settings/'test-report.md':b'# Private disposable report fixture\n'}
    for file,data in test_files.items():exclusive(file,data)
    witness('remove-profile-fixtures-written')
    work=target.parent/('.DiagnosticHub-maintenance-'+hashlib.sha256(str(target).encode()).hexdigest()[:20])
    original_journal=own(work/'completed-journal.json',8192)
    assert not (work/'journal.json').exists()
    backup=Path(str(work)+'-uninstall')
    assert not backup.exists() and not backup.is_symlink()
    body=(f'\nDiagnostic Hub Linux setup\nOperation: uninstall-current\nApplication: {target}\n'
          f'Installed version: 0.6.0\nSettings/reports retained: {settings}\n').encode()
    tail=(b'Only this current no-menu payload is removed. Original transaction records are retained, including any completed initial Finalize journal. Prior recovery payloads are not removed.'
          b'\nType "apply menu" or "apply no-menu" to apply this operation; Enter/cancel leaves everything unchanged: ')
    pid,master=pty.fork()
    if not pid:
        os.execve(str(entry),[str(entry),'--install-directory',str(target),'--version','0.6.0',
                  '--operation','uninstall-current','--terminal','--no-menu','--no-launch'],env)
    os.set_blocking(master,False); witness('remove-started')
    limit=time.monotonic()+134
    code=None; eof=False; transcript=bytearray(); consent=False
    while time.monotonic()<limit and not (eof and code is not None):
        if code is None:
            done,raw=os.waitpid(pid,os.WNOHANG)
            if done:code=os.waitstatus_to_exitcode(raw)
        if not eof and select.select([master],[],[],.10)[0]:
            try:data=os.read(master,8192)
            except OSError as e:
                if e.errno!=errno.EIO:raise
                data=b''
            if not data:eof=True
            transcript.extend(data);assert len(transcript)<=32768
        elif eof:time.sleep(.03)
        if b'Linux setup stopped with retained unresolved ownership.' in transcript:
            witness('remove-retained-after-consent' if consent else 'remove-retained-before-consent');break
        if not consent and tail in transcript.replace(b'\r\n',b'\n'):
            assert transcript.replace(b'\r\n',b'\n')==body+tail
            assert target.is_dir() and not target.is_symlink() and own(work/'completed-journal.json',8192)==original_journal
            assert not backup.exists()
            for file,data in test_files.items():assert own(file,128)==data
            assert os.write(master,b'apply no-menu\n')==14
            consent=True; witness('remove-consented')
    (result/'remove-transcript').write_bytes(transcript)
    assert consent and eof and code==0
    os.close(master)
    assert b'Linux current no-menu payload removed.' in transcript
    witness('remove-exit-observed')
    assert not target.exists() and not target.is_symlink() and not work.exists()
    assert own(backup/'original-maintenance/completed-journal.json',8192)==original_journal
    assert json.loads(own(backup/'state.json',8192))['phase']=='complete'
    snapshot=json.loads(own(backup/'snapshot.json',1024*1024))
    import base64
    assert {x['path']:base64.b64decode(x['base64'],validate=True) for x in snapshot['originals']}==original
    assert own(root/'config/sentinel',128)==sentinel
    for file,data in test_files.items():assert own(file,128)==data
    assert not any((Path('/proc')/str(p)).exists() for p in (pid,))
    with socket.socket(socket.AF_UNIX) as lock:
        key=hashlib.sha256((str(uid)+'\0'+str(target)).encode()).hexdigest()
        lock.bind('\0dh-linux-'+key);lock.listen(1)
    witness('remove-passed')
if __name__=='__main__':main()
