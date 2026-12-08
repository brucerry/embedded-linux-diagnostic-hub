"""Linux-only gate for the private Save diagnostic, before run and after clean close."""
import ctypes, hashlib, json, os, pathlib, stat, subprocess, sys, time

PIN="fadc77b205667d61fe5f4ec372a52c2c078142a72b86a4fdc3f75fc39441f6d1"
root=pathlib.Path(__file__).resolve().parent
evidence=pathlib.Path(sys.argv[1])
node=pathlib.Path(sys.argv[2])
def private(path):
 info=path.lstat()
 assert path.is_absolute() and path.resolve(strict=True)==path
 assert stat.S_ISDIR(info.st_mode) and info.st_uid==os.getuid() and stat.S_IMODE(info.st_mode)==0o700
private(evidence)
assert not list(evidence.iterdir()) and pathlib.Path.cwd()==root
assert not {'DIAGNOSTIC_HUB_SETUP_READBACK','DIAGNOSTIC_HUB_SETUP_QUIT'} & os.environ.keys()
raw=(root/'identity.json').read_bytes()
assert hashlib.sha256(raw).hexdigest()==PIN
for rel,wanted in json.loads(raw)['files'].items():
 path=root/rel
 assert path.resolve(strict=True)==path and path.is_file()
 assert hashlib.sha256(path.read_bytes()).hexdigest()==wanted,rel
assert node.is_absolute() and subprocess.check_output([node,'--version']).strip()==b'v24.22.2'
assert hashlib.sha256(node.read_bytes()).hexdigest()=='904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52'
assert len(list(pathlib.Path('/proc/self/task').iterdir()))==1
try:
 os.waitid(os.P_ALL,0,os.WEXITED|os.WNOHANG|os.WNOWAIT)
except ChildProcessError: pass
else: raise RuntimeError("unrelated child in witness")
libc=ctypes.CDLL(None,use_errno=True)
if libc.prctl(36,1,0,0,0)!=0: raise OSError(ctypes.get_errno(),"cannot become a child subreaper")
child=subprocess.Popen([node,'--import',str(root/'node_modules/tsx/dist/loader.mjs'),str(root/'tests/memory-product-native-save-standalone.mts')],stdin=subprocess.DEVNULL,close_fds=True,env={**os.environ,'HUB_PRODUCT_EVIDENCE':str(evidence)})
assert child.wait(timeout=180)==0
deadline=time.monotonic()+8
leftover=False
while True:
 try: pid,_=os.waitpid(-1,os.WNOHANG)
 except ChildProcessError: break
 leftover=True
 if not pid:
  if time.monotonic()>=deadline: raise RuntimeError("live descendant remains")
  time.sleep(.02)
assert not leftover,"child outlived controller"
profile=evidence/'profile'
assert profile.resolve(strict=True)==profile and profile.is_dir() and profile.stat().st_uid==os.getuid()
for name in ('SingletonLock','SingletonSocket','SingletonCookie'):
 assert not os.path.lexists(profile/name),'profile singleton entry remains: '+name
timeline=(evidence/'timeline.jsonl').read_text().splitlines()
assert [json.loads(line)['stage'] for line in timeline][-2:]==['native-save-refused-and-recovered','native-save-diagnostic-complete'] or (json.loads(timeline[-1])['stage']=='native-save-diagnostic-complete' and sum(json.loads(l)['stage']=='native-save-refused-and-recovered' for l in timeline)==1)
print('NATIVE_SAVE_DIAGNOSTIC_AND_OWNED_PROCESS_EXIT_VERIFIED')
