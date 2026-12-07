"""No causal or release verdict; compare only exact owned diagnostic receipts."""
import re

def classify(browser,local):
    invalid={"result":"inadmissible","firstOpenQualified":False,"rootCauseEstablished":False}
    def bound(row, route):
        return (row.get("route")==route and row.get("policyUnchanged") is True
            and row.get("runtimeBytesMatched") is True and row.get("normalQuitObserved") is True
            and row.get("ownedProcessesGone") is True
            and type(row.get("codeBodyObserved")) is bool and type(row.get("windowObserved")) is bool
            and type(row.get("controlPayloadSHA256")) is str
            and re.fullmatch("[0-9a-f]{64}",row["controlPayloadSHA256"]) is not None)
    if not (bound(browser,"browser-first") and bound(local,"pristine-build-control") and
        browser.get("browserQuarantineVerified") is True and
        local.get("browserQuarantineVerified") is False and
        browser["controlPayloadSHA256"]==local["controlPayloadSHA256"]):
        return invalid
    if not local["codeBodyObserved"] or not local["windowObserved"]:
        return {**invalid,"result":"positive-control-unverified"}
    if browser["codeBodyObserved"] and browser["windowObserved"]:
        return {**invalid,"result":"both-control-routes-observed"}
    if browser["codeBodyObserved"]:
        return {**invalid,"result":"browser-code-reached-window-not-observed"}
    if browser["windowObserved"]:
        return {**invalid,"result":"browser-window-observed-marker-not-observed"}
    return {**invalid,"result":"browser-marker-and-window-not-observed"}
