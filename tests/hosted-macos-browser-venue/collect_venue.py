"""Hosted macOS inert download collector; never launch a Hub binary."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import platform
import plistlib
import pwd
import re
import socket
import stat
import subprocess
import tempfile
import time

from check_venue import BROWSER, NAME, PAGE, SOURCE, verify

ELEMENT = "element-6066-11e4-a52e-4f735466cecf"

def guard(ok, code):
    if not ok:
        raise ValueError(code)

def output(*argv):
    return subprocess.run(argv, check=True, capture_output=True, timeout=8).stdout

def wd(port, method, path, data=None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=15)
    try:
        conn.request(method, path, json.dumps(data) if data is not None else None,
                     {"Content-Type": "application/json;charset=UTF-8"})
        resp = conn.getresponse()
        blob = resp.read(131073)
        guard(len(blob) <= 131072 and resp.status == 200, "webdriver-response")
        value = json.loads(blob)["value"]
        return value
    finally:
        conn.close()

def wait_for(callback, secs, message):
    limit=time.monotonic()+secs
    while time.monotonic()<limit:
        val=callback()
        if val:
            return val
        time.sleep(.2)
    raise ValueError(message)

def executable(paths):
    found={p.resolve(strict=True) for p in paths if p.is_file() and os.access(p, os.X_OK)}
    guard(len(found)==1, "runner-tool-unavailable-or-ambiguous")
    return found.pop()

def same_file(st):
    return st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns

def accession(download):
    info=download.lstat()
    guard(stat.S_ISREG(info.st_mode) and info.st_nlink==1 and info.st_size==97,
          "unexpected-download-file")
    with os.fdopen(os.open(download,os.O_RDONLY|os.O_NOFOLLOW),"rb") as f:
        guard(same_file(os.fstat(f.fileno()))==same_file(info),"download-changed")
        data=f.read(98)
        guard(len(data)==97 and same_file(os.fstat(f.fileno()))==same_file(info),
              "download-changed")
    def attr(name):
        data=output("/usr/bin/xattr","-p","-x",name,str(download))
        guard(len(data)<=65536,"metadata-bound")
        return bytes.fromhex(data.decode("ascii"))
    quarantine=attr("com.apple.quarantine")
    where=attr("com.apple.metadata:kMDItemWhereFroms")
    guard(same_file(download.lstat())==same_file(info),"download-changed")
    return quarantine,where,hashlib.sha256(data).hexdigest(),info.st_size

def browser_fixture():
    guard(platform.system()=="Darwin" and platform.machine()=="arm64" and
          os.environ.get("GITHUB_ACTIONS")=="true" and
          os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted","wrong-runner")
    uid=os.getuid()
    guard(uid!=0 and output("/usr/bin/stat","-f","%Su","/dev/console").decode().strip()==pwd.getpwuid(uid).pw_name,
          "no-owned-gui-session")
    output("/bin/launchctl","print",f"gui/{uid}")
    gate=lambda:output("/usr/sbin/spctl","--status").decode().strip()
    guard(gate()=="assessments enabled","gatekeeper-not-enabled")
    base=Path("/Applications/Google Chrome for Testing.app")
    with (base/"Contents/Info.plist").open("rb") as f:
        info=plistlib.load(f)
    guard(info.get("CFBundleIdentifier")==BROWSER and
          info.get("CFBundleExecutable")=="Google Chrome for Testing","browser-bundle-unverified")
    chrome=executable([base/"Contents/MacOS/Google Chrome for Testing"])
    driver=executable([Path("/usr/local/share/chromedriver-mac-arm64/chromedriver"),
                       Path("/usr/local/bin/chromedriver")])
    mv=re.fullmatch(r"ChromeDriver ([0-9.]+)(?: [^\r\n]+)?\s*",output(str(driver),"--version").decode())
    cv=info.get("CFBundleShortVersionString","")
    guard(mv and re.fullmatch(r"[0-9]{1,4}(?:\.[0-9]{1,5}){3}",cv) and
          mv[1].split(".")[:3]==cv.split(".")[:3],"version-mismatch")
    runner=Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="hub-inert-browser-",dir=runner) as tmp:
        folder=Path(tmp)
        downloads=folder/"downloads"; downloads.mkdir(mode=0o700)
        profile=folder/"profile"; profile.mkdir(mode=0o700)
        with socket.socket(socket.AF_INET,socket.SOCK_STREAM) as sock:
            sock.bind(("127.0.0.1",0))
            port=sock.getsockname()[1]
        # Run only the preinstalled browser driver. No credentials or TLS/security overrides.
        parent_env={k:os.environ[k] for k in ("PATH","HOME","TMPDIR","USER","LOGNAME","LANG") if k in os.environ}
        proc=subprocess.Popen([str(driver),f"--port={port}"],env=parent_env,start_new_session=True,
                              stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        sid=None
        try:
            def driver_ready():
                guard(proc.poll() is None,"driver-exited")
                try:
                    status=wd(port,"GET","/status")
                    return status.get("ready") is True and status.get("build",{}).get("version","").split(" ")[0]==mv[1]
                except (OSError, ValueError):
                    return False
            wait_for(driver_ready,8,"driver-not-ready")
            opt={"binary":str(chrome),"args":[f"--user-data-dir={profile}"],
                 "excludeSwitches":["disable-popup-blocking"],
                 "prefs":{"download.default_directory":str(downloads),"download.prompt_for_download":False}}
            data=wd(port,"POST","/session",{"capabilities":{"alwaysMatch":{"browserName":"chrome",
                       "acceptInsecureCerts":False,"goog:chromeOptions":opt}}})
            sid=data["sessionId"]
            guard(type(sid) is str and re.fullmatch("[0-9a-f]{32}",sid),"unverified-session")
            prefix="/session/"+sid
            caps=data["capabilities"]
            guard(caps.get("browserVersion")==cv and caps.get("acceptInsecureCerts") is False and
                  Path(caps.get("chrome",{}).get("userDataDir","/")).resolve()==profile.resolve(),
                  "unverified-session")
            wd(port,"POST",prefix+"/timeouts",{"pageLoad":12000,"implicit":0})
            wd(port,"POST",prefix+"/url",{"url":PAGE})
            guard(wd(port,"GET",prefix+"/url")==PAGE,"unexpected-page")
            def elements(css):
                return wd(port,"POST",prefix+"/elements",{"using":"css selector","value":css})
            selector='a[href="/brucerry/embedded-linux-diagnostic-hub/releases/download/v0.5.2/'+NAME+'"]'
            asset=elements(selector)
            if not asset:
                summary=elements("details summary")
                # May be absent on runner versions whose release assets lazy-load
                # automatically. Do not click an ambiguous control.
                guard(bool(summary),"release-assets-unavailable")
                text=lambda el:wd(port,"GET",prefix+"/element/"+el[ELEMENT]+"/text")
                assets=[el for el in summary if re.fullmatch(r"Assets\s+26",text(el).strip())]
                guard(len(assets)==1,"release-assets-unavailable")
                wd(port,"POST",prefix+"/element/"+assets[0][ELEMENT]+"/click",{})
                asset=wait_for(lambda:elements(selector),8,"release-asset-not-found")
            guard(len(asset)==1 and not list(downloads.iterdir()),"fixture-not-unique")
            target=prefix+"/element/"+asset[0][ELEMENT]
            guard(wd(port,"GET",target+"/property/href")==SOURCE,"wrong-asset-url")
            wd(port,"POST",target+"/click",{})
            incomplete=False
            def available():
                nonlocal incomplete
                paths=list(downloads.iterdir())
                guard(len(paths)<=2,"unexpected-downloads")
                incomplete|=any(p.suffix==".crdownload" for p in paths)
                return paths[0] if len(paths)==1 and paths[0].name==NAME else None
            file=wait_for(available,20,"fixture-download-unconfirmed")
            q,o,digest,size=accession(file)
            evidence={"venue":"github-hosted","os":"macOS","architecture":"arm64","gatekeeper":gate(),
                      "headed":True,"disposable_profile":True,"unexpected_overrides":0,"browser_id":BROWSER,
                      "driver_version":mv[1],"browser_version":cv,"requested_url":SOURCE,
                      "download_name":NAME,"file_count":1,"saw_incomplete":incomplete}
            result=verify(evidence,q,o,measured_sha=digest,measured_size=size)
            wd(port,"DELETE",prefix); sid=None
            return result
        finally:
            if sid and type(sid) is str and re.fullmatch("[0-9a-f]{32}",sid):
                try:
                    wd(port,"DELETE","/session/"+sid)
                except Exception:
                    pass
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait(timeout=4)

if __name__=="__main__":
    try:
        evidence=browser_fixture()
    except Exception as exc:
        # Do not emit native logs, paths, URLs, response bodies or account data.
        code=str(exc) if type(exc) is ValueError and re.fullmatch("[a-z-]{1,48}",str(exc)) else "unverified-native-step"
        print("HUB_MAC_BROWSER_VENUE_UNVERIFIED " + code)
        raise SystemExit(1)
    print("HUB_MAC_BROWSER_VENUE " + json.dumps(evidence,sort_keys=True,separators=(",",":")))
