"""Controller-side witness arm exchange on an inherited, guest-only endpoint."""
from contextlib import contextmanager
from pathlib import Path
import os,re,select,socket,time
from arm_guest_pidfd import arm_guest_pidfd

@contextmanager
def arm_exchange(sock,launcher_pid,challenge,deadline,*,require_uid):
    if sock.family!=socket.AF_UNIX or sock.type!=socket.SOCK_STREAM or sock.gettimeout()!=0:
        raise ValueError('not a private local stream')
    if type(launcher_pid) is not int or launcher_pid<2 or not re.fullmatch('[a-f0-9]{32}',challenge):
        raise ValueError('unexpected launcher binding')
    if type(require_uid) is not int or require_uid <= 0 or require_uid != os.getuid() or require_uid != os.geteuid():
        raise ValueError('wrong supervisor UID')
    if (Path('/proc')/str(launcher_pid)).stat().st_uid != require_uid:
        raise ValueError('wrong launcher UID')
    raw=b''
    while b'\n' not in raw:
        remaining=deadline-time.monotonic()
        if not 0<remaining<=5 or not select.select([sock],[],[],remaining)[0]:
            raise ValueError('launch identity not observed')
        data=sock.recv(129-len(raw))
        if not data:
            raise ValueError('arm request truncated' if raw else 'arm request missing')
        if len(raw)+len(data)>128:
            raise ValueError('arm request too long')
        raw+=data
    match=re.fullmatch(rb'ARM ([a-f0-9]{32}) ([1-9][0-9]{0,9}) ([1-9][0-9]{0,19})\n',raw)
    if not match or match[1].decode('ascii')!=challenge:raise ValueError('invalid arm request')
    pid=int(match[2]);start=match[3].decode('ascii')
    proc=Path('/proc')/str(pid)
    if ('PPid:'+str(launcher_pid)) not in (line.replace(' ','').replace('\t','') for line in (proc/'status').read_text().splitlines()):
        raise ValueError('reported PID is not owned by the launcher')
    with arm_guest_pidfd(pid,start,require_uid) as fd:
        if sock.send(b'ARMED\n')!=6:raise ValueError('short arm reply')
        yield pid,start,fd
