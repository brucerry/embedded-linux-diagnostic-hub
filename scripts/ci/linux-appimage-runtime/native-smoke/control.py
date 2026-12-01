import json, os, secrets, socket, subprocess, time
from pathlib import Path
import sys
sys.path.insert(0, '/work')
from x11_delete import select, request_delete

def mark(phase):
    target = Path('/work/native-phase.txt')
    temp = target.with_suffix('.pending')
    temp.write_text(phase+'\n')
    temp.replace(target)

mark('sandbox-entered')
assert os.getuid() != 0
assert os.readlink('/proc/self/ns/net') != os.environ['HOST_NETNS']
ifs = [x.partition(':')[0].strip() for x in Path('/proc/net/dev').read_text().splitlines() if ':' in x]
assert ifs == ['lo'] and len(Path('/proc/net/route').read_text().splitlines()) == 1
with socket.socket() as probe:
    probe.settimeout(.5)
    # Reserved documentation address: kernel must refuse before sending anything.
    assert probe.connect_ex(('192.0.2.1',443)) == 101

mark('network-isolated')
display=':91'
Path('/tmp/.X11-unix').mkdir(mode=0o1777)
auth='/work/xauth'
Path(auth).touch(mode=0o600,exist_ok=False)
Path('/work/anonymous').touch(mode=0o600,exist_ok=False)
env={'PATH':'/usr/bin:/bin','HOME':'/work','DISPLAY':display,'XAUTHORITY':auth,
     'LANG':'C.UTF-8','TMPDIR':'/tmp'}
subprocess.run(['/usr/bin/xauth','-f',auth,'add',display,'.',secrets.token_hex(16)],
               env=env,check=True,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=3)
with open('/work/xvfb.out','xb') as output:
    server=subprocess.Popen(['/runtime/Xvfb',display,'-screen','0','1024x768x24','-nolisten','tcp','-auth',auth],
                            env=env,stdin=subprocess.DEVNULL,stdout=output,stderr=output)
    try:
        end=time.monotonic()+5
        while time.monotonic()<end:
            assert server.poll() is None
            if Path('/tmp/.X11-unix/X91').exists(): break
            time.sleep(.04)
        else:raise RuntimeError('no working private socket')
        def check(env):
            return subprocess.run(['/usr/bin/xdpyinfo'],env=env,capture_output=True,timeout=3)
        good=check(env)
        assert good.returncode==0 and b'1024x768' in good.stdout
        bad=check({**env,'XAUTHORITY':'/work/anonymous'})
        assert bad.returncode!=0 and not bad.stdout
        for table in ('tcp','tcp6'):
            rows=Path('/proc/net',table).read_text().splitlines()[1:]
            assert not any(row.split()[1].endswith(':17CB') and row.split()[3]=='0A' for row in rows)
        mark('display-authenticated')
        from app_smoke import observe_app
        app_result=observe_app(env,mark)
        (Path('/work')/'app-result.json').write_text(json.dumps(app_result)+'\n')
        (Path('/work')/'display-tested').write_text('ok\n')
        assert server.poll() is None
    finally:
        if server.poll() is None: server.terminate()
        assert server.wait(timeout=5)==0
assert not Path('/proc',str(server.pid)).exists()
mark('display-closed')
print(json.dumps({'kind':'inert_linux_private_x11_network_control','private_display':True,
                  'authenticated_client_passed':True,'anonymous_refused':True,'x11_tcp_refused':True,
                  'private_network_without_route':True,'normal_server_exit':True,'diagnostic_app_check_complete':True,'installer_executed':False,
                  'releaseAcceptance':False}))
