"""Create a fresh, reviewed SSH dependency overlay; never patch the source install."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def sha(data):
    return hashlib.sha256(data).hexdigest()


def inventory(path):
    rows = {}
    for p in sorted(path.rglob("*")):
        if p.is_symlink() or not (p.is_file() or p.is_dir()):
            raise ValueError("input contains an unsupported file type")
        if p.is_file():
            if len(rows) >= 1000 or p.stat().st_size > 2 * 1024 * 1024:
                raise ValueError("dependency exceeds inventory bounds")
            rows[p.relative_to(path).as_posix()] = sha(p.read_bytes())
    return rows


def stage(source, parent, contract, patch):
    package = source / "node_modules" / "ssh2"
    if source.resolve(strict=True) != source or package.resolve(strict=True) != package or not package.is_dir():
        raise ValueError("expected a real clean checkout and dependency directory")
    if parent.resolve(strict=True) != parent or not parent.is_dir():
        raise ValueError("expected a real private staging parent")
    if parent.stat().st_uid != os.getuid() or parent.stat().st_mode & 0o077:
        raise ValueError("staging parent is not private")
    out = parent / "ssh2"
    if out.exists() or out.is_symlink():
        raise ValueError("desktop overlay already exists")
    lock = (source / "package-lock.json").read_bytes()
    if sha(lock) != contract["lock_sha256"] or json.loads(lock)["packages"]["node_modules/ssh2"] != contract["lock_entry"]:
        raise ValueError("locked SSH dependency differs")
    if sha(patch.read_bytes()) != contract["patch_sha256"]:
        raise ValueError("patch digest differs")
    if set(contract["files"]) != {"lib/Channel.js", "lib/client.js"}:
        raise ValueError("unexpected review patch scope")
    stock = inventory(package)
    if sha(json.dumps(stock, sort_keys=True, separators=(",", ":")).encode()) != contract["stock_inventory_sha256"]:
        raise ValueError("stock package inventory differs")
    if any(stock.get(name) != spec["stock"] for name, spec in contract["files"].items()):
        raise ValueError("stock SSH source differs")
    work = Path(tempfile.mkdtemp(prefix=".ssh2-overlay-", dir=parent))
    try:
        staged = work / "ssh2"
        shutil.copytree(package, staged)
        if inventory(staged) != stock:
            raise ValueError("stock package changed during copy")
        for flags in (["--check"], []):
            r = subprocess.run(["git", "-c", "apply.whitespace=warn", "apply", *flags, "--", str(patch)],
                               cwd=staged, capture_output=True, timeout=7, check=False,
                               env={"PATH": "/usr/bin:/bin", "LC_ALL": "C", "GIT_CONFIG_NOSYSTEM": "1"})
            if r.returncode:
                raise ValueError("stock patch preflight or application refused")
        result = inventory(staged)
        if stock.keys() != result.keys():
            raise ValueError("patch changed package membership")
        changed = {name for name in stock if stock[name] != result[name]}
        if changed != set(contract["files"]) or any(result[name] != contract["files"][name]["review"] for name in changed):
            raise ValueError("patched SSH bytes differ")
        if inventory(package) != stock:
            raise ValueError("source dependency changed during staging")
        staged.rename(out)
        return {"stock_unchanged": True, "files": len(stock), "changed": sorted(changed),
                "lock_sha256": sha(lock), "patch_sha256": contract["patch_sha256"]}
    finally:
        shutil.rmtree(work)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("private_parent", type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    try:
        result = stage(args.source, args.private_parent, json.loads((root / "patch-contract.json").read_bytes()),
                       root / "ssh2-review.patch")
    except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
        parser.exit(2, f"Desktop SSH overlay refused: {exc}\n")
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
