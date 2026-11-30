"""Read back only the safe preprompt result; never approve a transaction."""
import json
import os
from pathlib import Path
import sys

root = Path(sys.argv[1])
assert root.resolve() == Path(os.environ["RUNNER_TEMP"]).resolve() / "helper-only"
case = root / "pty-home/case"
receipt = case / "operations/install/no-consent-readback.json"
assert 0 < receipt.stat().st_size < 4096
data = json.loads(receipt.read_bytes())
assert data["affirmativeConsent"] is False
assert data["calls"] == 1 and data["promptMatched"] is True
assert data["result"] == data["phase"] == "cancelled"
assert data["nativeHostReady"] is True and data["driverPrepared"] is True
assert data["primarySet"] is False and data["unchanged"] is True
assert sorted(p.name for p in case.iterdir()) == ["config", "data", "envelope-a", "operations"]
assert not any((case / "config").iterdir()) and not any((case / "data").iterdir())
print("Expected review reached; cancelled without consent and without target/profile changes. No PTY transport is claimed.")
