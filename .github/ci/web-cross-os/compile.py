"""Compile one exact review source; no npm, packaging or release authority."""
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys

root, work, node, pins = (Path(p).resolve(strict=True) for p in sys.argv[1:])
assert (sys.platform, os.uname().machine) in (("darwin", "arm64"), ("linux", "x86_64"))
assert root.parent == work and root.name == "candidate"
assert not (root / ".git").exists()
out, temp = work / "out", work / "temp"
vite = root / "node_modules" / ".vite-temp"
for p in (out, temp, vite):
    p.mkdir(mode=0o700)
assert node.is_file() and os.access(node, os.X_OK)
assert subprocess.check_output([node, "--version"], timeout=3) == b"v24.21.0\n"
profile = work / "compile.sb"
rules = ["(version 1)", "(allow default)", "(deny network*)", "(deny file-write*)"]
for p in (out, temp, vite):
    rules.append(f"(allow file-write* (subpath {json.dumps(str(p))}))")
profile.write_text("\n".join(rules) + "\n", encoding="ascii")
build = [node, root / "node_modules/vite/bin/vite.js",
         "build", "--config", root / "vite.config.mts", "--mode", "web", "--outDir", out]
if sys.platform == "darwin":
    cmd = ["/usr/bin/sandbox-exec", "-f", profile, *build]
else:
    writable_cache = work / "vite-cache"
    writable_cache.mkdir(mode=0o700)
    enter = Path(__file__).with_name("linux-build.sh").resolve(strict=True)
    cmd = ["/usr/bin/unshare", "--user", "--map-root-user", "--net", "--pid", "--fork",
           "--mount", "--mount-proc", "/bin/bash", enter, root, writable_cache, vite, *build]
env = {"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8",
       "TZ": "UTC", "NODE_ENV": "production", "WEB_BASE_PATH": "./",
       "HOME": str(temp), "TMPDIR": str(temp) + "/"}
with subprocess.Popen(cmd, cwd=root, env=env, start_new_session=True, stdin=subprocess.DEVNULL,
                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as proc:
    try:
        assert proc.wait(timeout=50) == 0, "Vite in selected platform isolation returned nonzero"
        try:
            os.killpg(proc.pid, 0)
        except ProcessLookupError:
            pass
        else:
            raise RuntimeError("compiler process group still exists")
    finally:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        proc.wait(timeout=5)
(work / "compile-complete").touch(exist_ok=False)
inventory = []
for p in sorted(out.rglob("*")):
    assert not p.is_symlink()
    if p.is_dir():
        continue
    assert len(inventory) < 100 and p.is_file() and 0 < p.stat().st_size < 8 * 1024 ** 2
    rel = p.relative_to(out).as_posix()
    assert re.fullmatch(r"[A-Za-z0-9_./-]{1,300}", rel)
    data = p.read_bytes()
    inventory.append({"path": rel, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
inventory.sort(key=lambda row: row["path"])
(work / "inventory.json").write_text(json.dumps(inventory, sort_keys=True) + "\n")
expected = json.loads(pins.read_text())
actual = {p["path"]: p for p in inventory}
assert len(expected) == 16
assert all(actual.get(p["path"]) == p for p in expected), "cross-platform startup bytes differ"
(work / "startup-matched").touch(exist_ok=False)
