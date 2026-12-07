"""Native capture calibration against a child created by this CI step."""
import hashlib
import json
import os
from pathlib import Path
import re
import select
import subprocess
import sys
from sample_stage import observe, SYMBOLS

def main(binary):
    if not binary.is_absolute() or binary.resolve(strict=True) != binary or binary.name != "hub-sample-control":
        return {"status":"control-path-unverified"}
    expected = hashlib.sha256(binary.read_bytes()).digest()
    def gate():
        return subprocess.check_output(("/usr/sbin/spctl","--status"), timeout=4).decode().strip()
    with subprocess.Popen((str(binary),),stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as child:
        try:
            if not select.select([child.stdout],[],[],4)[0] or not child.stdout.readline(32)==b"control-ready\n":
                return {"status":"positive-control-not-ready"}
            def identity(pid):
                if pid != child.pid or child.poll() is not None:
                    return None
                row = subprocess.check_output(("/bin/ps","-p",str(pid),"-o","comm="),timeout=4).decode().strip()
                if row != str(binary) or hashlib.sha256(binary.read_bytes()).digest() != expected:
                    return None
                return "owned-child" if child.poll() is None else None
            SYMBOLS["calibration-marker"] = re.compile(r"^(?:_)?hubSampleCalibrationMarker\b")
            result = observe(child.pid,"owned-child",binary.parent,identity=identity,read_gate=gate)
            return {"status":result["status"], "markerObserved":"calibration-marker" in result.get("classes",[])}
        finally:
            if child.poll() is None:
                child.terminate()
                try: child.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait(timeout=3)

if __name__=="__main__":
    try:
        result=main(Path(sys.argv[1]))
    except (OSError,ValueError,subprocess.SubprocessError):
        result={"status":"calibration-unavailable"}
    print("::notice title=Owned sample calibration::"+json.dumps(result,sort_keys=True),flush=True)
    raise SystemExit(0 if result=={"status":"main-thread-sample","markerObserved":True} else 1)
