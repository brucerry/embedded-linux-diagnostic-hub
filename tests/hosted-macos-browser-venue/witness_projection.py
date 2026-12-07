"""Bounded side-by-side diagnostics, not a release verdict."""
import re
def public_window_evidence(sample, process_identity_stable, bundle, runtime_bundle, launched):
    if not process_identity_stable:
        raise ValueError("public-native-identity")
    observed = {
        "app-window-observed": "observed",
        "app-window-unresolved": "unresolved",
        "window-census-unavailable": "unavailable",
        "window-identity-unverified": "identity-unverified",
    }.get(sample.get("outcome"))
    if observed is None:
        raise ValueError("public-window-outcome")
    finished = sample.get("appKitFinished")
    if finished is not None and type(finished) is not bool:
        raise ValueError("public-window-appkit-flag")
    return {
        "windowStatus": observed,
        "windowObserved": observed == "observed",
        "runtimePathClass": "expanded-path" if bundle == runtime_bundle else "different-runtime-path",
        "appKitFinished": finished,
        "launchCallbackObserved": launched.get("outcome") == "running-identity-observed",
    }

def clean(row):
    return type(row) is dict and row.get("identity") == "exact" and all(
        row.get(k) is True for k in ("runtimeBytesMatched","policyUnchanged","cleanQuit","ownedProcessesGone"))

def control(row):
    return clean(row) and row.get("launchCallbackObserved") is True and row.get("windowStatus")=="observed"

def observe_bracket(leading, target, trailing, session):
    a=leading()
    if not control(a) or session()!=a.get("session"):
        return {"result":"inconclusive-leading","firstOpenQualified":False}
    b=target()
    if not clean(b) or b.get("session")!=a["session"] or session()!=a["session"]:
        return {"result":"inconclusive-target","firstOpenQualified":False}
    c=trailing()
    if (not control(c) or session()!=a["session"] or c.get("session")!=a["session"] or
        not re.fullmatch("[a-f0-9]{64}",a.get("sha256","")) or a["sha256"]!=c.get("sha256")):
        return {"result":"inconclusive-trailing","firstOpenQualified":False}
    result="inconclusive-observer"
    if b.get("externalQuarantineLinked") is True:
        result={"observed":"window-observed","unresolved":"window-not-observed"}.get(b.get("windowStatus"),result)
    return {"result":result,"firstOpenQualified":False}
