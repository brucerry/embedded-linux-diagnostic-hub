"""Arm a passive observer before asking Finder to open a verified disposable app."""
import json
import select
import subprocess

SCRIPT='''on run argv
    set testApp to POSIX file (item 1 of argv) as alias
    tell application "Finder" to open testApp
end run'''

def observe_finder(witness, app, *, popen=subprocess.Popen, run=subprocess.run,
                   ready=lambda f: bool(select.select([f],[],[],5)[0])):
    command=(str(witness),"--control-observe-finder",str(app))
    with popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0) as reader:
        try:
            if not (ready(reader.stdout) and reader.stdout.read(6)==b"READY\n"):
                raise ValueError("finder-observer-not-ready")
            try:
                request=run(("/usr/bin/osascript","-e",SCRIPT,str(app)),
                    timeout=8, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                dispatched=request.returncode==0
            except (OSError,subprocess.TimeoutExpired):
                # Finder may already have handled the event; keep observing for cleanup.
                dispatched=False
            output,_=reader.communicate(timeout=40)
            if reader.returncode!=0 or not 1<=len(output)<=8192:
                raise ValueError("finder-observer-response")
            row=json.loads(output)
            if type(row) is not dict or type(row.get("outcome")) is not str:
                raise ValueError("finder-observer-response")
            return row,dispatched
        finally:
            if reader.poll() is None:
                reader.kill()
                reader.wait(timeout=5)
