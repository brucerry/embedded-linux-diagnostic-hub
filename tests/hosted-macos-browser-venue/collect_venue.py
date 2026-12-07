"""Hosted macOS public archive intake collector; never launch a Hub binary."""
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

from check_venue import ASSETS, BROWSER, NAME, SHA, SIZE, SOURCE, MetadataRefused, verify

ELEMENT = "element-6066-11e4-a52e-4f735466cecf"
STAGES = frozenset(("runner","driver-ready","session","asset-list","asset-click",
                    "download","bytes","quarantine","origins","receipt","close"))
phase = "runner"

def set_phase(value):
    global phase
    if value not in STAGES:
        raise ValueError("invalid-stage")
    phase = value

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

def ready_archive(download, first):
    # Chrome's final filename can precede its last metadata write. Require a
    # quiet interval on that same inode; never accept a path swap or data edit.
    baseline=first
    deadline=time.monotonic()+2.0
    while time.monotonic()<deadline:
        time.sleep(.2)
        sample=download.lstat()
        guard(stat.S_ISREG(sample.st_mode) and sample.st_nlink==1 and
              same_file(sample)[:4]==same_file(first)[:4],
              "download-identity-changed-before-read")
        if same_file(sample)==same_file(baseline):
            return sample
        baseline=sample
    raise ValueError("download-metadata-not-settled")

def check_open_file(info, observed, when):
    guard(same_file(observed)[:4]==same_file(info)[:4],
          "download-identity-changed-"+when)
    guard(observed.st_ctime_ns==info.st_ctime_ns,
          "download-metadata-changed-"+when)

def accession(download):
    set_phase("bytes")
    info=download.lstat()
    guard(stat.S_ISREG(info.st_mode) and info.st_nlink==1 and info.st_size==SIZE,
          "unexpected-download-file")
    info=ready_archive(download,info)
    with os.fdopen(os.open(download,os.O_RDONLY|os.O_NOFOLLOW),"rb") as f:
        check_open_file(info,os.fstat(f.fileno()),"at-open")
        digest=hashlib.sha256()
        remain=SIZE
        while remain:
            chunk=f.read(min(1048576,remain))
            guard(chunk,"download-truncated-during-read")
            digest.update(chunk)
            remain-=len(chunk)
        guard(not f.read(1),"download-grew-during-read")
        check_open_file(info,os.fstat(f.fileno()),"after-read")
    digest=digest.hexdigest()
    guard(digest==SHA and info.st_size==SIZE,"wrong-fixture-bytes")
    def attr(name,stage):
        set_phase(stage)
        def try_read():
            guard(same_file(download.lstat())==same_file(info),"download-changed")
            try:
                raw=output("/usr/bin/xattr","-p","-x",name,str(download))
            except subprocess.CalledProcessError:
                return None
            guard(len(raw)<=65536,"metadata-bound")
            return bytes.fromhex(raw.decode("ascii"))
        return wait_for(try_read,4,stage+"-metadata-unavailable")
    quarantine=attr("com.apple.quarantine","quarantine")
    where=attr("com.apple.metadata:kMDItemWhereFroms","origins")
    guard(same_file(download.lstat())==same_file(info),"download-changed")
    return quarantine,where,digest,info.st_size

def exactly_one_download_link(send):
    # Use GitHub's stable public asset listing, not an asynchronously populated
    # disclosure on the release page. Click only the independently pinned file.
    send("POST","/url",{"url":ASSETS})
    guard(send("GET","/url")==ASSETS,"unexpected-asset-list")
    candidates=send("POST","/elements",{"using":"link text","value":NAME})
    guard(type(candidates) is list and len(candidates)==1,"release-asset-not-unique")
    node=candidates[0].get(ELEMENT) if type(candidates[0]) is dict else None
    guard(type(node) is str and re.fullmatch("[A-Za-z0-9._-]{1,180}",node),
          "invalid-asset-element")
    target="/element/"+node
    guard(send("GET",target+"/property/href")==SOURCE and send("GET",target+"/displayed") is True,
          "unexpected-asset-link")
    return target

def retire_driver(proc):
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=4)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=4)
    guard(proc.poll() is not None,"driver-retirement-unverified")

def after_close(proc, callback, downloaded, quarantine, origin, gate):
    retire_driver(proc)
    return callback(downloaded,quarantine,origin,gate)

PUBLIC_FIRST_OPEN_REF = "refs/heads/ci/v052-macos-same-session-window-20261207"

def require_public_first_open_job(env):
    guard(env.get("GITHUB_REPOSITORY") == "brucerry/embedded-linux-diagnostic-hub" and
          env.get("GITHUB_REF") == PUBLIC_FIRST_OPEN_REF and
          env.get("GITHUB_EVENT_NAME") == "push" and env.get("GITHUB_RUN_ATTEMPT") == "1" and
          env.get("RUNNER_OS") == "macOS" and env.get("RUNNER_ARCH") == "ARM64",
          "wrong-public-first-open-job")

def browser_fixture(post_download=None):
    guard(platform.system()=="Darwin" and platform.machine()=="arm64" and
          os.environ.get("GITHUB_ACTIONS")=="true" and
          os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted","wrong-runner")
    if post_download is not None:
        require_public_first_open_job(os.environ)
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
    with tempfile.TemporaryDirectory(prefix="hub-public-archive-",dir=runner) as tmp:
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
            set_phase("driver-ready")
            wait_for(driver_ready,8,"driver-not-ready")
            set_phase("session")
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
            send=lambda method,path,data=None:wd(port,method,prefix+path,data)
            set_phase("asset-list")
            target=exactly_one_download_link(send)
            guard(not list(downloads.iterdir()),"download-directory-not-empty")
            set_phase("asset-click")
            send("POST",target+"/click",{})
            set_phase("download")
            incomplete=False
            def available():
                nonlocal incomplete
                paths=list(downloads.iterdir())
                guard(len(paths)<=2,"unexpected-downloads")
                incomplete|=any(p.suffix==".crdownload" for p in paths)
                return paths[0] if len(paths)==1 and paths[0].name==NAME else None
            file=wait_for(available,105,"fixture-download-unconfirmed")
            q,o,digest,size=accession(file)
            evidence={"venue":"github-hosted","os":"macOS","architecture":"arm64","gatekeeper":gate(),
                      "headed":True,"disposable_profile":True,"unexpected_overrides":0,"browser_id":BROWSER,
                      "driver_version":mv[1],"browser_version":cv,"requested_url":SOURCE,
                      "download_name":NAME,"file_count":1,"saw_incomplete":incomplete}
            set_phase("receipt")
            result=verify(evidence,q,o,measured_sha=digest,measured_size=size)
            set_phase("close")
            closed=wd(port,"DELETE",prefix)
            guard(closed is None or closed=={},"browser-close-unverified")
            sid=None
            if post_download is not None:
                return result,after_close(proc,post_download,file,q,o,gate)
            return result
        finally:
            if sid and type(sid) is str and re.fullmatch("[0-9a-f]{32}",sid):
                try:
                    wd(port,"DELETE","/session/"+sid)
                except Exception:
                    pass
            retire_driver(proc)

if __name__=="__main__":
    try:
        evidence=browser_fixture()
    except MetadataRefused as exc:
        # Both fields are closed classifier categories, never data bytes or URLs.
        print("HUB_MAC_BROWSER_METADATA quarantine=" + exc.quarantine + "; origins=" + exc.origins)
        print("HUB_MAC_BROWSER_VENUE_UNVERIFIED stage=receipt; reason=metadata-refused")
        raise SystemExit(1)
    except Exception as exc:
        # Do not emit native logs, paths, URLs, response bodies or account data.
        code=str(exc) if type(exc) is ValueError and re.fullmatch("[a-z-]{1,48}",str(exc)) else "unverified-native-step"
        print("HUB_MAC_BROWSER_VENUE_UNVERIFIED stage=" + phase + "; reason=" + code)
        raise SystemExit(1)
    print("::notice title=Published v0.5.2 archive browser intake::" + json.dumps(evidence,sort_keys=True,separators=(",",":")))
