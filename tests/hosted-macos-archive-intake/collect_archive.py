"""Hosted Mac native same-job ZIP provenance diagnostic. Does not start Hub."""
import collect_venue as venue
import argparse, json, os, platform, plistlib, pwd, re, socket, subprocess, tempfile, threading
from pathlib import Path
from browser_intake import intake, classify
from marker_shape import shape,archive_marker
from same_job_delivery import Delivery,PinnedZip
from collect_venue import guard,output,executable,wd,wait_for,set_phase
from check_venue import BROWSER
from archive_expansion import APP, ZIP, UTILITY, QUARANTINE, classify_propagation, expansion_argv
from first_open import observe_first_open, require_successful_observation
from same_job_delivery import identity
import stat
import time
import zipfile

ARMS={
    "frozen-control":("84eaa2f27949c3964950bea0f371b512aab75d91","e7fc38f30ae099fb966899d8881c383d4e77393b"),
    "startup-diagnostic":("d158526e2f925268a62cad887a8d29857c0f5345","69eb86eb46706cb665a368919175a18b713b3ee8"),
}
ARM=os.environ.get("HUB_MAC_STARTUP_ARM","frozen-control")
guard(ARM in ARMS,"startup-arm-unverified")
SOURCE,TREE=ARMS[ARM]
def parse_selection(selection, run, attempt):
    guard(type(selection) is dict and set(selection)=={"source","tree","run","attempt","architecture","sha256","size","payloadIdentity"},
          "package-selection-shape")
    guard(selection["source"]==SOURCE and selection["tree"]==TREE and selection["run"]==run and
          type(run) is str and re.fullmatch(r"[1-9][0-9]{0,18}",run) and
          selection["attempt"]==attempt=="1" and selection["architecture"]=="arm64" and
          type(selection["sha256"]) is str and re.fullmatch("[0-9a-f]{64}",selection["sha256"]) and
          type(selection["size"]) is int and 0<selection["size"]<=268435456,"package-selection-mismatch")
    p=selection["payloadIdentity"]
    guard(type(p) is dict and set(p)=={
          "schemaVersion","inventorySHA256","entries","files","bytes","executableSHA256","asarSHA256"
          } and type(p["schemaVersion"]) is int and p["schemaVersion"]==1 and
          all(type(p[k]) is str and re.fullmatch(r"[0-9a-f]{64}",p[k])
              for k in ("inventorySHA256","executableSHA256","asarSHA256")) and
          all(type(p[k]) is int for k in ("entries","files","bytes")) and
          3<=p["files"]<=p["entries"]<=16384 and 6<=p["entries"] and
          0<p["bytes"]<=2147483648,"payload-admission")
    return selection

def read_attr(file,name):
    guard(name in ("com.apple.quarantine","com.apple.metadata:kMDItemWhereFroms"),"xattr-label")
    try:
        p=subprocess.run(("/usr/bin/xattr","-p","-x",name,str(file)),capture_output=True,timeout=8)
    except subprocess.TimeoutExpired:
        raise ValueError("xattr-read-timeout") from None
    except OSError:
        raise ValueError("xattr-command-io") from None
    if p.returncode:
        # Do not label denied or failed metadata collection as absent.
        if len(p.stderr)<1024 and name.encode() in p.stderr and b"No such xattr" in p.stderr:return None
        raise ValueError("xattr-read-failed")
    guard(len(p.stdout)<=65536,"xattr-bound")
    return bytes.fromhex(p.stdout.decode("ascii"))

def poll_marker_classes(archive,server,inspect,now=time.monotonic,pause=time.sleep, *, first_open=False):
    def fingerprint():
        f=archive.lstat()
        guard(stat.S_ISREG(f.st_mode) and f.st_nlink==1 and f.st_uid==os.getuid(),
              "metadata-file-unverified")
        # Extended attribute writes can change ctime, so the subsequent pinned
        # SHA verifies the file data before Archive Utility is allowed to open it.
        return (f.st_dev,f.st_ino,f.st_size,f.st_mtime_ns)
    bound=fingerprint()
    end=now()+(12 if first_open else 6)
    max_reads=16 if first_open else 8
    first=None
    previous_ready=None
    for count in range(1,max_reads+1):
        guard(fingerprint()==bound and list(archive.parent.iterdir())==[archive],
              "metadata-file-changed")
        before=inspect(archive,QUARANTINE)
        origin=inspect(archive,"com.apple.metadata:kMDItemWhereFroms")
        q,o=classify(before,origin,server)
        q=archive_marker(before,q)
        guard(fingerprint()==bound,"metadata-file-changed")
        if first is None: first=(q,o)
        ready=(before,origin) if q=="browser-marked" and o=="exact-loopback" else None
        settled=ready is not None and ready==previous_ready
        legacy_ready=q in ("browser-marked","browser-marked-no-event") and o=="exact-loopback"
        if (settled if first_open else legacy_ready) or "unexpected" in (q,o) or now()>=end or count==max_reads:
            return before,origin,{"initialQuarantineClass":first[0],"initialOriginClass":first[1],
                                  "quarantineClass":q,"originClass":o,"samples":count,
                                  "launchMetadataSettled":settled}
        previous_ready=ready
        pause(min(.85,max(0,end-now())))
    raise AssertionError("metadata collection bound")

def reopen_download(root, source, expected, marker, origin, inspect, factory=PinnedZip):
    # Before the only native open request, retry just the identity/ctime race.
    # Each attempt must independently compare the complete archive digest.
    def data_bound():
        s=source.lstat()
        guard(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.getuid(),
              "archive-reopen-file")
        return (s.st_dev,s.st_ino,s.st_size,s.st_mode,s.st_uid,s.st_nlink,s.st_mtime_ns)
    try:
        bound=data_bound()
        for i in range(3):
            guard(data_bound()==bound,"archive-reopen-data-identity")
            guard(inspect(source,QUARANTINE)==marker and
                  inspect(source,"com.apple.metadata:kMDItemWhereFroms")==origin,"archive-marker-changed")
            try:
                result=factory(root,source,"arm64",expected["sha256"],expected["size"])
            except ValueError as err:
                if str(err) != "archive-pin-identity-changed": raise
                if i==2: raise ValueError("archive-pin-identity-unsettled") from None
                time.sleep(.2)
                continue
            try:
                guard(data_bound()==bound,"archive-reopen-data-identity")
                result.require_unchanged()
            except Exception:
                result.file.close()
                raise
            return result
    except FileNotFoundError:
        raise ValueError("archive-reopen-missing") from None
    except PermissionError:
        raise ValueError("archive-reopen-denied") from None
    except OSError:
        raise ValueError("archive-reopen-io") from None
    raise AssertionError("archive retry bound")

def mode_class(mode):
    perms=stat.S_IMODE(mode)
    if perms&0o7000:return "special-bits"
    if perms&0o022:return "group-or-other-write"
    if (perms&0o500)!=0o500:return "owner-read-or-search-missing"
    return "safe"

def archived_root_mode(file):
    try:
        with zipfile.ZipFile(file) as z:
            roots=[info for info in z.infolist() if info.filename in (APP,APP+"/")]
            if len(roots)!=1 or roots[0].create_system!=3:
                return "not-recorded"
            mode=roots[0].external_attr>>16
            return mode_class(mode) if stat.S_ISDIR(mode) else "not-recorded"
    except zipfile.BadZipFile:
        return "not-readable"

def bundle_root_key(bundle,s):
    guard(stat.S_ISDIR(s.st_mode) and bundle.resolve(strict=True)==bundle,"expanded-bundle-path")
    guard(s.st_uid==os.getuid(),"expanded-root-owner-changed")
    return (s.st_dev,s.st_ino,s.st_uid)

def observe_root_anchor(bundle, observed, anchor):
    key=bundle_root_key(bundle,observed)
    if anchor is not None:
        guard(key==anchor,"expanded-bundle-replaced")
    mode=mode_class(observed.st_mode)
    return (key if mode=="safe" else anchor),mode

def reserved_entry_name(name):
    return {"__MACOSX":"resource-metadata",".DS_Store":"finder-metadata"}.get(name,"unexpected")

def archive_member_counts(file):
    counts={"app":0,"resource-metadata":0,"finder-metadata":0,"unexpected":0}
    with zipfile.ZipFile(file) as archive:
        members=archive.infolist()
        guard(0<len(members)<=32768,"archive-member-observation-bound")
        for item in members:
            name=item.filename.split("/",1)[0]
            key="app" if name==APP else reserved_entry_name(name)
            counts[key]+=1
    return counts

def extra_entry_classes(folder, source, bundle):
    classes={}
    for path in folder.iterdir():
        if path in (source,bundle):continue
        guard(sum(classes.values())<16,"expanded-directory-observation-bound")
        try:mode=path.lstat().st_mode
        except FileNotFoundError:
            kind="disappeared"
        else:
            kind=("directory" if stat.S_ISDIR(mode) else "regular" if stat.S_ISREG(mode)
                  else "symlink" if stat.S_ISLNK(mode) else "other")
        key=reserved_entry_name(path.name)+":"+kind
        classes[key]=classes.get(key,0)+1
    return classes

def extra_entry_counts(folder, source, bundle):
    counts={"directory":0,"regular":0,"symlink":0,"other":0,"disappeared":0}
    for path in folder.iterdir():
        if path in (source,bundle):continue
        guard(sum(counts.values())<16,"expanded-directory-observation-bound")
        try:mode=path.lstat().st_mode
        except FileNotFoundError:
            counts["disappeared"]+=1
            continue
        key=("directory" if stat.S_ISDIR(mode) else "regular" if stat.S_ISREG(mode)
             else "symlink" if stat.S_ISLNK(mode) else "other")
        counts[key]+=1
    return counts

def verified_finder_metadata(path):
    # Observation only: inspect no plist/records/full file, and never remove
    # or modify the OS-generated sidecar. Do not follow a link or block on a pipe.
    try:
        before=path.lstat()
        if not stat.S_ISREG(before.st_mode) or before.st_uid!=os.getuid() or before.st_nlink!=1:
            return False
        if stat.S_IMODE(before.st_mode)&0o7133 or not 36<=before.st_size<=1048576:
            return False
        fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
        try:
            if identity(os.fstat(fd))!=identity(before):
                return False
            magic=os.read(fd,8)
            return (magic==bytes.fromhex("0000000142756431") and
                    identity(os.fstat(fd))==identity(before) and identity(path.lstat())==identity(before))
        finally:
            os.close(fd)
    except OSError:
        return False

def revalidate_member_scan(pin, require_markers):
    # The browser can finish harmless native metadata bookkeeping while the
    # member scan uses the pinned descriptor. Admit at most the existing
    # one-time ctime-only rehash, before any Archive Utility request.
    require_markers()
    pin.recheck_native_metadata(require_markers)
    require_markers()
    pin.require_unchanged()

def expansion_state(bundle, baseline, folder, source, *, allow_finder_sidecar=False):
    current=bundle.lstat()
    guard(bundle_root_key(bundle,current)==bundle_root_key(bundle,baseline),"expanded-bundle-replaced")
    if mode_class(current.st_mode)!="safe": return "expanded-root-unsafe-mode"
    listed=set(folder.iterdir())
    guard({source,bundle}<=listed,"expanded-files-missing")
    extra=listed-{source,bundle}
    if extra:
        sidecar=folder/".DS_Store"
        if not (allow_finder_sidecar and extra=={sidecar} and verified_finder_metadata(sidecar)):
            return "expanded-download-directory-extra"
    if current.st_mode!=baseline.st_mode: return "expanded-root-mode-moving"
    if identity(current)!=identity(baseline): return "expanded-root-metadata-moving"
    return "stable"

def observe_expansion(downloads, result, selection, server):
    source=downloads/ZIP
    first_open=bool(os.environ.get("HUB_FIRST_OPEN_WITNESS"))
    before,origin,detail=poll_marker_classes(source,server,read_attr,first_open=first_open)
    print("::notice title=Hub local Mac ZIP metadata admission::"+json.dumps({
        **detail,"archiveSHA256":result["archiveSHA256"],"bytes":result["bytes"],
        "source":SOURCE,"tree":TREE,"arch":"arm64","expansionRequested":False,
        "quarantineShape":shape(before),"downloadMetadataContention":result["metadataContention"]
    },sort_keys=True,separators=(",",":")),flush=True)
    observed=detail["quarantineClass"]
    guard(observed in ("browser-marked","browser-marked-no-event"),"zip-quarantine-"+observed)
    guard(detail["originClass"]=="exact-loopback","zip-origin-"+detail["originClass"])
    if first_open:
        guard(observed=="browser-marked","archive-first-open-event-unavailable")
        guard(detail["launchMetadataSettled"],"archive-first-open-markers-unsettled")

    result.update({"originClass":detail["originClass"],"quarantineClass":detail["quarantineClass"]})
    if observed=="browser-marked": classify_propagation(before,None)
    node=Path(os.environ["HUB_NODE"])
    guard(node.is_absolute() and node.is_file() and os.access(node,os.X_OK),"node-unverified")
    guard(UTILITY.resolve(strict=True)==UTILITY and UTILITY.is_dir(),"archive-utility-unavailable")
    with (UTILITY/"Contents/Info.plist").open("rb") as f:
        info=plistlib.load(f)
    guard(info.get("CFBundleIdentifier")=="com.apple.archiveutility","archive-utility-identity")
    set_phase("archive-expansion")
    args=expansion_argv(downloads,source)
    verifier=Path(__file__).resolve().with_name("verify-input.mjs")
    expected={"size":selection["size"],"sha256":selection["sha256"],
              "payloadIdentity":selection["payloadIdentity"]}
    payload=json.dumps(expected).encode()
    bundle=downloads/APP
    set_phase("archive-pinned")
    with reopen_download(downloads,source,expected,before,origin,read_attr) as pin:
        guard(read_attr(source,QUARANTINE)==before and
              read_attr(source,"com.apple.metadata:kMDItemWhereFroms")==origin,"archive-marker-changed")
        archived_mode=archived_root_mode(pin.file)
        set_phase("archive-members")
        member_counts=archive_member_counts(pin.file)
        finder_observation_allowed=member_counts["finder-metadata"]==member_counts["unexpected"]==0
        print("::notice title=Hub Mac archive member categories::"+json.dumps({
            "sha256":expected["sha256"],"members":member_counts,"finalCustody":False,"appOpened":False
        },sort_keys=True,separators=(",",":")),flush=True)
        def require_markers():
            guard(read_attr(source,QUARANTINE)==before and
                  read_attr(source,"com.apple.metadata:kMDItemWhereFroms")==origin,"archive-marker-changed")
        set_phase("archive-member-custody")
        revalidate_member_scan(pin,require_markers)
        set_phase("archive-request")
        opened=subprocess.run(args,capture_output=True,timeout=15)
        guard(opened.returncode==0,"archive-utility-request-failed")
        set_phase("archive-bundle")
        end=time.monotonic()+65
        completed=None
        anchor=None
        state="expanded-bundle-not-seen"
        observed_notice=False
        mode_notice=False
        extra_notice=False
        while time.monotonic()<end:
            try:s=bundle.lstat()
            except FileNotFoundError:
                guard(anchor is None,"expanded-bundle-disappeared")
                time.sleep(.5);continue
            # Archive Utility may replace an unreadable transient root before
            # completion. Do not pin it or inspect anything inside it. Once a
            # safe root is seen, any identity change remains fatal.
            anchor,mode=observe_root_anchor(bundle,s,anchor)
            if not mode_notice:
                print("::notice title=Hub Mac archive root mode observation::"+json.dumps({
                    "sha256":expected["sha256"],"archivedRootModeClass":archived_mode,
                    "firstExpandedRootModeClass":mode,"finalCustody":False,"appOpened":False
                },sort_keys=True,separators=(",",":")),flush=True)
                mode_notice=True
            if mode!="safe":
                state="expanded-root-mode-"+mode
                pin.recheck_native_metadata(require_markers)
                time.sleep(.5);continue
            # Wait cheaply while Archive Utility still has sibling staging
            # entries. The final directory must contain only the ZIP and app.
            state=expansion_state(bundle,s,downloads,source,allow_finder_sidecar=finder_observation_allowed)
            if state!="stable":
                if state=="expanded-download-directory-extra" and not extra_notice:
                    print("::notice title=Hub Mac staging-entry observation::"+json.dumps({
                        "sha256":expected["sha256"],"entryTypes":extra_entry_counts(downloads,source,bundle),
                        "entryClasses":extra_entry_classes(downloads,source,bundle),"finalCustody":False,"appOpened":False
                    },sort_keys=True,separators=(",",":")),flush=True)
                    extra_notice=True
                pin.recheck_native_metadata(require_markers)
                time.sleep(.5);continue
            set_phase("archive-payload")
            try:
                p=subprocess.run((str(node),str(verifier),str(downloads)),input=payload,
                                 capture_output=True,timeout=15)
            except subprocess.TimeoutExpired:
                raise ValueError("expanded-payload-verifier-timeout") from None
            if p.returncode:
                state="expanded-payload-not-verified"
                time.sleep(.5);continue
            guard(0<len(p.stdout)<=4096,"expanded-readback-size")
            current=json.loads(p.stdout)
            guard(current["payloadIdentity"]==expected["payloadIdentity"] and
                  current["archiveSHA256"]==expected["sha256"] and current["bytes"]==expected["size"],
                  "expanded-readback-mismatch")
            set_phase("archive-marker")
            bundle_marker=read_attr(bundle,QUARANTINE)
            if observed=="browser-marked":
                marker=classify_propagation(before,bundle_marker)
            else:
                marker="absent" if bundle_marker is None else "present-unbound"
            state=expansion_state(bundle,s,downloads,source,allow_finder_sidecar=finder_observation_allowed)
            if not observed_notice:
                print("::notice title=Hub Mac Archive Utility payload observation::"+json.dumps({
                    "sha256":expected["sha256"],"payloadSHA256":current["payloadIdentity"]["inventorySHA256"],
                    "state":state,"appOpened":False,"finalCustody":False
                },sort_keys=True,separators=(",",":")),flush=True)
                observed_notice=True
            if state=="stable":
                completed=current
                break
            pin.recheck_native_metadata(require_markers)
            time.sleep(.5)
        if completed is None:
            set_phase("archive-settle")
            print("::notice title=Hub Mac archive settle result::"+json.dumps({
                "sha256":expected["sha256"],"state":state,"entryClasses":extra_entry_classes(downloads,source,bundle),
                "finalCustody":False,"appOpened":False
            },sort_keys=True,separators=(",",":")),flush=True)
        guard(completed is not None,state)
        pin.recheck_native_metadata(require_markers)
        guard(read_attr(source,QUARANTINE)==before and
              read_attr(source,"com.apple.metadata:kMDItemWhereFroms")==origin,"archive-marker-changed")
        final_state=expansion_state(bundle,s,downloads,source,allow_finder_sidecar=finder_observation_allowed)
        guard(final_state=="stable",final_state)
        sidecar_present=(downloads/".DS_Store") in set(downloads.iterdir())
        if sidecar_present:
            guard(finder_observation_allowed and verified_finder_metadata(downloads/".DS_Store"),
                  "finder-metadata-not-verified")
    return {"expandedPayloadSHA256":completed["payloadIdentity"]["inventorySHA256"],
            "expandedPayloadFiles":completed["payloadIdentity"]["files"],"expandedRootModeClass":mode_class(s.st_mode),
            "finderMetadata":"verified-header-outside-app" if sidecar_present else "absent",
            "nativeZipMetadataRehashed":pin.native_metadata_rechecked,
            "expandedBundleQuarantine":marker,"quarantineEventLinked":marker=="browser-event-matches","appOpened":False,"archiveUtilityUsed":True}

def close_browser_session(port, prefix, request):
    try:
        result=request(port,"DELETE",prefix)
    except Exception:
        raise ValueError("browser-session-close-unverified") from None
    guard(result is None or result=={},"browser-session-close-response")

def browser_fixture(archive,selection):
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
    with tempfile.TemporaryDirectory(prefix="hub-local-archive-browser-",dir=runner) as tmp:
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
            with Delivery(archive) as server:
                thread=threading.Thread(target=server.serve_forever,daemon=True)
                thread.start()
                try:
                    result=intake(send,server,downloads,read_attr)
                    result.update(observe_expansion(downloads,result,selection,server))
                    guard(gate()=="assessments enabled","gatekeeper-not-enabled")
                    result["gatekeeperPolicyUnchanged"]=True
                finally:
                    server.shutdown()
                    thread.join(timeout=9)
                    guard(not thread.is_alive(),"private-delivery-not-closed")
            set_phase("close")
            close_browser_session(port,prefix,wd)
            sid=None
            # The browser and response server are finished before asking
            # Launch Services to open anything. Keep the package in this same
            # private directory and recheck its bytes/markers in the caller.
            witness=os.environ.get("HUB_FIRST_OPEN_WITNESS")
            if witness:
                set_phase("stock-first-open")
                if os.environ.get("HUB_FINDER_ARM"):
                    from finder_compare import PAYLOAD, admission, anchor, move_owned_app
                    from untouched_pair import gui_facts, inventory
                    arm=admission(os.environ)
                    guard(selection["payloadIdentity"]["inventorySHA256"]==PAYLOAD,"finder-product-inventory")
                    gui=gui_facts()
                    placed=None
                    if arm=="finder":
                        set_phase("finder-install")
                        apps=Path.home().resolve(strict=True)/"Applications"
                        if not os.path.lexists(apps):
                            apps.mkdir(mode=0o700)
                        anchor(apps)
                        dest=Path(tempfile.mkdtemp(prefix="hub-first-open-finder-",dir=apps))
                        placed=move_owned_app(Path(os.environ["HUB_FINDER_SENDER"]),downloads,dest,
                                              selection,result,read_attr,gate,inventory,gui_facts)
                        print('::notice title=Finder placement custody::payload-and-quarantine-preserved',flush=True)
                    set_phase("stock-first-open")
                    launch=observe_first_open(Path(witness),downloads,selection,result,read_attr,gate,
                                              inventory=inventory,finder_bundle=placed)
                    guard(gui_facts()==gui and gate()=="assessments enabled","finder-gui-policy")
                    print("::notice title=Hub Finder placement comparison arm::"+json.dumps({
                        **launch,"arm":arm,"arch":"arm64","source":SOURCE,"tree":TREE,
                        "runnerBuild":output("/usr/bin/sw_vers","-buildVersion").decode().strip(),
                        "archiveSHA256":result["archiveSHA256"],"expandedPayloadSHA256":result["expandedPayloadSHA256"],
                        "finderPlacementVerified":placed is not None,"releaseAcceptance":False
                    },sort_keys=True),flush=True)
                    require_successful_observation(launch)
                    return result
                mode=os.environ.get("HUB_COMPARE_UNTOUCHED")=="1"
                if mode:
                    from untouched_pair import admission, gui_facts, inventory, run_pair
                    original=Path(os.environ["GITHUB_WORKSPACE"]).resolve(strict=True)/"release/mac-arm64"/APP
                    print("HUB_OPEN_BOUNDARY pair-admission",flush=True)
                    admission(os.environ,original)
                    print("HUB_OPEN_BOUNDARY gui-observer",flush=True)
                    session=gui_facts()
                else:
                    inventory=None
                print("HUB_OPEN_BOUNDARY browser-open-observer",flush=True)
                launch=observe_first_open(Path(witness),downloads,selection,result,read_attr,gate,inventory=inventory)
                if mode:
                    print("HUB_OPEN_BOUNDARY browser-observer-returned",flush=True)
                    guard(gui_facts()==session,"comparison-gui")
                    launch["session"]=session
                    # Stop our driver; the browser session and delivery server are already closed.
                    if proc.poll() is None:
                        proc.terminate()
                        proc.wait(timeout=4)
                    guard(proc.poll() is not None,"comparison-driver-alive")
                    def original_open():
                        print("HUB_OPEN_BOUNDARY original-open-observer",flush=True)
                        guard(gui_facts()==session,"comparison-gui")
                        row=observe_first_open(Path(witness),downloads,selection,result,read_attr,gate,
                                               original=original,inventory=inventory)
                        guard(gui_facts()==session,"comparison-gui")
                        row["session"]=session
                        print("::notice title=Untouched same-job build observation::"+json.dumps(
                            {k:v for k,v in row.items() if k!="session"},sort_keys=True),flush=True)
                        return row
                    comparison=run_pair(launch,original_open)
                    print("::notice title=Same-byte macOS launch comparison::"+json.dumps(comparison,sort_keys=True),flush=True)
                    del launch["session"]
                print("::notice title=Hub hosted Mac stock first-open result::"+json.dumps({
                    **launch,"source":SOURCE,"tree":TREE,"arch":"arm64","comparisonArm":ARM,
                    "archiveSHA256":result["archiveSHA256"],"expandedPayloadSHA256":result["expandedPayloadSHA256"],
                    "externalDownloadProven":False,"releaseAcceptance":False
                },sort_keys=True,separators=(",",":")),flush=True)
                require_successful_observation(launch)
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


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--directory",type=Path,required=True)
    args=cli.parse_args()
    guard(platform.system()=="Darwin" and os.environ.get("GITHUB_ACTIONS")=="true" and
          os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted","wrong-runner")
    parent=Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    untrusted=args.directory
    directory=untrusted.resolve(strict=True)
    guard(directory==untrusted and directory.parent==parent and
          re.fullmatch(r"hub-archive-[a-f0-9]{24}",directory.name),"package-directory")
    selection_file=directory/"selection.json"
    import stat
    information=selection_file.lstat()
    guard(stat.S_ISREG(information.st_mode) and information.st_nlink==1 and information.st_size<=1024,"selection-file")
    with os.fdopen(os.open(selection_file,os.O_RDONLY|os.O_NOFOLLOW),"rb") as f:
        raw=f.read(1025)
        guard(len(raw)<=1024,"selection-file")
    item=parse_selection(json.loads(raw),os.environ.get("GITHUB_RUN_ID"),os.environ.get("GITHUB_RUN_ATTEMPT"))
    with PinnedZip(directory,directory/"Diagnostic-Hub-macos-arm64.zip","arm64",item["sha256"],item["size"]) as archive:
        result=browser_fixture(archive,item)
    result["kind"]="hosted-mac-loopback-archive-expansion"
    result["source"]=SOURCE; result["tree"]=TREE; result["arch"]="arm64"
    title=("Hub hosted local Mac ZIP prelaunch expansion" if os.environ.get("HUB_FIRST_OPEN_WITNESS")
           else "Hub hosted local Mac ZIP native expansion")
    print("::notice title="+title+"::"+json.dumps(result,sort_keys=True,separators=(",",":")))

if __name__=="__main__":
    try:main()
    except Exception as e:
        # Fixed codes only; don't print file paths, local URLs or native browser output.
        code=str(e) if type(e) is ValueError and re.fullmatch("[a-z-]{1,48}",str(e)) else "unverified-native-step"
        print("HUB_MAC_ZIP_INTAKE_UNVERIFIED reason="+code+" phase="+venue.phase)
        raise SystemExit(1)
