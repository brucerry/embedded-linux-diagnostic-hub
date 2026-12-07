"""Bound the new native timing receipt before publishing categories."""
def classify(sample):
    if sample is None:
        return {"status":"no-identity-bound-timeline"}
    if (type(sample) is not dict or set(sample) not in ({"samples","firstSeenMs"},
            {"samples","firstSeenMs","appKitFinishedSeenMs"})):
        raise ValueError("startup-timeline-shape")
    count,first=sample["samples"],sample["firstSeenMs"]
    if not (type(count) is int and 1<=count<=71 and type(first) is int and 0<=first<=35000):
        raise ValueError("startup-timeline-values")
    if "appKitFinishedSeenMs" in sample:
        finish=sample["appKitFinishedSeenMs"]
        if not(type(finish) is int and first<=finish<=35000):
            raise ValueError("startup-timeline-finish")
    return {"status":"identity-bound-samples",**sample}
