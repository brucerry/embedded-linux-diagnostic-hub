"""Exercise Darwin libproc on a private app-shaped fixture, not Hub."""
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
import time

EXE_SOURCE = r"""
#include <errno.h>
#include <unistd.h>
int main(void) {
    char c;
    ssize_t n;
    do { n=read(STDIN_FILENO,&c,1); } while(n<0 && errno==EINTR);
    return n == 0 ? 0 : 1;
}
"""


def run():
    arch = sys.argv[1]
    if sys.platform != "darwin" or platform.machine() != arch or os.getuid() == 0:
        raise ValueError("requires exact native standard hosted Darwin lane")
    if (os.environ.get("RUNNER_ENVIRONMENT"),os.environ.get("GITHUB_ACTIONS")) != ("github-hosted","true"):
        raise ValueError("refuse outside disposable hosted test")
    path = Path(__file__).resolve().parent
    with tempfile.TemporaryDirectory(prefix="hub-native-witness-",dir=Path(os.environ["RUNNER_TEMP"]).resolve()) as tmp:
        root = Path(tmp).resolve()
        observer = root/"observe"
        subprocess.run(["/usr/bin/clang","-std=c11","-Wall","-Wextra","-Werror",str(path/"proc_observer.c"),"-o",str(observer)], check=True, timeout=30)
        bundle = root/"Diagnostic Hub.app"
        fake_app = bundle/"Contents/MacOS/Diagnostic Hub"
        fake_app.parent.mkdir(parents=True)
        fixture = root/"fixture.c"
        fixture.write_text(EXE_SOURCE)
        subprocess.run(["/usr/bin/clang","-std=c11","-Wall","-Wextra","-Werror",str(fixture),"-o",str(fake_app)],check=True,timeout=30)
        def snapshot():
            cp=subprocess.run([str(observer),str(bundle)],check=True,timeout=4,capture_output=True)
            if cp.stderr or len(cp.stdout)>32768:
                raise ValueError("process witness output not bounded")
            data=json.loads(cp.stdout)
            if (data["enumerationComplete"] is not True or data["ambiguousOwnedIdentity"] is not False):
                raise ValueError("process enumeration not conclusive")
            return data["rows"]
        if snapshot():
            raise ValueError("fixture already running")
        with subprocess.Popen([str(fake_app)],stdin=subprocess.PIPE) as child:
            opened=snapshot()
            if (len(opened)!=1 or opened[0]["pid"]!=child.pid or opened[0]["image"]!=str(fake_app)
                    or type(opened[0]["birthUsec"]) is not int or opened[0]["birthUsec"]<=0):
                raise ValueError("could not identify exact child")
            if snapshot()!=opened:
                raise ValueError("same fixture did not retain its birth identity")
            child.communicate(timeout=5)
            if child.returncode != 0:
                raise ValueError("fixture did not exit naturally")
        for _ in range(4):
            if snapshot():
                raise ValueError("fixture still present after natural retirement")
            time.sleep(.3)
    print("::notice title=Native Darwin process witness::"+json.dumps({
        "arch":arch,"fixtureObserved":True,"stableBirth":True,"normalExit":True,
        "hubExecuted":False,"gatekeeperQualified":False,"releaseAcceptance":False
    },separators=(",",":")))


if __name__=="__main__":
    run()
