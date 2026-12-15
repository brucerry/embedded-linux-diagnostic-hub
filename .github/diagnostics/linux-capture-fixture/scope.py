"""Read-only packaged forced-run witness for a standard hosted Linux fixture."""
from dataclasses import dataclass
from pathlib import Path
import os
import re
import stat

@dataclass(frozen=True)
class Scope:
    exe: str
    exe_identity: tuple
    archive_identity: tuple
    profile_identity: tuple

def _identity(s):
    return (s.st_dev,s.st_ino,s.st_size,s.st_uid,s.st_mode,s.st_mtime_ns,s.st_ctime_ns)

def packaged_scope(root, pid):
    if (os.environ.get("RUNNER_ENVIRONMENT")!="github-hosted" or
        os.environ.get("RUNNER_OS")!="Linux" or
        os.environ.get("GITHUB_REPOSITORY")!="brucerry/embedded-linux-diagnostic-hub"):
        raise ValueError("not the authorized hosted Linux fixture")
    if type(pid) is not int or pid<=1 or pid in {os.getpid(),os.getppid()}:
        raise ValueError("bad target")
    p=Path(root)
    if str(p)!=os.environ.get("HOME") or p.resolve(strict=True)!=p or not re.fullmatch(r"\.hf\.[A-Za-z0-9]{8}",p.name):
        raise ValueError("not the private fixture HOME")
    for folder in (p,p/"profile"):
        s=folder.lstat()
        if s.st_uid!=os.getuid() or not stat.S_ISDIR(s.st_mode) or s.st_mode&0o077:
            raise ValueError("fixture profile is not private")
    prof=(p/"profile").lstat()
    # Directory contents can change while the app runs; bind the directory itself.
    profile_key=(prof.st_dev,prof.st_ino,prof.st_uid,prof.st_mode)
    proc=Path("/proc")/str(pid)
    exe=os.readlink(proc/"exe")
    if not re.fullmatch(r"/tmp/\.mount_[A-Za-z0-9_-]{1,96}/diagnostic-hub",exe):
        raise ValueError("target is not the FUSE-mounted app")
    mount=str(Path(exe).parent)
    entries=[]
    for line in (proc/"mountinfo").read_text().splitlines():
        left,delim,right=line.partition(" - ")
        if delim and len(left.split())>4 and left.split()[4]==mount:
            entries.append(right.split()[0])
    if len(entries)!=1 or not re.fullmatch(r"fuse(?:\.[A-Za-z0-9._-]+)?",entries[0]):
        raise ValueError("exact FUSE mount not observed")
    binfile=(proc/"exe").stat()
    archive=(Path(mount)/"resources/app.asar").lstat()
    if not stat.S_ISREG(binfile.st_mode) or not stat.S_ISREG(archive.st_mode) or archive.st_nlink!=1:
        raise ValueError("invalid packaged executable or archive")
    return Scope(exe,_identity(binfile),_identity(archive),profile_key)
