"""Validate separate owned-exit receipts after the AppImage checks passed."""
import json
from pathlib import Path
import sys


def check(path):
    with path.open("rb") as stream:
        raw = stream.read(1025)
    if not 0 < len(raw) <= 1024:
        raise ValueError("owned-exit receipt outside byte bounds")

    def distinct(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("duplicate owned-exit receipt key")
            result[key] = value
        return result

    row = json.loads(raw, object_pairs_hook=distinct)
    if (type(row) is not dict
            or row.keys() != {"driverExit", "noOwnedChildren",
                              "adoptedChildrenReaped", "releaseAcceptance"}
            or type(row["driverExit"]) is not int or row["driverExit"] != 0
            or row["noOwnedChildren"] is not True
            or row["releaseAcceptance"] is not False
            or type(row["adoptedChildrenReaped"]) is not int
            or row["adoptedChildrenReaped"] < 0):
        raise ValueError("invalid owned-exit receipt")
    return row["adoptedChildrenReaped"]


if __name__ == "__main__":
    work = Path(sys.argv[1])
    results = {mode: check(work / f"{mode}-1.exit.json") for mode in ("normal", "forced")}
    print(json.dumps({"ownedExitVerified": True, "adoptedChildrenReaped": results,
                      "scope": "test-launcher-and-owned-descendants", "releaseAcceptance": False}))
