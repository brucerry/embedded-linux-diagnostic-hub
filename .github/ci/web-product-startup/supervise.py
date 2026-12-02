import hashlib, json, os, pathlib, socket, subprocess, time
import sys
sys.path.insert(0, "/fixture")
from linux_observer import observe, renderer_sample
from renderer_proof import verify
from web_host import serve
from memory_sample import census, sample, validate

PIN = "ded93a9c9a53a1ae040f08124badcca95c938e9d5015ff340c3b5538c41bf39e"

def bounded(name):
    with pathlib.Path('/tmp',name).open('rb') as stream:
        raw=stream.read(8193)
    assert 0 < len(raw) <= 8192
    return json.loads(raw)

assert os.getuid()!=0 and os.getpid()==1
assert socket.if_nameindex()==[(1,"lo")]
for family in ("-4","-6"):
    assert json.loads(subprocess.check_output(["/usr/bin/ip","-j",family,"route","show","table","main"],timeout=2))==[]
group=pathlib.Path('/proc/self/cgroup').read_text().splitlines()[0][3:]
# Baseline from the same wrapper before spawning any browser.
fields=dict(line.split(":",1) for line in pathlib.Path('/proc/self/status').read_text().splitlines() if ':' in line)
assert int(fields['CapEff'],16)==0
baseline=int(fields['Seccomp_filters'])
http, thread, served, archive_sha=serve()
cont=subprocess.Popen(['/node','/fixture/driver.mjs',f'http://127.0.0.1:{http.server_port}/index.html'])
deadline=time.monotonic()+8
while not pathlib.Path('/tmp/ready.json').is_file():
    assert cont.poll() is None and time.monotonic()<deadline, "browser readiness not observed"
    time.sleep(.03)
r=bounded('ready.json')
browser, parent, flags=observe(r['pid'],group,True,PIN)
assert parent==cont.pid and browser['filters']>=baseline
pre=renderer_sample(r['rendererPids'],r['pid'],group)
memory_before=sample(browser,pre,group,cont.pid)
time.sleep(.12)
post=renderer_sample(r['rendererPids'],r['pid'],group)
memory=[memory_before,sample(browser,post,group,cont.pid)]
validate(memory,len(pre))
whole=census(browser,post,group,cont.pid)
assert all(p['filters']>baseline for p in pre)
assert observe(r['pid'],group)[0]==browser
with pathlib.Path('/tmp/close').open('x') as target:
    target.write('close\n')
assert cont.wait(timeout=8)==0
http.shutdown()
http.server_close()
thread.join(timeout=2)
assert not thread.is_alive()
assert '/index.html' in served and any(p.startswith('/assets/index-') and p.endswith('.js') for p in served)
assert any(p.startswith('/assets/index-') and p.endswith('.css') for p in served)
e=bounded('exit.json')
deadline=time.monotonic()+2
while True:
    try:
        pid,_=os.waitpid(-1,os.WNOHANG)
    except ChildProcessError:
        break
    assert time.monotonic()<deadline, "owned processes did not retire"
    if pid==0:
        time.sleep(.025)
assert sorted(p.name for p in pathlib.Path('/proc').iterdir() if p.name.isascii() and p.name.isdigit())==['1']
result=verify(dict(browserSHA256=PIN,launchFlags=flags,browser=browser,renderersBefore=pre,renderersAfter=post,retirement=dict(browserPid=e['pid'],browserStart=browser['start'],exitCode=e['code'],signal=e['signal'],scopeEmpty=True)),PIN)
owned = [[role,p["pid"],p["start"]] for role,p in whole]
identity_digest = hashlib.sha256(json.dumps(owned,separators=(",",":")).encode()).hexdigest()
result.update(processIdentitySHA256=identity_digest, controlFilters=baseline,browserFilters=browser['filters'],rendererFilters=[p['filters'] for p in pre],observedRenderers=len(pre),wholeNamespaceEmpty=True, archiveSHA256=archive_sha, servedPaths=sorted(set(served)), productStartupObserved=True, environmentBound=False, memoryScope="complete-owned-browser-descendant-census", memorySamples=memory)
print(json.dumps(result,sort_keys=True))
