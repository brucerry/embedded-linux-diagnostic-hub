"""Small real Unix-socket control for hosted preflight, not VM evidence."""
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from boot_shutdown import verify_qmp
from private_qmp import observe

def peer(path):
    import socket
    from boot_shutdown import CAPABILITIES
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as server:
        server.bind(path)
        server.listen(1)
        server.settimeout(3)
        client,_=server.accept()
        with client:
            client.settimeout(3)
            client.sendall(b'{"QMP":{"version":{},"capabilities":[]}}\r\n')
            with client.makefile('rb') as inp:
                if inp.readline(512)!=CAPABILITIES:
                    raise ValueError("unexpected control exchange")
            client.sendall(b'{"return":{},"id":"hub-observer"}\r\n'
                           b'{"event":"SHUTDOWN","data":{"guest":true,"reason":"guest-shutdown"}}\r\n')

def check():
    with tempfile.TemporaryDirectory(prefix='qmp-control-',dir='/work') as root:
        path=str(Path(root)/'qmp.sock')
        argv=[sys.executable,'-BEs',__file__,'--peer',path]
        with subprocess.Popen(argv,stdin=subprocess.DEVNULL) as p:
            try:
                frames=observe(path,p.pid,deadline=time.monotonic()+4)
                verify_qmp(frames,p.wait(timeout=1))
            finally:
                if p.poll() is None:
                    p.kill();p.wait(timeout=2)
    print('QMP_LOCAL_SOCKET_CONTROL_ONLY',flush=True)

if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='--peer':
        peer(sys.argv[2])
    elif len(sys.argv)==1:
        check()
    else:
        raise ValueError("invalid control invocation")
