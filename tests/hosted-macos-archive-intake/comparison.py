"""Strict diagnostic comparison. It never grants release acceptance."""
import re

TERMINAL_WINDOW={"app-window-observed","app-window-unresolved"}

def arm_class(row):
    if (type(row) is not dict or row.get("windowObservation") not in TERMINAL_WINDOW or
        row.get("failure") is not None or row.get("outcome") not in ("open-unresolved","running-identity-observed") or
        not all(row.get(k) is True for k in ("runtimeBytesMatched","normalQuitObserved","ownedProcessesGone",
                "gatekeeperPolicyUnchanged","fullInventoryMatched"))):
        return "inconclusive"
    if row.get("windowVerified") is (row["windowObservation"]=="app-window-observed"):
        return "visible" if row["windowVerified"] else "unresolved"
    return "inconclusive"

def compare(download, pristine):
    d,p=arm_class(download),arm_class(pristine)
    receipt=dict(result="inconclusive",downloadWindow=d,pristineWindow=p,releaseAcceptance=False)
    if ("inconclusive" in (d,p) or download.get("quarantineClass")!="browser-event-matches"
        or pristine.get("quarantineClass")!="none-ever-download"
        or pristine.get("runtimePathDiffers") is not False
        or not re.fullmatch("[a-f0-9]{64}",download.get("inventorySHA256",""))
        or download.get("inventorySHA256")!=pristine.get("inventorySHA256")
        or not download.get("session") or download["session"]!=pristine.get("session")):
        return receipt
    receipt["result"]={
        ("unresolved","visible"):"browser-route-only-unresolved",
        ("visible","unresolved"):"original-build-only-unresolved",
        ("unresolved","unresolved"):"both-unresolved",
        ("visible","visible"):"both-visible",
    }[d,p]
    samples=(download.get('mainThreadObservation'),pristine.get('mainThreadObservation'))
    if any(type(value) is dict and value.get('matchedAgeRequested') is True for value in samples):
        from matched_sample import compare_sample_age
        receipt['mainThreadTiming']=compare_sample_age(*samples)
    return receipt

def should_open_untouched(download):
    return (arm_class(download)!="inconclusive"
            and download.get("quarantineClass")=="browser-event-matches"
            and type(download.get("session")) is tuple and bool(download["session"]))
