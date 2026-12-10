"""Test-only packer adapter. Input is the already verified guest source plan."""
import re

def planned_members(plan,uid,gid):
    if type(uid) is not int or type(gid) is not int or not 0<uid<2**31 or not 0<gid<2**31:
        raise ValueError("guest must not own source as root")
    if type(plan) is not list or len(plan)!=81:
        raise ValueError("unexpected guest source inventory")
    seen=set()
    total=0
    pairs=[]
    for row in plan:
        if type(row) is not dict or set(row)!={"source","guest","bytes","sha256"}:
            raise ValueError("invalid guest source plan row")
        src=row["source"]
        if (not isinstance(src,str) or len(src)>300 or not src.startswith("app/") or
            any(p in (".","..") or not re.fullmatch(r"[A-Za-z0-9._+\-]+",p) for p in src.split("/"))
            or row["guest"]!="sealed-source/"+src or src in seen):
            raise ValueError("invalid or duplicate guest source path")
        length=row["bytes"]; digest=row["sha256"]
        if (type(length) is not int or length<0 or not isinstance(digest,str) or
            not re.fullmatch("[a-f0-9]{64}",digest)):
            raise ValueError("guest source length or digest invalid")
        total+=length
        if total>512*1024**2: raise ValueError("guest source too large")
        seen.add(src)
        # Installer review needs executable bits preserved for source files.
        # Mode is provided by the admitted source, not inferred from the filename.
        pairs.append((row["guest"],src,length,digest,uid,gid))
    if not {"app/diagnostic-hub","app/resources/linux-setup-review.cjs","app/resources/linux-setup-review.json"}<=seen:
        raise ValueError("guest source missing review files")
    if any("/".join(s.split("/")[:i]) in seen for s in seen for i in range(2,len(s.split("/")))):
        raise ValueError("guest source file shadows a directory")
    return tuple(pairs)
