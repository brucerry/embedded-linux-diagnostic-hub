import json, os, secrets, socket, subprocess, time
from pathlib import Path
import sys
sys.path.insert(0, '/work')
from x11_delete import select, request_delete

def phase(name):
    Path('/work/phase.txt').write_text(name+'\n')
phase('namespace-entered')
assert os.getuid() != 0
assert os.readlink('/proc/self/ns/net') != os.environ['HOST_NETNS']
ifs = [x.partition(':')[0].strip() for x in Path('/proc/net/dev').read_text().splitlines() if ':' in x]
assert ifs == ['lo'] and len(Path('/proc/net/route').read_text().splitlines()) == 1
with socket.socket() as probe:
    probe.settimeout(.5)
    # Reserved documentation address: kernel must refuse before sending anything.
    assert probe.connect_ex(('192.0.2.1',443)) == 101

phase('network-verified')
display=':91'
Path('/tmp/.X11-unix').mkdir(mode=0o1777)
auth='/work/xauth'
Path(auth).touch(mode=0o600,exist_ok=False)
Path('/work/anonymous').touch(mode=0o600,exist_ok=False)
env={'PATH':'/usr/bin:/bin','HOME':'/work','DISPLAY':display,'XAUTHORITY':auth,
     'LANG':'C.UTF-8','TMPDIR':'/tmp'}
subprocess.run(['/usr/bin/xauth','-f',auth,'add',display,'.',secrets.token_hex(16)],
               env=env,check=True,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=3)
phase('display-auth-file')
with open('/work/xvfb.out','xb') as output:
    server=subprocess.Popen(['/runtime/Xvfb',display,'-screen','0','1024x768x24','-nolisten','tcp','-auth',auth],
                            env=env,stdin=subprocess.DEVNULL,stdout=output,stderr=output)
    try:
        phase('display-started')
        def check(env):
            return subprocess.run(['/usr/bin/xdpyinfo'],env=env,capture_output=True,timeout=3)
        # Socket creation can precede X11 readiness. Require a successful authenticated
        # query within the old startup budget, not merely a socket pathname.
        end=time.monotonic()+5
        while time.monotonic()<end:
            assert server.poll() is None, 'private display exited'
            if Path('/tmp/.X11-unix/X91').is_socket():
                phase('display-socket')
                good=check(env)
                if good.returncode==0 and b'1024x768' in good.stdout:
                    break
            time.sleep(.04)
        else:raise RuntimeError('authenticated private display not ready')
        phase('display-authenticated')
        bad=check({**env,'XAUTHORITY':'/work/anonymous'})
        assert bad.returncode!=0 and not bad.stdout
        for table in ('tcp','tcp6'):
            rows=Path('/proc/net',table).read_text().splitlines()[1:]
            assert not any(row.split()[1].endswith(':17CB') and row.split()[3]=='0A' for row in rows)
        phase('display-verified')
        with open('/work/update-driver.out','xb') as o, open('/work/update-driver.err','xb') as e:
            subprocess.run(['/fixture/node','/work/update.cjs'],env={**env,'DBUS_SESSION_BUS_ADDRESS':'unix:path=/work/no-host-bus'},stdin=subprocess.DEVNULL,stdout=o,stderr=e,check=True,timeout=72)
        import hashlib
        app_result=json.loads(Path('/work/update-proof.json').read_text())
        assert not list(Path('/tmp').glob('appimage_extracted_*')), 'extraction remained after update and close'
        app_result['bothExtractionsRemoved']=True
        (Path('/work')/'app-result.json').write_text(json.dumps(app_result)+'\n')
        (Path('/work')/'display-tested').write_text('ok\n')
        assert server.poll() is None
        phase('cleanup-verified')
    finally:
        if server.poll() is None: server.terminate()
        assert server.wait(timeout=5)==0
assert not Path('/proc',str(server.pid)).exists()
phase('display-closed')
print(json.dumps({'kind':'inert_linux_private_x11_network_control','private_display':True,
                  'authenticated_client_passed':True,'anonymous_refused':True,'x11_tcp_refused':True,
                  'private_network_without_route':True,'normal_server_exit':True,'diagnostic_app_check_complete':True,'installer_executed':False,
                  'releaseAcceptance':False}))
