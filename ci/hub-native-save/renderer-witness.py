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
        path_args=(proc/'cmdline').read_bytes().split(b'\0')
        if b'--type=renderer' not in path_args:return 'renderer-argument-missing'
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
        return 'renderer-sandbox-verified'
    except PermissionError:return 'renderer-proc-access-denied'
    except (OSError,IndexError,ValueError):return 'renderer-proc-observation-unavailable'
if __name__=='__main__':
    data=Path(sys.argv[1]); result=classify(Path('/proc'),json.loads((data/'q/save.json').read_text()),int(sys.argv[2]),sys.argv[3],data)
    print('sandbox observation:',result)
    if result!='renderer-sandbox-verified':raise SystemExit(2)
