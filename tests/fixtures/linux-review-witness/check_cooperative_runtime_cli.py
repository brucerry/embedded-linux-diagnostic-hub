"""Static preflight of the collected Debian guest runtime; does not boot it."""
import re

ROOT='usr/lib/python3.13/'
STDLIB=('pty.py','socket.py','subprocess.py','concurrent/futures/thread.py')
DYNAMIC=('_socket','_posixsubprocess','select','fcntl','termios')
FILES=('usr/bin/python3.13','usr/bin/Xvfb','usr/bin/xauth','usr/bin/xkbcomp','bin/busybox','lib64/ld-linux-x86-64.so.2')
def check_runtime(manifest):
    files=manifest.get('files',{})
    if manifest.get('schemaVersion')!=1 or not isinstance(files,dict) or not 1<=len(files)<=1600:
        raise ValueError('guest runtime manifest scope')
    required=list(FILES)+[ROOT+p for p in STDLIB]
    for name in DYNAMIC:
        pattern=ROOT+'lib-dynload/'+name+r'\.cpython-313t?-x86_64-linux-gnu\.so'
        paths=[p for p in files if re.fullmatch(pattern,p)]
        if len(paths)!=1:
            raise ValueError('required Python runtime extension missing or ambiguous: '+name)
        required+=paths
    for p in required:
        metadata=files.get(p)
        if not isinstance(metadata,dict) or type(metadata.get('bytes')) is not int or metadata['bytes']<=0 or not isinstance(metadata.get('sha256'),str) or not re.fullmatch('[0-9a-f]{64}',metadata['sha256']):
            raise ValueError('missing or invalid guest runtime file identity: '+p)
    return len(required)

if __name__=='__main__':
    import json
    import sys
    from pathlib import Path
    if len(sys.argv)!=2:
        raise SystemExit('one runtime manifest required')
    path=Path(sys.argv[1])
    if path.is_symlink() or not path.is_file() or not 0<path.stat().st_size<=1024*1024:
        raise SystemExit('invalid runtime manifest file')
    print('COOPERATIVE_RUNTIME_REQUIREMENTS',check_runtime(json.loads(path.read_bytes())))
