"""Categorize only the hosted run's own exact app main thread."""
import os
import re
import stat
import subprocess
import tempfile
from pathlib import Path

MAX=512*1024
THREAD=re.compile(r"^\s*[1-9][0-9]*\s+Thread_\S+.*$")
MAIN=re.compile(r"\bcom\.apple\.main-thread\b")
FRAME=re.compile(r"^\s*[+!:\s]*[1-9][0-9]*\s+(?P<symbol>[^\r\n]{1,450}?)\s+\(in [^\r\n]{1,260}\)")
SYMBOLS={
    "loader":re.compile(r"(?:^|\b)(?:dyld4::|dyld::|dlopen\b)"),
    "appkit":re.compile(r"(?:^|\b)(?:NSApplicationMain|NSApplication\s+run|\[NSApplication run\]|AppKit::)"),
    "electron":re.compile(r"(?:^|\b)(?:ElectronMain|electron::)"),
    "profile-singleton":re.compile(r"ProcessSingleton::(?:NotifyOtherProcessOrCreate|Create|Lock)|electron::api::App::RequestSingleInstanceLock"),
    "node":re.compile(r"(?:^|\b)(?:node::|v8::)"),
    "run-loop":re.compile(r"(?:^|\b)(?:CFRunLoopRun|__CFRunLoopRun|-[+]?\[NSRunLoop run)"),
    "wait":re.compile(r"(?:^|\b)(?:mach_msg(?:2_trap|_trap|_overwrite)?|__psynch_cvwait|semaphore_wait_trap|__ulock_wait)\b"),
}

def classify(data, *, diagnostic_shape=False):
    if not isinstance(data,bytes) or not 0<len(data)<=MAX:
        return {"status":"unavailable"}
    lines=data.decode("utf-8",errors="replace").splitlines()
    callgraphs=[i for i,s in enumerate(lines) if s.strip()=="Call graph:"]
    if len(callgraphs)!=1:
        return {"status":"unavailable"}
    graph=[]
    for line in lines[callgraphs[0]+1:]:
        if line.startswith(("Total number","Sort by top","Binary Images")): break
        graph.append(line)
    headings=[i for i,s in enumerate(graph) if THREAD.fullmatch(s)]
    mains=[i for i in headings if MAIN.search(graph[i])]
    def unclassified(status):
        result={"status":status}
        if diagnostic_shape:
            frames=[m.group("symbol") for line in graph if (m:=FRAME.match(line))]
            result["sampleShape"]={
                "namedThreadHeadings":min(len(headings),1024),
                "recognizedMainHeadings":min(len(mains),1024),
                "recognizedFrameLines":min(len(frames),4096),
                "allThreadFrameClasses":[name for name,regex in SYMBOLS.items()
                                          if any(regex.search(f) for f in frames)],
                "mainInferred":False,
            }
        return result
    if not headings:
        return unclassified("thread-headings-unrecognized")
    if len(mains)>1:
        return unclassified("main-thread-label-ambiguous")
    if not mains:
        if any(MAIN.search(line) for line in graph):
            return unclassified("main-thread-heading-unrecognized")
        return unclassified("main-thread-label-not-observed")
    start=mains[0]
    end=next((i for i in headings if i>start),len(graph))
    frames=[m.group("symbol") for line in graph[start+1:end] if (m:=FRAME.match(line))]
    if not frames:
        return unclassified("main-thread-frames-unrecognized")
    classes=[name for name,r in SYMBOLS.items() if any(r.search(f) for f in frames)]
    return {"status":"main-thread-sample","classes":classes}

def observe(pid,root,folder,*,identity,read_gate,run=subprocess.run,diagnostic_shape=False):
    if type(pid) is not int or pid<=1 or not isinstance(root,str) or not root:
        return {"status":"identity-unverified"}
    if not (os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GITHUB_ACTIONS")=="true"
            and os.environ.get("RUNNER_OS")=="macOS" and os.environ.get("RUNNER_ARCH")=="ARM64"):
        return {"status":"venue-unverified"}
    try:
        if identity(pid)!=root or read_gate()!="assessments enabled":
            return {"status":"identity-or-policy-unverified"}
        with tempfile.TemporaryDirectory(prefix="hub-main-sample-",dir=folder) as d:
            raw=Path(d)/"private.txt"
            ret=run(("/usr/bin/sample",str(pid),"1","10","-file",str(raw)),stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,timeout=6,check=False)
            if ret.returncode!=0:
                return {"status":"native-sample-unavailable"}
            if identity(pid)!=root or read_gate()!="assessments enabled":
                return {"status":"identity-or-policy-unverified"}
            with os.fdopen(os.open(raw,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as f:
                st=os.fstat(f.fileno())
                if not stat.S_ISREG(st.st_mode) or st.st_nlink!=1 or not 0<st.st_size<=MAX:
                    return {"status":"unavailable"}
                return classify(f.read(MAX+1),diagnostic_shape=diagnostic_shape)
    except (OSError,subprocess.TimeoutExpired,ValueError):
        return {"status":"native-sample-unavailable"}
