"""Verify packaged Linux dependencies and private PTY custody without running Hub."""
import argparse, errno, hashlib, json, os, pty, select, stat, subprocess, time
from pathlib import Path

def verify_runtime(root):
    raw=(root/'diagnostic-hub-setup-payload.json').read_bytes()
    if hashlib.sha256(raw).hexdigest()!='989e2cc869865910f5c6a2afa9193cebb5ef6e8c20492b6bf8189bb14d29c54e':
        raise ValueError('exact descriptor refused')
    rows={r['path']:r for r in json.loads(raw)['files']}
    for name in ('app/diagnostic-hub','app/resources/diagnostic_hub_rename_noreplace.node'):
        path=root/name
        before=path.lstat()
        if not stat.S_ISREG(before.st_mode) or before.st_nlink!=1 or before.st_size!=rows[name]['bytes']:
            raise ValueError('exact ELF input refused')
        with path.open('rb') as f:
            if hashlib.file_digest(f,'sha256').hexdigest()!=rows[name]['sha256']:
                raise ValueError('exact ELF digest refused')
        env={'PATH':'/usr/bin:/bin','LANG':'C','LC_ALL':'C',
             'LD_LIBRARY_PATH':str(root/'app/usr/lib')+':'+str(root/'app')}
        q=subprocess.run(['/lib64/ld-linux-x86-64.so.2','--list',str(path)],env=env,
                         check=False,capture_output=True,timeout=8)
        if q.returncode!=0 or b'not found' in q.stdout+q.stderr or b'=>' not in q.stdout:
            print('NATIVE_RUNTIME_LINK_REFUSED',name,flush=True)
            raise SystemExit(31)
        print('NATIVE_RUNTIME_LINK_OK',name,q.stdout.count(b'=>'),flush=True)

def verify_tty():
    pid,fd=pty.fork()
    if pid==0:
        if not(os.isatty(0) and os.isatty(1)): os._exit(2)
        os.write(1,b'PTY_READY\n')
        os._exit(0 if os.read(0,32)==b'bounded check\n' else 3)
    end=time.monotonic()+5
    sent=False
    saw=b''
    try:
        while time.monotonic()<end:
            if not select.select([fd],[],[],0.25)[0]: continue
            try: b=os.read(fd,1024)
            except OSError as e:
                if e.errno==errno.EIO: break
                raise
            if not b:break
            saw+=b
            if len(saw)>4096:raise ValueError('owned pty bound')
            if b'PTY_READY' in saw and not sent: sent=os.write(fd,b'bounded check\n')==14
    finally: os.close(fd)
    while True:
        waited,status=os.waitpid(pid,os.WNOHANG)
        if waited==pid:
            if status!=0 or not sent:raise ValueError('owned PTY refused')
            break
        if time.monotonic()>=end:
            # Retire only the deterministic, owned fixture subprocess, not any product process.
            os.kill(pid,9); os.waitpid(pid,0)
            raise TimeoutError('terminal check')
        time.sleep(.01)
    print('NATIVE_RUNTIME_PTY_OK',flush=True)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('owned_envelope',type=Path)
    p.add_argument('--local-fixture',action='store_true')
    a=p.parse_args()
    if not a.local_fixture:
        assert os.getuid()==os.geteuid()!=0 and os.getpid()==1
        assert Path('/proc').lstat().st_uid==0
        assert [x.split(':')[0].strip() for x in Path('/proc/net/dev').read_text().splitlines()[2:]]==['lo']
        assert sorted(x.name for x in Path('/proc').iterdir() if x.name.isdecimal())==['1']
        assert Path(os.readlink('/proc/1/exe')).is_absolute()
        flags=dict(l.split(':',1) for l in Path('/proc/self/status').read_text().splitlines() if ':' in l)
        assert int(flags['CapEff'],16)==0 and flags['NoNewPrivs'].strip()=='1'
    root=a.owned_envelope.resolve(strict=True)
    verify_runtime(root)
    verify_tty()
    if not a.local_fixture:
        assert sorted(x.name for x in Path('/proc').iterdir() if x.name.isdecimal())==['1']
    print('NATIVE_RUNTIME_PREFLIGHT_OK NO_INSTALLER',flush=True)

if __name__=='__main__': main()
