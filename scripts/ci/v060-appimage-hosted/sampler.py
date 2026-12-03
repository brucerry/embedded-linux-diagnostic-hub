"""Diagnostic only: one process identity and Linux RSS/high-water sample."""
import json,pathlib,re,sys
def started(pid, root):
    row=(root/str(pid)/'stat').read_bytes()
    assert len(row)<=4096 and row.startswith(str(pid).encode()+b' (')
    return row.rsplit(b') ',1)[1].split()[19].decode('ascii')
def sample(pid, tick, root=pathlib.Path('/proc')):
    assert type(pid) is int and pid>1 and re.fullmatch('[0-9]+',tick)
    assert started(pid,root)==tick, 'process replaced'
    with (root/str(pid)/'status').open('rb') as f: raw=f.read(32769)
    assert 0<len(raw)<=32768, 'status exceeds limit'
    vals={}
    for k in (b'VmRSS',b'VmHWM'):
        (n,)=re.findall(rb'^'+k+rb':[ \t]+([0-9]+) kB$',raw,re.M)
        vals[k.decode('ascii')]=int(n)*1024
    assert 0<vals['VmRSS']<=vals['VmHWM']<=2**63-1, 'invalid memory counters'
    assert started(pid,root)==tick, 'process replaced'
    return vals
if __name__=='__main__':
    pid=int(sys.argv[1]); tick=sys.argv[2]; print(json.dumps(dict(startTick=tick if tick!='capture' else (tick:=started(pid,pathlib.Path('/proc'))),**sample(pid,tick))))
