import os, pathlib, re, stat, sys
def verify():
    env=os.environ
    for key in ('WAYLAND_DISPLAY','WAYLAND_SOCKET','XDG_CURRENT_DESKTOP','SESSION_MANAGER','ELECTRON_OZONE_PLATFORM_HINT','GDK_BACKEND','QT_QPA_PLATFORM'):
        if key in env: raise ValueError('interactive session variable present')
    work=pathlib.Path(env['HUB_TEST_WORK']).resolve(strict=True)
    if not work.is_dir() or work.stat().st_uid!=os.getuid() or stat.S_IMODE(work.stat().st_mode)!=0o700:
        raise ValueError('not a private test directory')
    runtime=pathlib.Path(env['XDG_RUNTIME_DIR']).resolve(strict=True)
    if runtime.parent!=work or stat.S_IMODE(runtime.stat().st_mode)!=0o700 or runtime.stat().st_uid!=os.getuid():
        raise ValueError('not a private runtime')
    if env['XDG_SESSION_TYPE']!='x11' or env['DBUS_SESSION_BUS_ADDRESS']!='unix:path='+str(runtime/'absent-bus') or (runtime/'absent-bus').exists():
        raise ValueError('interactive session bus refused')
    match=re.fullmatch(r':([1-9][0-9]{1,3})',env.get('DISPLAY',''))
    if not match:raise ValueError('not an approved virtual display identifier')
    sock=pathlib.Path('/tmp/.X11-unix')/('X'+match[1])
    if not stat.S_ISSOCK(sock.lstat().st_mode) or sock.stat().st_uid!=os.getuid():
        raise ValueError('virtual display socket not owned')
    auth=pathlib.Path(env['XAUTHORITY'])
    owner=auth.lstat()
    if not stat.S_ISREG(owner.st_mode) or owner.st_uid!=os.getuid() or stat.S_IMODE(owner.st_mode)&0o077:
        raise ValueError('not private X authority')
    peers=[]
    for p in pathlib.Path('/proc').iterdir():
        if not p.name.isdigit():continue
        try:
            if p.stat().st_uid!=os.getuid() or pathlib.Path(os.readlink(p/'exe')).name!='Xvfb':continue
            args=(p/'cmdline').read_bytes().split(b'\x00')
            if env['DISPLAY'].encode() in args and b'-auth' in args and args[args.index(b'-auth')+1]==str(auth).encode():
                if b'-nolisten' not in args or args[args.index(b'-nolisten')+1]!=b'tcp':raise ValueError('display TCP listener not excluded')
                peers.append(int(p.name))
        except (FileNotFoundError,PermissionError,ProcessLookupError):continue
    if len(peers)!=1:raise ValueError('could not bind to exact Xvfb process')
    return peers[0]
try:
    pid=verify()
except (ValueError,KeyError,OSError,IndexError) as e:
    print('display guard refused: '+str(e),file=sys.stderr);sys.exit(65)
if sys.argv[1:]==['--check-only']:
    print('verified owned Xvfb');sys.exit(0)
if not sys.argv[1:] or '--ozone-platform=x11' not in sys.argv[1:]:
    print('display guard refused: missing forced X11 launch',file=sys.stderr);sys.exit(65)
os.execv(sys.argv[1],sys.argv[1:])
