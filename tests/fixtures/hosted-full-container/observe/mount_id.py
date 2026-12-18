import re
from pathlib import Path

def decoded(field):
    if re.search(r"\\(?!040|011|012|134)",field):
        raise ValueError("Unknown mountinfo escape.")
    out=re.sub(r"\\(040|011|012|134)",lambda m:chr(int(m.group(1),8)),field)
    if any(c in out for c in ("\n","\t","\0")):
        raise ValueError("Control in mount path.")
    return out

def select_mount(text, parent, basename):
    if len(text.encode("utf-8"))>2*1024*1024 or not re.fullmatch(r"\.mount_[A-Za-z0-9_-]{6,64}",basename):
        raise ValueError("Unbounded mountinfo or mount name.")
    base=Path(parent)
    if not base.is_absolute() or ".." in base.parts or str(base)!=parent:
        raise ValueError("Unreviewed parent.")
    expected=str(base/basename)
    matches=[]
    for row in text.splitlines():
        prefix,sep,suffix=row.partition(" - ")
        fields=prefix.split()
        if not sep or len(fields)<6: continue
        if decoded(fields[4])!=expected: continue
        tail=suffix.split()
        if len(tail)<3 or not re.fullmatch(r"[1-9][0-9]*",fields[0]) or not re.fullmatch(r"[0-9]+:[0-9]+",fields[2]):
            raise ValueError("Invalid matching mount.")
        if decoded(fields[3])!="/" or "ro" not in fields[5].split(",") or not re.fullmatch(r"fuse(?:\.[A-Za-z0-9_.-]{1,100})?",tail[0]):
            raise ValueError("Not a read-only FUSE root.")
        matches.append((int(fields[0]),fields[2],decoded(tail[1])))
    if len(matches)!=1:
        raise ValueError("Absent or ambiguous owned mount.")
    return matches[0]
