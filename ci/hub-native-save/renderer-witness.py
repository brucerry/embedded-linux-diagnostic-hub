import errno,json,os,sys
from pathlib import Path
def proc_stat(pid,root):
    t=(root/str(pid)/'stat').read_text().rsplit(') ',1)[1].split()
    return int(t[1]),t[19]
def load_status(proc):
    vals={}
    for line in (proc/'status').read_text().splitlines():
        k,_,v=line.partition(':')
        if k in ('NoNewPrivs','Seccomp','Uid'):
            if k in vals: raise ValueError('duplicate status')
            vals[k]=v.strip()
    return vals
def renderer_form(raw,exe):
    if not raw or len(raw)>65536:return None
    args=raw.rstrip(b'\0').split(b'\0')
    form='argv'
    if len(args)==1:
        # Chromium's Linux zygote may expose one space-separated process title.
        # Keep acceptance narrow: exact known executable prefix and no other type.
        title=args[0]
        if b'\t' in title or b'\n' in title or b'\r' in title:return None
        args=title.split(b' ')
        if not args or args[0] not in (os.fsencode(exe),os.fsencode(exe.name)):
            return None
        form='chromium-title'
    return form if [a for a in args if a.startswith(b'--type=')]==[b'--type=renderer'] else None
def classify(root,receipt,main_pid,ticks,data):
    if type(receipt.get('pid')) is not int or receipt['pid']!=main_pid or receipt.get('startTicks')!=ticks:
        return 'main-identity-mismatch'
    pid=receipt.get('rendererPid')
    if type(pid) is not int or pid<=1 or pid==main_pid:return 'renderer-pid-missing'
    proc=root/str(pid)
    try:
        if proc_stat(main_pid,root)[1]!=ticks:return 'main-identity-mismatch'
        original=proc_stat(pid,root)
        if original[1]!=receipt.get('rendererStartTicks'):return 'renderer-identity-changed'
        form=renderer_form((proc/'cmdline').read_bytes(),data/'runtime/diagnostic-hub')
        if not form:return 'renderer-argument-missing'
        cur=original[0]; visited={pid}
        while cur!=main_pid:
            if cur<=1 or cur in visited or len(visited)>=8:return 'renderer-lineage-mismatch'
            visited.add(cur); cur=proc_stat(cur,root)[0]
        status=load_status(proc)
        if status.get('Uid','').split()[:2]!=[str(os.getuid())]*2:return 'renderer-user-mismatch'
        if not {'NoNewPrivs','Seccomp'}<=status.keys():return 'kernel-flags-unreadable'
        if status['NoNewPrivs']!='1' or status['Seccomp']!='2':return 'required-sandbox-flags-not-observed'
        try:
            if os.readlink(proc/'exe')!=str(data/'runtime/diagnostic-hub'):return 'renderer-executable-mismatch'
        except OSError as e:
            if e.errno not in (errno.EACCES,errno.EPERM):return 'renderer-executable-unavailable'
            return 'renderer-executable-access-denied-flags-match'
        if proc_stat(pid,root)!=original or proc_stat(main_pid,root)[1]!=ticks:return 'renderer-identity-changed'
        return 'renderer-sandbox-verified' if form=='argv' else 'renderer-sandbox-verified-chromium-title'
    except PermissionError:return 'renderer-proc-access-denied'
    except (OSError,IndexError,ValueError):return 'renderer-proc-observation-unavailable'
if __name__=='__main__':
    data=Path(sys.argv[1]); result=classify(Path('/proc'),json.loads((data/'q/save.json').read_text()),int(sys.argv[2]),sys.argv[3],data)
    print('sandbox observation:',result)
    if result not in ('renderer-sandbox-verified','renderer-sandbox-verified-chromium-title'):raise SystemExit(2)
