"""Read-only OS witness for a supervisor-owned foreground child."""
from pathlib import Path
import os,subprocess,time

def start_ticks(pid):
    if type(pid) is not int or pid<2:raise ValueError('invalid PID')
    text=(Path('/proc')/str(pid)/'stat').read_text()
    fields=text.rsplit(') ',1)[1].split()
    if len(fields)<20 or not fields[19].isdigit():raise ValueError('missing process identity')
    return fields[19]

def os_exit(child,challenge,start,tracked,deadline):
    if type(child) is not subprocess.Popen or child.pid<2 or child.returncode is not None:
        raise ValueError('not an active supervisor-owned child')
    if start_ticks(child.pid)!=start:raise ValueError('parent process identity changed')
    if type(tracked) is not dict or len(tracked)>128 or child.pid in tracked:
        raise ValueError('invalid owned descendant snapshot')
    remaining=deadline-time.monotonic()
    if not 0<remaining<=30:raise ValueError('invalid supervisor deadline')
    code=child.wait(timeout=remaining)
    if code!=0:raise ValueError('child did not exit normally')
    for p,identity in tracked.items():
        try: current=start_ticks(p)
        except FileNotFoundError: continue
        if current==identity:raise ValueError('tracked descendant still present')
    return dict(stage='process-exit',producer='os-supervisor',challenge=challenge,pid=child.pid,
                startTicks=start,tick=str(time.monotonic_ns()),exitCode=0,descendantsRemaining=0,
                independentlyReaped=True)
