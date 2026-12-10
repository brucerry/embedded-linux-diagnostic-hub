"""Join the admitted descriptor to mode-bearing rows from the admitted permanent envelope."""
import stat
from guest_source_members import planned_members
from stream_guest_source import copy_admitted

def bind_members(plan, envelope_files, uid, gid):
    files=planned_members(plan,uid,gid)
    if type(envelope_files) is not list or len(envelope_files)!=len(files):
        raise ValueError("envelope and descriptor member counts differ")
    by_source={}
    for r in envelope_files:
        if type(r) is not dict or set(r)!={"path","mode","bytes","sha256"}:
            raise ValueError("invalid mode-bearing envelope member")
        src=r["path"]
        if type(src) is not str or src in by_source or type(r["mode"]) is not int or r["mode"] not in ((0o600,) if src=="resources/linux-setup-review.json" else (0o644,0o755)):
            raise ValueError("duplicate envelope path or invalid mode")
        by_source[src]=r
    result=[]
    for guest,src,length,digest,u,g in files:
        raw=by_source.pop(src.removeprefix("app/"),None)
        if not raw or type(raw["bytes"]) is not int or raw["bytes"]!=length or raw["sha256"]!=digest:
            raise ValueError("mode source is not the same payload")
        result.append((guest,src,length,digest,stat.S_IFREG|raw["mode"],u,g))
    if by_source: raise ValueError("unbound modes")
    return result

def write_member(sink,idx,member,root_fd,header):
    guest,src,length,digest,mode,uid,gid=member
    header(sink,idx,guest,mode,uid,gid,length)
    copy_admitted(root_fd,src,length,digest,sink,expected_mode=stat.S_IMODE(mode))
    padding=b"\x00"*((-length)%4)
    if sink.write(padding)!=len(padding): raise ValueError("short image padding write")
