
import json, os, pathlib, re, socket, subprocess, sys
if sys.argv[1:]==['check-only-interface']:
    assert {name for _,name in socket.if_nameindex()}=={'lo'}, 'unexpected network namespace interfaces'
    raise SystemExit(0)

target, arm, stage=sys.argv[1:]
assert arm in ('down','up') and os.getuid()!=0 and os.geteuid()==os.getuid()
s=pathlib.Path(stage); root=s/arm
nod=s/'node-v24.22.2-linux-x64/bin/node'
electron=s/'electron/electron'
assert {name for _,name in socket.if_nameindex()}=={'lo'}, 'unexpected network namespace interfaces'
node=subprocess.run([nod,'--inspect=127.0.0.1:0','-e',''],capture_output=True,encoding='utf-8',timeout=5)
def describe(result):
 log=result.stdout+'\n'+result.stderr
 return dict(code=result.returncode,nodeDebugger=bool(re.search(r'^Debugger listening on ws://127\.0\.0\.1:',log,re.M)),chromeDebugger=bool(re.search(r'^DevTools listening on ws://127\.0\.0\.1:',log,re.M)),window='PRIVATE_SANDBOXED_WINDOW_VISIBILITY_OK' in log,sandboxHint=bool(re.search(r'no usable sandbox|SUID sandbox helper|failed to move to new namespace|namespace sandbox|apparmor',log,re.I)),bindHint=bool(re.search(r'cannot assign requested address|starting inspector.*failed|address not available',log,re.I)),displayHint=bool(re.search(r'missing x server|unable to open x display|failed to connect to the bus',log,re.I)))
try:
 app=subprocess.run(['/usr/bin/timeout','-k','2s','16s',electron,'--inspect=127.0.0.1:0','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',target,'--user-data-dir='+str(root/'profile')],capture_output=True,encoding='utf-8',errors='replace',timeout=20)
 data=describe(app)
except subprocess.TimeoutExpired:
 data={'watchdogTimeout':True}
n=describe(node)
print(json.dumps({'arm':arm,'onlyInterface':'lo','node':n,'electron':data},sort_keys=True))
assert n['nodeDebugger']==(arm=='up'), 'loopback control did not distinguish debugger bind'
if arm=='up':
 assert data.get('nodeDebugger') and data.get('chromeDebugger') and data.get('window') and data.get('code')==0, 'isolated Electron startup remains unverified'
