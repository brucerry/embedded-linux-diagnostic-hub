"""Project one expected witness into a fixed diagnostic receipt; never echo the PTY."""
import json
import re
import sys

raw = sys.stdin.buffer.read(32769)
if len(raw) > 32768:
    raise SystemExit(64)
rows = [line[len(b"HUB_FIRSTBOOT "):] for line in raw.splitlines() if line.startswith(b"HUB_FIRSTBOOT ")]
if not rows:
    raise SystemExit(0)
if len(rows) != 1 or len(rows[0]) > 2048:
    raise SystemExit(65)
d = json.loads(rows[0])
out = {"releaseAcceptance": False, "kind": "projected_firstboot_failure"}
for key in ("code", "verdict", "native", "wireCode"):
    val = d.get(key)
    out[key] = val if isinstance(val, str) and re.fullmatch("[A-Z][A-Z0-9_]{2,63}", val) else "unobserved"
for key in ("retained", "spawned", "identityObserved", "exited", "closed", "confirmed", "wireEOF", "wireFailed", "primarySet"):
    out[key] = d.get(key) is True
for key, max_value in (("wireFrames", 10), ("childStderrBytes", 65537)):
    val = d.get(key)
    out[key] = val if type(val) is int and 0 <= val <= max_value else None
for key in ("directAppExit", "directAppClose"):
    event = d.get(key)
    status, signal = (event.get("status"), event.get("signal")) if type(event) is dict else (None, None)
    out[key] = None if event is None else {
        "status": status if type(status) is int and 0 <= status <= 255 else None,
        "signal": signal if type(signal) is str and re.fullmatch("SIG[A-Z0-9]{2,13}", signal) else None,
    }
markers = d.get("startupMarkers")
out["startupMarkers"] = {key: isinstance(markers, dict) and markers.get(key) is True
    for key in ("sharedMemory", "sandbox", "permission", "display", "gpu", "crash", "loader", "dbus")}
print("Projected diagnostic receipt: " + json.dumps(out, sort_keys=True))
