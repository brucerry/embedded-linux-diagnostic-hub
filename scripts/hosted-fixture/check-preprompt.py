"""Read back only the safe preprompt result; never approve a transaction."""
import json
import os
from pathlib import Path
import sys

assert len(sys.argv) == 3
root = Path(sys.argv[1])
check = sys.argv[2]
assert root.resolve() == Path(os.environ["RUNNER_TEMP"]).resolve() / "helper-only"
case = root / "pty-home/case"
receipt = case / "operations/install/no-consent-readback.json"
assert 0 < receipt.stat().st_size < 4096
data = json.loads(receipt.read_bytes())
assert data["affirmativeConsent"] is False
if check == "unchanged":
    assert data["unchanged"] is True
    assert sorted(p.name for p in case.iterdir()) == ["config", "data", "envelope-a", "operations"]
    assert not any((case / "config").iterdir()) and not any((case / "data").iterdir())
elif check == "native":
    assert data["nativeHostReady"] is True
elif check == "driver":
    assert data["driverPrepared"] is True
elif check == "callback":
    assert type(data["calls"]) is int and data["calls"] == 1
elif check == "prompt":
    assert data["promptMatched"] is True
elif check == "cancelled":
    assert data["result"] == data["phase"] == "cancelled"
    assert data["primarySet"] is False
else:
    raise ValueError("unrecognized preprompt check")
print("Verified " + check + " observation; never approved an install.")
