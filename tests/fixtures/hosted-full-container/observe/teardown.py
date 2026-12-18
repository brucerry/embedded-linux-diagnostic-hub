"""Interpret only two observer snapshots; no process or filesystem actions."""
def verdict(pinned, samples):
    if len(samples) != 2:
        return "incomplete"
    first, second = samples
    if not all(s.get("complete") is True and s.get("namespace") == pinned["namespace"] for s in samples):
        return "incomplete"
    if not pinned["started"] < first["observed"] < second["observed"]:
        return "incomplete"
    owned = set(pinned["owned"])
    if not owned or not pinned["mount_id"] or not pinned["mount_path"]:
        return "incomplete"
    for s in samples:
        if owned.intersection(s["processes"]):
            return "owned_process_remains"
        if any(mid == pinned["mount_id"] or path == pinned["mount_path"] for mid, path in s["mounts"]):
            return "mount_not_absent"
        if s.get("path_state") != "absent":
            return "path_not_absent"
    return "cleanup_observed"
