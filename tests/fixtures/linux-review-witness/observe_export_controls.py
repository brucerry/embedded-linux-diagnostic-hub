"""Report allowlisted accessibility markers from one owned stock process."""
import os
from pathlib import Path
import re
import stat
from private_bus import admit_bus
from passive_atspi import (
    init, desktop, children, pidof, call, ident, name, role, string, state, has,
    interface, n_actions, action_name, bind, lib, T, P, E,
)

LABELS=frozenset((
    "Automation","Stored SSH results","Stored Serial results","Stored SSH console results",
    "SSH","Independent script","Disconnected","Export scope","Export format",
    "All filtered stored captures","JSON · exact raw bytes and execution evidence",
    "Download QA results","Export cancelled.","Export saved.","No retained matching results.",
))
COUNTS=re.compile(r"[0-9]{1,4} shown · at most [0-9]{1,4} rows / 256 KiB per page · [0-9]{1,4} selected across pages")
CONTROLS=frozenset(("Automation","Download QA results"))

def require(ok,message):
    if not ok:
        raise ValueError(message)

def scope():
    uid=os.getuid()
    auth=Path("/home/tester/.display-auth")
    require(uid!=0 and uid==os.geteuid() and str(uid)==os.environ.get("HUB_EXPECT_UID"),"not guest user")
    require(os.environ.get("DISPLAY")==":171" and os.environ.get("XAUTHORITY")==str(auth),"wrong private display")
    s=auth.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_uid==uid and stat.S_IMODE(s.st_mode)==0o600,"unowned authority")
    admit_bus(os.environ.get("DBUS_SESSION_BUS_ADDRESS"),Path("/home/tester/runtime"),uid)
    links=[v.split(":")[0].strip() for v in Path("/proc/net/dev").read_text().splitlines()[2:]]
    require(links==["lo"],"guest not isolated")

def _observe(pid,start,press_automation=False,stage=lambda _:None):
    stage("scope")
    scope()
    require(pid>1 and start>0,"invalid process identity")
    expected=(os.getuid(),str(start))
    require(ident(pid)==expected,"stock process changed")
    stage("registry_init")
    require(init() in (0,1),"AT-SPI unavailable")
    stage("application_list")
    apps=[a for a in children(desktop(0),8) if call(pidof,a)==pid]
    stage("application_match")
    require(len(apps)==1,"expected one stock application")
    out=[]
    nav=[]
    stack=[(apps[0],0)]
    visited=set()
    stage("tree")
    while stack:
        a,depth=stack.pop()
        require(a not in visited and len(visited)<720 and depth<=24,"accessibility tree exceeds scope")
        visited.add(a)
        require(call(pidof,a)==pid,"unexpected node owner")
        label=string(name,a)
        if label in LABELS or COUNTS.fullmatch(label):
            kind=string(role,a)
            require(re.fullmatch(r"[a-z][a-z -]{0,36}",kind),"unknown role form")
            s=state(a)
            require(s,"no control state")
            show=bool(has(s,25))
            actually_enabled=bool(has(s,8))
            selected=bool(has(s,23))
            actions=()
            if label in CONTROLS:
                ctrl=interface(a)
                if ctrl:
                    count=call(n_actions,ctrl)
                    require(0<=count<=4,"unexpected action count")
                    actions=tuple(string(action_name,ctrl,i) for i in range(count))
                    require(set(actions)<={"press","showContextMenu","click","activate"},"unexpected action")
            if label == 'Automation' and kind == 'push button' and show and actually_enabled:
                nav.append((ctrl,actions))
            out.append((label,kind,show,actually_enabled,selected,actions))
            require(len(out)<=48,"duplicate markers overflow")
        stack.extend((v,depth+1) for v in children(a,80))
    stage("identity_recheck")
    require(ident(pid)==expected,"stock process replaced")
    if press_automation:
        stage("navigation_control")
        require(len(nav)==1 and nav[0][0] and nav[0][1]==("press","showContextMenu"),
                "expected one ordinary Automation navigation button")
        require(not any(x[0] in ("Stored SSH results","Download QA results") and x[2] for x in out),
                "already in export view")
        stage("navigation_action")
        do=bind(lib,"atspi_action_do_action",T,P,T,E)
        require(call(do,nav[0][0],0),"Automation navigation did not acknowledge")
        require(ident(pid)==expected,"stock process replaced after navigation")
    return out

def observe(pid,start,stage=lambda _:None):
    return _observe(pid,start,stage=stage)

def enter_automation(pid,start,stage=lambda _:None):
    _observe(pid,start,press_automation=True,stage=stage)
