"""Same-run browser archive intake. No app launch, xattr writes or assessment."""
import hashlib, os, plistlib, re, stat
from pathlib import Path
from collect_venue import ELEMENT, guard, wait_for
from same_job_delivery import identity

TOKEN=re.compile(r"[A-Za-z0-9._-]{1,180}")
BROWSER_AGENTS={"Google Chrome for Testing","Chrome for Testing","Google Chrome"}

def download_link(send, server):
    send("POST","/url",{"url":server.url})
    guard(send("GET","/url")==server.url,"unexpected-private-origin")
    rows=send("POST","/elements",{"using":"link text","value":server.archive.name})
    guard(type(rows) is list and len(rows)==1 and type(rows[0]) is dict,"private-link-count")
    node=rows[0].get(ELEMENT)
    guard(type(node) is str and TOKEN.fullmatch(node),"private-link-identity")
    root="/element/"+node
    guard(send("GET",root+"/property/href")== "http://"+server.host+server.asset and
          send("GET",root+"/displayed") is True,"private-link-mismatch")
    return root

def classify(quarantine, origins, server):
    q="absent"
    if quarantine is not None:
        guard(type(quarantine) is bytes and 0<len(quarantine)<=1024,"quarantine-bound")
        try: parts=quarantine.decode("ascii").split(";")
        except UnicodeError: parts=[]
        q=("browser-marked" if len(parts)==4 and re.fullmatch(r"[a-fA-F0-9]{4}",parts[0]) and
           re.fullmatch(r"[a-fA-F0-9]{1,16}",parts[1]) and parts[2] in BROWSER_AGENTS and
           re.fullmatch(r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}",parts[3])
           else "unexpected")
    o="absent"
    if origins is not None:
        guard(type(origins) is bytes and 0<len(origins)<=16384,"origin-bound")
        try: v=plistlib.loads(origins)
        except (ValueError,TypeError,OverflowError,plistlib.InvalidFileException): v=None
        acceptable={"http://"+server.host+server.asset,server.url}
        o=("exact-loopback" if type(v) is list and 1<=len(v)<=2 and
           all(type(x) is str and x in acceptable for x in v) and
           v[0]=="http://"+server.host+server.asset else "unexpected")
    return q,o

def data_identity(s):
    return (s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_mode,s.st_uid,s.st_nlink)

def verified_file(target, archive, inspect, server, folder, hash_file=hashlib.file_digest):
    s=target.lstat()
    guard(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_size==archive.size and
          s.st_uid==os.getuid(),"private-download-file")
    bound=data_identity(s)
    metadata_contention=0
    with os.fdopen(os.open(target,os.O_RDONLY|os.O_NOFOLLOW),"rb") as f:
        for _ in range(3):
            start=os.fstat(f.fileno())
            guard(data_identity(start)==bound and data_identity(target.lstat())==bound
                  and list(folder.iterdir())==[target],"private-download-replaced")
            f.seek(0)
            digest=hash_file(f,"sha256").hexdigest()
            end=os.fstat(f.fileno())
            guard(data_identity(end)==bound and data_identity(target.lstat())==bound,
                  "private-download-data-changed")
            guard(digest==archive.sha,"private-download-wrong-bytes")
            q,o=classify(inspect(target,"com.apple.quarantine"),
                         inspect(target,"com.apple.metadata:kMDItemWhereFroms"),server)
            after=os.fstat(f.fileno())
            final=target.lstat()
            guard(data_identity(after)==bound==data_identity(final),"private-download-data-changed")
            guard(list(folder.iterdir())==[target],"private-download-changed")
            if identity(start)==identity(end)==identity(after)==identity(final):
                return digest,s.st_size,q,o,metadata_contention
            metadata_contention+=1
    raise ValueError("private-download-ctime-did-not-settle")

def intake(send, server, downloads, read_attr, time_limit=90):
    folder=Path(downloads)
    info=folder.lstat()
    guard(stat.S_ISDIR(info.st_mode) and info.st_uid==os.getuid() and info.st_mode&0o077==0
          and not list(folder.iterdir()),"private-download-directory")
    link=download_link(send,server)
    send("POST",link+"/click",{})
    target=folder/server.archive.name
    def completed():
        entries=list(folder.iterdir())
        # Chrome may atomically rename a private temporary file. Only the
        # exclusive exact target counts; unrelated output is never accepted.
        return entries==[target] and server.completed.is_set()
    try:
        wait_for(completed,time_limit,"private-download-not-complete")
    except ValueError as error:
        if str(error)!="private-download-not-complete":
            raise
        if any(p.name not in (target.name,target.name+".crdownload") for p in folder.iterdir()):
            raise ValueError("unexpected-private-download-persisted") from None
        raise
    digest,size,q,o,contention=verified_file(target,server.archive,read_attr,server,folder)
    return {"kind":"hosted-mac-loopback-archive-intake","archiveSHA256":digest,"bytes":size,
            "metadataContention":contention,
            "originClass":o,"quarantineClass":q,"appLaunched":False,
            "externalDownloadProven":False,"gatekeeperQualified":False,"releaseAcceptance":False}
