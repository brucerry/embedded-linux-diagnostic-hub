"""Do not return xattr bytes, UUIDs, timestamps, agent names, or flags."""
import re
from browser_intake import BROWSER_AGENTS

def shape(raw):
    if raw is None:
        return {"encoding":"absent"}
    if type(raw) is not bytes or not 0<len(raw)<=1024:
        return {"encoding":"invalid-bound"}
    try:
        parts=raw.decode("ascii").split(";")
    except UnicodeDecodeError:
        return {"encoding":"non-ascii"}
    result={"encoding":"ascii","fields":len(parts) if len(parts)<5 else "five-or-more"}
    def check(i,rule):
        if i>=len(parts): return "missing"
        if not parts[i]: return "empty"
        return "matched" if rule(parts[i]) else "other"
    result.update({
        "flags":check(0,lambda v:bool(re.fullmatch(r"[a-fA-F0-9]{4}",v))),
        "time":check(1,lambda v:bool(re.fullmatch(r"[a-fA-F0-9]{1,16}",v))),
        "agent":check(2,lambda v:v in BROWSER_AGENTS),
        "event":check(3,lambda v:bool(re.fullmatch(r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}",v))),
    })
    return result

def archive_marker(raw, strict):
    # This category is solely for the archive-extraction diagnostic. An
    # empty correlation ID never counts as a matched quarantine event.
    if strict=="unexpected" and shape(raw)=={
        "encoding":"ascii","fields":4,"flags":"matched","time":"matched",
        "agent":"matched","event":"empty",
    }:
        return "browser-marked-no-event"
    return strict
