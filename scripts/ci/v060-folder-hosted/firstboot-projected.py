"""Real first-boot confirmation. Fixed disposable CI directory, no external display."""
import errno, hashlib, json, os, pty, re, runpy, select, socket, stat, time
from pathlib import Path
root=Path('/home/hub-install-ci'); target=root/'apps/Diagnostic-Hub'
entry=root/'envelope/app/resources/linux-setup-install.sh'
exe=target/'app/diagnostic-hub'
result=root/'result'; uid=os.getuid()
def witness(stage):
    assert re.fullmatch('[a-z-]{4,45}',stage)
    (result/'firstboot-stage.txt').write_text(stage+'\n')

def owned_bytes(path,cap):
    n=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(n)
        assert stat.S_ISREG(s.st_mode) and s.st_uid==uid and s.st_nlink==1 and 0<s.st_size<=cap
        out=os.read(n,cap+1)
        assert len(out)==s.st_size
        return out
    finally:os.close(n)

def start_identity(pid):
    p=Path('/proc')/str(pid)
    if p.stat().st_uid!=uid or (p/'exe').readlink()!=exe:return None
    raw=(p/'stat').read_text()
    suffix=raw.rsplit(') ',1)[1].split()
    return suffix[19]

def candidates(pid):
    p=Path('/proc')/str(pid)
    try:
        kids=(p/'task'/str(pid)/'children').read_text().split()
    except (FileNotFoundError,ProcessLookupError):return []
    found=[]
    assert len(kids)<=16
    for k in kids:
        assert k.isdigit()
        try: identity=start_identity(int(k))
        except (FileNotFoundError,ProcessLookupError):continue
        if identity is not None:found.append((int(k),identity))
    return found

def exact_prompt(record, prefix, suffix):
    return record.replace(b'\r\n',b'\n')==prefix+suffix

def main():
    env=os.environ.copy()
    witness('entered-firstboot')
    assert uid==os.geteuid()==21394 and env['HOME']==str(root)
    assert env['DISPLAY']==':181' and env['XAUTHORITY']==str(root/'display.auth')
    assert Path('/proc').stat().st_uid==0
    assert os.readlink('/proc/self/ns/net')!=env['OUTER_NETNS'] and [n for _,n in socket.if_nameindex()]==['lo']
    assert (result/'stage.txt').read_text().strip()=='passed'
    original=owned_bytes(target/'.diagnostic-hub-installation.json',8192)
    installation=json.loads(original)
    token=installation['installationId']
    assert re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',token)
    sentinel=owned_bytes(root/'config/sentinel',128)
    work=target.parent/('.DiagnosticHub-maintenance-'+hashlib.sha256(str(target).encode()).hexdigest()[:20])
    live=work/'journal.json'; completed=work/'completed-journal.json'
    before=owned_bytes(live,8192)
    assert json.loads(before)['phase']=='candidate-active' and not completed.exists()
    body=(f'\nDiagnostic Hub Linux setup\nOperation: finalize\nApplication: {target}\n'
          f'Candidate version: 0.6.0\nInstalled version: 0.6.0\n'
          f'Settings/reports: {root}/config/DiagnosticHub/profiles/{token}').encode()
    tail=(b'\nConfirm this initial no-menu installation while its app is ready. Original records are retained; no previous payload exists.'
          b'\nType "apply menu" or "apply no-menu" to apply this operation; Enter/cancel leaves everything unchanged: ')
    watcher=runpy.run_path(str(root/'window-close.py'))['request_close']
    pid,master=pty.fork()
    if not pid:
        probe_env={**env, 'ELECTRON_RUN_AS_NODE':'1'}
        diagnostic=root/'firstboot-entry.cjs'
        executable=root/'envelope/app/diagnostic-hub'
        os.execve(str(executable),[str(executable),str(diagnostic),'--install-directory',str(target),'--version','0.6.0',
                  '--operation','finalize','--terminal','--no-menu'],probe_env)
    os.set_blocking(master,False)
    witness('finalize-started')
    limit=time.monotonic()+134
    code=None; eof=False; transcript=bytearray(); consent=False
    confirmed_at=None; child=None; requested=False
    while time.monotonic()<limit and not (eof and code is not None):
        if code is None:
            done,raw=os.waitpid(pid,os.WNOHANG)
            if done:code=os.waitstatus_to_exitcode(raw)
        if not eof and select.select([master],[],[],.10)[0]:
            try: data=os.read(master,8192)
            except OSError as e:
                if e.errno!=errno.EIO:raise
                data=b''
            if not data:eof=True
            transcript.extend(data)
            assert len(transcript)<=32768
        elif eof:time.sleep(.03)
        if b'Linux setup stopped with retained unresolved ownership.' in transcript:
            witness('retained-after-confirmation' if confirmed_at is not None else
                    'retained-after-finalize-consent' if consent else 'retained-before-finalize-consent')
            break
        if not consent and tail in transcript.replace(b'\r\n',b'\n'):
            assert exact_prompt(transcript,body,tail)
            assert owned_bytes(live,8192)==before and not completed.exists()
            assert os.write(master,b'apply no-menu\n')==14
            consent=True; witness('finalize-consented')
        if consent and not requested:
            found=candidates(pid); assert len(found)<=1
            if found and child is None:
                child=found[0]; witness('direct-installed-app-observed')
            if completed.exists() and not live.exists():
                assert owned_bytes(completed,8192)==before
                assert child is not None and found==[child]
                if confirmed_at is None:
                    confirmed_at=time.monotonic(); witness('firstboot-confirmation-archived')
                if time.monotonic()-confirmed_at>=6.0:
                    watcher(child[0],exe)
                    requested=True; witness('ordinary-window-close-requested')
    (result/'firstboot-transcript').write_bytes(transcript)
    # Emit only fixed observation fields; never put the raw PTY, credentials,
    # paths, or app output into a hosted job log.
    if not (consent and confirmed_at is not None and requested and eof and code == 0):
        facts = {
            'kind': 'firstboot_failure_witness',
            'consentSent': consent,
            'directAppObserved': child is not None,
            'confirmationArchived': confirmed_at is not None,
            'windowCloseRequested': requested,
            'ptyEof': eof,
            'helperExit': code,
            'retainedOwnership': b'Linux setup stopped with retained unresolved ownership.' in transcript,
            'privateDisplayAuthorized': True,
            'shmWritableAtPreflight': True,
        }
        with (result/'firstboot-failure.json').open('x') as evidence:
            json.dump(facts,evidence,sort_keys=True)
        assert consent and confirmed_at is not None and requested and eof and code==0
    os.close(master)
    assert b'Linux initial installation boot confirmed.' in transcript
    assert child is not None and not (Path('/proc')/str(child[0])).exists()
    assert not live.exists() and owned_bytes(completed,8192)==before
    assert owned_bytes(target/'.diagnostic-hub-installation.json',8192)==original
    assert owned_bytes(root/'config/sentinel',128)==sentinel
    key=hashlib.sha256((str(uid)+'\0'+str(target)).encode()).hexdigest()
    with socket.socket(socket.AF_UNIX) as lock:
        lock.bind('\0dh-linux-'+key); lock.listen(1)
    witness('firstboot-passed')

if __name__=='__main__':main()
