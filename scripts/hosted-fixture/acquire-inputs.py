"""Acquire a bounded set of official pinned inputs only; no package hooks."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import subprocess
import sys

assert len(sys.argv) == 3
mode = sys.argv[2]
assert mode in {"source", "npm", "verify"}
root = Path(sys.argv[1]).resolve(strict=True)
assert root.name == "helper-only" and root.parent == Path(os.environ["RUNNER_TEMP"]).resolve()
assert root.stat().st_uid == os.getuid() and root.stat().st_mode & 0o777 == 0o700
here = Path(__file__).resolve().parent
pins = json.loads((here / "pins.json").read_bytes())
src = pins["source"]
assert re.fullmatch(r"[0-9a-f]{40}", src["commit"])
incoming = root / "installer-inputs"
incoming.mkdir(mode=0o700, exist_ok=True)
assert incoming.is_dir() and not incoming.is_symlink()
assert incoming.stat().st_uid == os.getuid() and incoming.stat().st_mode & 0o777 == 0o700

def fetch(url, dest, limit):
    dest.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    assert not dest.exists() and not dest.is_symlink()
    subprocess.run(["/usr/bin/curl", "--fail", "--silent", "--show-error", "--proto", "=https",
                    "--max-time", "15", "--max-filesize", str(limit), "--output", str(dest), url],
                   stdin=subprocess.DEVNULL, check=True, timeout=16)
    assert 0 < dest.stat().st_size <= limit

for name in src["directFilePins"]:
    assert all(re.fullmatch(r"[A-Za-z0-9_.-]+", x) and x not in (".", "..") for x in name.split("/"))
for row in pins["npm"].values():
    assert row["url"].startswith("https://registry.npmjs.org/") and re.fullmatch(r"https://registry\.npmjs\.org/[A-Za-z0-9.@_/-]+\.tgz", row["url"])
    assert ".." not in row["url"].split("/")
if mode == "verify":
    subprocess.run(["/usr/bin/python3", "-I", "-B", str(here / "verify-inputs.py"),
                    "--source", str(incoming / "source"), "--tarballs", str(incoming / "tarballs"),
                    "--out", str(root / "installer-stage")], check=True, timeout=30)
else:
    with ThreadPoolExecutor(max_workers=6) as pool:
        if mode == "source":
            tasks = [pool.submit(fetch, "https://raw.githubusercontent.com/brucerry/embedded-linux-diagnostic-hub/"
                                 + src["commit"] + "/" + name, incoming / "source" / name, 1_000_000)
                     for name in src["directFilePins"]]
        else:
            tasks = [pool.submit(fetch, row["url"], incoming / "tarballs" / f"{i:02}.tgz", 5_000_000)
                     for i, (_, row) in enumerate(sorted(pins["npm"].items()))]
        for task in tasks:
            task.result()
    print(f"Downloaded {len(tasks)} pinned {mode} inputs; digests are checked separately.")
