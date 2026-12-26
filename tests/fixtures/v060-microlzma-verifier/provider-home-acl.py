#!/usr/bin/env python3
"""Dormant fixed /home POSIX ACL metadata classification, never ancestor admission."""
import json,os,stat,struct,sys,time
OWNER_APPROVED=True
REPO="brucerry/embedded-linux-diagnostic-hub"
REF="refs/heads/ci/v060-microlzma-hosted-provider-home-acl-20261227"
ACCESS="system.posix_acl_access"
DEFAULT="system.posix_acl_default"
CAPABILITY="security.capability"
ROLE="authorization"
DETAIL="guard"
END=None
HELD=[]
OBS={"accessPresent":None,"defaultPresent":None,"capabilityPresent":None,"unknownAclPrefixPresent":None,"oldAclGatePass":None,"access":None,"default":None,"readbackExact":False}
class Refused(Exception):pass
def need(ok):
    if not ok:raise Refused()
def remain():need(time.monotonic()<END)
def park():
    try:print("HUB_MLZ_HOSTED_HOME_ACL_CUSTODY_UNKNOWN",flush=True)
    except BaseException:pass
    while True:
        try:time.sleep(1)
        except BaseException:pass
def known_open(name,flags,pfd):
    try:return os.open(name,flags,dir_fd=pfd)
    except OSError:raise
    except BaseException:park()
def close_all():
    while HELD:
        fd=HELD.pop()
        try:os.close(fd)
        except BaseException:park()
def stamp(x):
    return (x.st_dev,x.st_ino,x.st_mode,x.st_uid,x.st_gid,x.st_nlink,x.st_size,x.st_mtime_ns,x.st_ctime_ns)
def roster(fd):
    remain();names=os.listxattr(fd)
    need(type(names) is list and len(names)<=128 and len(set(names))==len(names) and sum(len(x.encode("utf-8","surrogateescape"))+1 for x in names)<=16384)
    return set(names)
def old_clean(names):
    return not any(x.startswith("system.posix_acl") or x==CAPABILITY for x in names)
def check(row):
    global DETAIL
    remain();name,fd,parent,identity=row
    if parent is not None:check(parent);pfd=parent[1]
    else:need(name=="/");pfd=None
    DETAIL="identity";need(stamp(os.fstat(fd))==stamp(os.stat(name,dir_fd=pfd,follow_symlinks=False))==identity)
    DETAIL="protected-mode";need(stat.S_ISDIR(identity[2]) and identity[3:5]==(0,0) and not identity[2]&0o022 and not os.access(name,os.W_OK,dir_fd=pfd,effective_ids=True,follow_symlinks=False))
    if parent is None:DETAIL="root-old-clean";need(old_clean(roster(fd)))
def hold(name,parent):
    global DETAIL
    remain();pfd=None if parent is None else parent[1]
    if parent is None:need(name=="/")
    else:need(name=="home");check(parent)
    DETAIL="lstat";a=os.stat(name,dir_fd=pfd,follow_symlinks=False)
    DETAIL="protected-base";need(stat.S_ISDIR(a.st_mode) and a.st_uid==a.st_gid==0 and not a.st_mode&0o022 and not os.access(name,os.W_OK,dir_fd=pfd,effective_ids=True,follow_symlinks=False))
    DETAIL="open";fd=known_open(name,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC,pfd);HELD.append(fd);row=(name,fd,parent,stamp(a));check(row);return row
def decode_acl(raw,is_access,mode):
    # Linux UAPI v2: LE32 version, repeated LE16 tag/perm + LE32 id.
    need(type(raw) is bytes and 28<=len(raw)<=4096 and (len(raw)-4)%8==0 and struct.unpack_from("<I",raw,0)[0]==2)
    n=(len(raw)-4)//8;need(3<=n<=64)
    rows=[struct.unpack_from("<HHI",raw,4+i*8) for i in range(n)]
    need(all(t in (1,2,4,8,16,32) and 0<=p<=7 and ((t in (2,8))==(i!=0xffffffff)) for t,p,i in rows))
    at=0;need(rows[at][0]==1);user_obj=rows[at][1];at+=1;users=[]
    while at<n and rows[at][0]==2:users.append((rows[at][1],rows[at][2]));at+=1
    need(at<n and rows[at][0]==4);group_obj=rows[at][1];at+=1;groups=[]
    while at<n and rows[at][0]==8:groups.append((rows[at][1],rows[at][2]));at+=1
    need([i for _,i in users]==sorted({i for _,i in users}) and [i for _,i in groups]==sorted({i for _,i in groups}))
    has_mask=at<n and rows[at][0]==16;mask=rows[at][1] if has_mask else 7
    if has_mask:at+=1
    need((not users and not groups) or has_mask);need(at==n-1 and rows[at][0]==32);other=rows[at][1]
    if is_access:
        # Kernel ACL mode equivalence: group mode maps mask when present.
        need((user_obj<<6)|((mask if has_mask else group_obj)<<3)|other==mode&0o777)
    # Conservative possible non-owner write permission. For present root-owned
    # access ACL, owner entry is root and excluded; named root-only entry is
    # conservatively included, and any group (even gid 0) could have non-root members.
    possible=bool((group_obj&mask&2) or (other&2) or any(p&mask&2 for p,_ in users+groups))
    return {"entries":n,"namedUsers":len(users),"namedGroups":len(groups),"maskPresent":has_mask,"ownerWrite":bool(user_obj&2),"groupObjectEffectiveWrite":bool(group_obj&mask&2),"namedUserEffectiveWrite":any(p&mask&2 for p,_ in users),"namedGroupEffectiveWrite":any(p&mask&2 for p,_ in groups),"otherWrite":bool(other&2),"potentialNonOwnerWrite":possible,"modeParity":True if is_access else None}
def emit(outcome,category):
    print("HUB_MLZ_HOSTED_HOME_ACL_DIAGNOSTIC "+json.dumps({"outcome":outcome,"role":ROLE,"detail":DETAIL,"class":category,"observation":OBS,"ancestorAdmission":False,"descendantTraversal":False,"networkAttempted":False,"ghExecuted":False,"releaseAcceptance":False},sort_keys=True,separators=(",",":")),flush=True)
def main():
    global END,ROLE,DETAIL
    need(OWNER_APPROVED is True and os.getuid()==os.geteuid()!=0 and os.getgid()==os.getegid() and sys.version_info[:2]==(3,10) and sys.flags.isolated and sys.flags.no_site and sys.dont_write_bytecode and sys.executable=="/usr/bin/python3.10")
    need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("GITHUB_REF")==REF and os.environ.get("GITHUB_EVENT_NAME")=="push" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("RUNNER_OS")=="Linux")
    need(not any(k.startswith(("LD_","SSL_CERT_","GH_TOKEN","GITHUB_TOKEN","HTTP_PROXY","HTTPS_PROXY","ALL_PROXY")) for k in os.environ))
    END=time.monotonic()+30;ROLE="root";root=hold("/",None)
    ROLE="home";home=hold("home",root);DETAIL="xattr-roster";names=roster(home[1])
    OBS.update(accessPresent=ACCESS in names,defaultPresent=DEFAULT in names,capabilityPresent=CAPABILITY in names,unknownAclPrefixPresent=any(x.startswith("system.posix_acl") and x not in (ACCESS,DEFAULT) for x in names),oldAclGatePass=old_clean(names))
    DETAIL="known-xattr-types";need(not OBS["capabilityPresent"] and not OBS["unknownAclPrefixPresent"])
    raws={}
    # getxattr returns at most Linux's kernel XATTR_SIZE_MAX (64KiB); accepted
    # decode is capped at 4096 bytes and 64 entries, only exact known names.
    for name,role in ((ACCESS,"access"),(DEFAULT,"default")):
        if name not in names:continue
        ROLE=role;check(home);DETAIL="acl-read";raw=os.getxattr(home[1],name);need(len(raw)<=4096)
        DETAIL="acl-decode";OBS[role]=decode_acl(raw,name==ACCESS,home[3][2]);raws[name]=raw
    ROLE="home";check(home);DETAIL="xattr-readback";need(roster(home[1])==names)
    for name,raw in raws.items():
        remain();need(os.getxattr(home[1],name)==raw)
    check(home);DETAIL="xattr-final-roster";need(roster(home[1])==names);check(home);OBS["readbackExact"]=True
    # Non-owner write capability in actual access ACL is a refusal; default ACL
    # is diagnostic-only future inheritance metadata, never current admission.
    ROLE="home";DETAIL="access-no-nonowner-write";need(OBS["access"] is None or not OBS["access"]["potentialNonOwnerWrite"])
    DETAIL="ordinary-close";close_all();remain();emit("classified","guard")
if __name__=="__main__":
    try:main()
    except BaseException as e:
        category="guard" if isinstance(e,Refused) else "io" if isinstance(e,OSError) else "other"
        close_all();emit("refused",category);raise SystemExit(1)
