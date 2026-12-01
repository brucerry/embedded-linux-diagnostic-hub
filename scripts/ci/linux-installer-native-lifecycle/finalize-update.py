"""Real upgrade confirmation. Fixed disposable CI directory, no external display."""
import errno, hashlib, json, os, pty, re, runpy, select, socket, stat, time
from pathlib import Path
root=Path('/home/hub-install-ci'); target=root/'apps/Diagnostic-Hub'
entry=root/'envelope/app/resources/linux-setup-install.sh'
exe=target/'app/diagnostic-hub'
result=root/'result'; uid=os.getuid()
def witness(stage):
    assert re.fullmatch('[a-z-]{4,45}',stage)
    (result/'finalize-update-stage.txt').write_text(stage+'\n')

def owned_bytes(path,cap):
    n=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(n)
        assert stat.S_ISREG(s.st_mode) and s.st_uid==uid and s.st_nlink==1 and 0<s.st_size<=cap
        out=os.read(n,cap+1)
        assert len(out)==s.st_size
        return out
    finally:os.close(n)

def retained_stage(ledger, child_seen, confirmed, consent):
    if confirmed:return 'retained-after-confirmation'
    if not consent:return 'retained-before-finalize-consent'
    try:
        d=os.open(ledger,os.O_RDONLY|os.O_NOFOLLOW|os.O_DIRECTORY)
    except FileNotFoundError:
        return 'retained-before-ledger' if child_seen else 'retained-before-app-observed'
    except OSError:
        return 'retained-ledger-unreadable'
    try:
        info=os.fstat(d)
        if info.st_uid!=uid or stat.S_IMODE(info.st_mode)!=0o700:
            return 'retained-ledger-unreadable'
        try:
            n=os.open('state.json',os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=d)
        except FileNotFoundError:return 'retained-before-state'
        try:
            meta=os.fstat(n)
            if not (stat.S_ISREG(meta.st_mode) and meta.st_uid==uid and
                    meta.st_nlink==1 and 0<meta.st_size<=8192):
                return 'retained-state-unreadable'
            raw=os.read(n,8193)
            if len(raw)!=meta.st_size:return 'retained-state-unreadable'
            state=json.loads(raw)
        finally:os.close(n)
    except (OSError,ValueError,RecursionError):
        return 'retained-state-unreadable'
    finally:os.close(d)
    if type(state) is not dict:return 'retained-state-unreadable'
    phase=state.get('phase')
    leaf=state.get('leaf')
    index=state.get('index')
    if phase not in ('prepared','previous-issued','previous-retained','deleting','complete') or (
        leaf not in ('source','move-issued','staged','unlink-issued') or
        type(index) is not int or not 0<=index<=20010
    ):return 'retained-state-unreadable'
    # Write enums and a bounded count only, never paths, journal bytes or transcript text.
    (result/'finalize-update-progress.txt').write_text(f'{leaf}-{index}\n')
    return 'retained-cleanup-'+phase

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
    assert (result/'transition-stage.txt').read_text().strip()=='update-only-passed'
    cache=root/'.cache'
    assert cache.resolve()==cache and cache.is_dir()

    original=owned_bytes(target/'.diagnostic-hub-installation.json',8192)
    installation=json.loads(original)
    token=installation['installationId']
    assert re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',token)
    sentinel=owned_bytes(root/'config/sentinel',128)
    work=target.parent/('.DiagnosticHub-maintenance-'+hashlib.sha256(str(target).encode()).hexdigest()[:20])
    live=work/'journal.json'; completed=work/'completed-journal.json'
    before=owned_bytes(live,8192)
    initial_journal=json.loads(before); tx=initial_journal['transactionId']
    assert re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',tx)
    assert initial_journal['phase']=='candidate-active'
    previous=work/('previous-'+tx); stage=work/('stage-'+tx)
    assert previous.resolve()==previous and previous.is_dir() and not stage.exists()
    saved_baseline=owned_bytes(completed,8192)
    ledger=Path(str(work)+'-finalize-'+tx)
    assert not ledger.exists() and not ledger.is_symlink()
    report=root/'config/DiagnosticHub/profiles'/token/'transition-report.md'
    saved_report=owned_bytes(report,128)
    transition=runpy.run_path(str(root/'transition.py'))
    current=json.loads(owned_bytes(root/'envelope/diagnostic-hub-setup-payload.json',65536))
    def cleanup_proven():
        if previous.exists() or previous.is_symlink() or not ledger.is_dir():return False
        if completed.exists():return False
        try:observed=json.loads(owned_bytes(live,8192))
        except (FileNotFoundError,json.JSONDecodeError):return False
        if observed!={**initial_journal,'phase':'candidate-confirmed'}:return False
        state=json.loads(owned_bytes(ledger/'state.json',8192))
        snapshot=json.loads(owned_bytes(ledger/'snapshot.json',4*1024*1024))
        assert state['phase']=='complete' and state['leaf']=='source'
        assert state['index']==len(snapshot['entries'])==87
        assert owned_bytes(ledger/'original-journal.json',8192)==before
        assert owned_bytes(ledger/'original-completed-journal.json',8192)==saved_baseline
        assert not stage.exists() and not stage.is_symlink()
        return True
    transition['payload'](target,current)
    body=(f'\nDiagnostic Hub Linux setup\nOperation: finalize\nApplication: {target}\n'
          f'Candidate version: 0.6.0\nInstalled version: 0.6.0\n'
          f'Settings/reports: {root}/config/DiagnosticHub/profiles/{token}').encode()
    tail=(b'\nConfirm the current no-menu app while it is ready, then remove only the previous application payload. Settings, reports and original recovery records are retained.'
          b'\nType "apply menu" or "apply no-menu" to apply this operation; Enter/cancel leaves everything unchanged: ')
    watcher=runpy.run_path(str(root/'window-close.py'))['request_close']
    pid,master=pty.fork()
    if not pid:
        os.execve(str(entry),[str(entry),'--install-directory',str(target),'--version','0.6.0',
                  '--operation','finalize','--terminal','--no-menu'],env)
    os.set_blocking(master,False)
    witness('finalize-started')
    limit=time.monotonic()+1030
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
            witness(retained_stage(ledger,child is not None,confirmed_at is not None,consent))
            break
        if not consent and tail in transcript.replace(b'\r\n',b'\n'):
            assert exact_prompt(transcript,body,tail)
            assert owned_bytes(live,8192)==before and owned_bytes(completed,8192)==saved_baseline
            assert previous.is_dir() and not ledger.exists()
            assert os.write(master,b'apply no-menu\n')==14
            consent=True; witness('finalize-consented')
        if consent and not requested:
            found=candidates(pid); assert len(found)<=1
            if found and child is None:
                child=found[0]; witness('direct-installed-app-observed')
            if cleanup_proven():
                assert child is not None and found==[child]
                if confirmed_at is None:
                    confirmed_at=time.monotonic(); witness('upgrade-cleanup-archived')
                if time.monotonic()-confirmed_at>=6.0:
                    watcher(child[0],exe)
                    requested=True; witness('ordinary-window-close-requested')
    (result/'finalize-update-transcript').write_bytes(transcript)
    assert consent and confirmed_at is not None and requested and eof and code==0
    os.close(master)
    assert b'Linux update boot confirmed and its previous application payload removed.' in transcript
    assert child is not None and not (Path('/proc')/str(child[0])).exists()
    assert cleanup_proven()
    transition['payload'](target,current)
    assert owned_bytes(report,128)==saved_report
    assert owned_bytes(target/'.diagnostic-hub-installation.json',8192)==original
    assert owned_bytes(root/'config/sentinel',128)==sentinel
    key=hashlib.sha256((str(uid)+'\0'+str(target)).encode()).hexdigest()
    with socket.socket(socket.AF_UNIX) as lock:
        lock.bind('\0dh-linux-'+key); lock.listen(1)
    cache_stat=cache.lstat()
    assert stat.S_ISDIR(cache_stat.st_mode) and cache_stat.st_uid==uid and stat.S_IMODE(cache_stat.st_mode)==0o700
    witness('finalize-update-passed')

if __name__=='__main__':main()
