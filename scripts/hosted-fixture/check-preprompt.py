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
elif check == "reason":
    cause = data["reason"]
    assert cause in {"model-source-parent", "model-source-version", "directory-identity", "io-unknown",
                     "native-refusal", "parent-changed", "other", "none", "model-slots", "model-parent-count",
                     "model-unsafe-parent", "model-parent-alias"}
    slot = data["slotActivity"]
    assert slot in {"unknown", "active", "inactive", "unclassified", "no-view"}
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="ascii") as out:
        out.write("code=" + cause + "\n")
        out.write("activity=" + slot + "\n")
elif check == "proc-exe":
    outcome = data["procExe"]
    assert set(outcome) == {"denied", "vanished", "other"}
    assert all(type(value) is bool for value in outcome.values())
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="ascii") as out:
        for label, value in sorted(outcome.items()):
            out.write(label + "=" + ("yes" if value else "no") + "\n")
elif check == "inspect":
    assert data["inspected"] is True
elif check == "describe":
    assert data["described"] is True
elif check == "prompt":
    assert data["promptMatched"] is True
else:
    raise ValueError("unrecognized preprompt check")
print("Verified " + check + " observation; never approved an install.")
