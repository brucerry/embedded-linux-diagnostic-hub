import os,runpy,subprocess,sys,time
from pathlib import Path
root,app=map(Path,sys.argv[1:])
w=runpy.run_path(str(root/'window-close.py'))
env={k:os.environ[k] for k in ('HOME','DISPLAY','XAUTHORITY','PATH','LANG')}
env.update(XDG_CONFIG_HOME=str(root/'config'),XDG_DATA_HOME=str(root/'data'),XDG_CACHE_HOME=str(root/'cache'),TMPDIR='/tmp',FUSERMOUNT_PROG='/usr/bin/fusermount3')
def mounts():
 return {Path(l.split()[4]) for l in Path('/proc/self/mountinfo').read_text().splitlines() if l.split()[4].startswith('/tmp/.mount_') and ' - fuse.' in l and 'ro' in l.split()[5].split(',')}
assert not mounts()
with (root/'app-output.txt').open('wb') as log:
 c=subprocess.Popen([str(app)],env=env,stdout=log,stderr=log,stdin=subprocess.DEVNULL)
 try:
  obs={'unique_fuse_seen':False,'exact_mounted_pid_seen':False,'owned_window_close_requested':False}
  deadline=time.monotonic()+10
  while time.monotonic()<deadline:
   assert c.poll() is None, f'launcher exited before window: {c.returncode}'
   active=mounts()
   if len(active)==1:
    obs['unique_fuse_seen']=True
    m,=active
    for p in Path('/proc').iterdir():
     if not p.name.isdecimal(): continue
     try: exe=(p/'exe').readlink()
     except OSError: continue
     if exe.parent!=m: continue
     obs['exact_mounted_pid_seen']=True
     try: w['request_close'](int(p.name),exe)
     except (AssertionError,OSError,RuntimeError): continue
     obs['owned_window_close_requested']=True
     assert c.wait(timeout=6)==0
     limit=time.monotonic()+3
     while mounts() and time.monotonic()<limit: time.sleep(.05)
     assert not mounts(),'FUSE mount remained after ordinary close'
     print('PASS: verified FUSE mount, one mapped owned window, normal close, launcher exit 0, automatic unmount')
     sys.exit(0)
   time.sleep(.075)
  print('linux-standalone-launch-admission '+repr(obs),flush=True)
  raise RuntimeError('No exact mounted application window available')
 finally:
  if c.poll() is None:
   c.kill();c.wait(timeout=2)
