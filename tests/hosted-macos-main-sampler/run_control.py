"""Own and sample one inert control process only."""
import json
import os
import selectors
import subprocess
from pathlib import Path
import sys
from sample_stage import observe,classify

def gate():
    return subprocess.check_output(("/usr/sbin/spctl","--status"),stderr=subprocess.STDOUT,timeout=4).decode().strip()

def identity(pid):
    r=subprocess.run(("/bin/ps","-p",str(pid),"-o","lstart=","-o","comm="),
                    capture_output=True,timeout=4,check=False)
    return r.stdout.decode().strip() if r.returncode==0 and 0<len(r.stdout)<4096 else None

def check_native_shape(raw):
    baseline=classify(raw)
    if baseline.get("status")!="main-thread-sample":
        return baseline
    variants=[
        (raw.replace(b"com.apple.main-thread",b"private-rewritten-label"),"main-thread-label-not-observed"),
        (raw.replace(b"(in ",b"[in "), "main-thread-frames-unrecognized"),
        (raw.replace(b"Thread_",b"PrivateHeading_"), "thread-headings-unrecognized"),
    ]
    outcomes=[classify(data).get("status") for data,_ in variants]
    if outcomes!=[want for _,want in variants]:
        return {"status":"native-shape-distinction-unverified"}
    return {**baseline,"nativeShapeControls":3}


def main():
    exe=Path(sys.argv[1])
    root=Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    if not(exe.is_absolute() and exe.resolve(strict=True)==exe and exe.parent.parent==root and
           exe.name=="hub-sampler-control" and gate()=="assessments enabled"):
        raise SystemExit("control-admission")
    with subprocess.Popen((str(exe),),stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                          env={k:os.environ[k] for k in ("PATH","HOME","TMPDIR") if k in os.environ}) as child:
        try:
            with selectors.DefaultSelector() as poller:
                poller.register(child.stdout,selectors.EVENT_READ)
                if not poller.select(timeout=4) or child.stdout.readline(16)!=b"ready\n":
                    raise SystemExit("control-not-ready")
            born=identity(child.pid)
            if not born or len(born.split(None,5))!=6 or born.split(None,5)[5]!=str(exe):
                raise SystemExit("control-identity")
            receipt=observe(child.pid,born,exe.parent,identity=identity,read_gate=gate,classifier=check_native_shape)
        finally:
            if child.poll() is None:
                child.terminate()
            try:child.wait(timeout=3)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait(timeout=3)
    result={**receipt,"kind":"hosted-main-sampler-control","hubOpened":False,
            "gatekeeperUnchanged":gate()=="assessments enabled","controlExited":child.poll() is not None}
    print("::notice title=Mac native main-thread sampler control::"+json.dumps(result,sort_keys=True))
    if result["status"]!="main-thread-sample" or "run-loop" not in result.get("classes",[]) or result.get("nativeShapeControls")!=3 or not result["gatekeeperUnchanged"] or not result["controlExited"]:
        raise SystemExit("control-main-thread-not-verified")

if __name__=="__main__":
    main()
