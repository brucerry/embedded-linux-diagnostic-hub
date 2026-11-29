"""Export only selected diagnostic hashes from the retained same-job record."""
import hashlib
import json
import os
from pathlib import Path
import sys

root = Path(sys.argv[1]).resolve(strict=True)
assert os.environ["GITHUB_ACTIONS"] == "true" and os.environ["GITHUB_JOB"] == "hosted-web"
b = (root / "web-build.json").read_bytes()
assert 0 < len(b) <= 16 * 1024**2
record = json.loads(b)
assert record["releaseAcceptance"] is False
assert len(record["payload"]) <= 100
hash_bytes = lambda data: hashlib.sha256(data).hexdigest()
full = (json.dumps(record["payload"], sort_keys=True) + "\n").encode()
print("selected=" + ":".join((os.environ["GITHUB_RUN_ID"], os.environ["GITHUB_RUN_ATTEMPT"],
                              os.environ["GITHUB_SHA"], record["archive"]["sha256"],
                              record["checksum"]["sha256"], hash_bytes(full), hash_bytes(b))))
