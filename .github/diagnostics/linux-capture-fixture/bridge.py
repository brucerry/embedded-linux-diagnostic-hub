"""Bounded pidfd bridge for a cloud test's disposable process tree."""
import json
from pathlib import Path
import os
import select
import signal
import sys
from lineage import frame
from scope import packaged_scope
import re

def chain(root_pid,target_pid,controller):
    root=frame(root_pid)
    if root.parent!=controller:
        raise ValueError("launcher is not this controller's child")
    frames=[]
    pid=target_pid
    for _ in range(12):
        f=frame(pid)
        frames.append(f)
        if f==root:
            if any(frame(x.pid)!=x for x in frames):
                raise ValueError("changing ancestry")
            return tuple(frames)
        if f.parent==controller or f.parent in {q.pid for q in frames}:
            raise ValueError("target is outside the owned launcher")
        pid=f.parent
    raise ValueError("ancestry depth exceeded")

def act(req):
    fields={"launcher","target","launcherTicks","targetTicks","boot","scope","root","asarSHA256"}
    if type(req) is not dict or set(req)!=fields or req["scope"]!="hosted-exact-hub-fixture":
        raise ValueError("wrong fixture request")
    expected=os.environ.get("HUB_FORCED_PIN_ASAR_SHA256","")
    if not re.fullmatch(r"[a-f0-9]{64}", expected) or req["asarSHA256"]!=expected:
        raise ValueError("independently pinned ASAR not supplied")
    parent=os.getppid()
    boot=lambda:Path("/proc/sys/kernel/random/boot_id").read_text().strip()
    first=chain(req["launcher"],req["target"],parent)
    if str(first[0].ticks)!=req["targetTicks"] or str(first[-1].ticks)!=req["launcherTicks"] or boot()!=req["boot"]:
        raise ValueError("incorrect start or boot witness")
    scope=packaged_scope(req["root"],req["target"])
    fd=os.pidfd_open(req["target"])
    try:
        if os.getppid()!=parent or boot()!=req["boot"] or first!=chain(req["launcher"],req["target"],parent):
            raise ValueError("identity changed")
        if packaged_scope(req["root"],req["target"]) != scope:
            raise ValueError("packaged scope changed after opening handle")
        signal.pidfd_send_signal(fd,signal.SIGKILL)
        poll=select.poll()
        poll.register(fd,select.POLLIN)
        if not any((ev&select.POLLIN)!=0 for _,ev in poll.poll(2500)):
            raise TimeoutError("owned process did not report exit")
        return {"kind":"hosted-owned-pidfd-exited","requestedSignal":"SIGKILL","exitReady":True,"qualified":False}
    finally:
        os.close(fd)

if __name__=="__main__":
    try:
        data=sys.stdin.buffer.read(2049)
        if not data or len(data)>2048:
            raise ValueError("bad request length")
        print(json.dumps(act(json.loads(data))))
    except (ValueError,OSError,TimeoutError,TypeError):
        print('{"kind":"fixture-force-refused","qualified":false}')
        raise SystemExit(1)
