import json, os, pathlib, socket, subprocess
p=pathlib.Path('/proc/self')
uid=os.getuid()
assert uid != 0, 'unexpected root identity'
outer={k:(p/'ns'/k).readlink().name for k in ('user','net','ipc','pid')}
assert [name for _,name in socket.if_nameindex()]==['lo'], 'not a loopback-only network namespace'
for family in ("-4", "-6"):
    routes=subprocess.check_output(["/usr/sbin/ip","-j",family,"route","show","table","main"], text=True, timeout=2)
    assert json.loads(routes)==[], "unexpected route"
a=subprocess.run(['/usr/bin/unshare','--user','--map-current-user','--pid','--fork',
                  '/usr/bin/python3','-I','-B','-c',
                  'import json,os; print(json.dumps([os.getuid(),os.readlink("/proc/self/ns/user"),os.readlink("/proc/self/ns/pid")]))'],
                 text=True,capture_output=True,timeout=4)
if a.returncode: raise SystemExit(a.stderr.strip())
nested_uid,user,pid=json.loads(a.stdout)
assert nested_uid==uid and user!=outer['user'] and pid!=outer['pid'], 'nested namespace isolation failed'
print(json.dumps({'nonRoot':True,'loopbackOnly':True,'nestedUserAndPidNamespaces':True,'productionSandboxVerified':False,'browserExecuted':False}))
