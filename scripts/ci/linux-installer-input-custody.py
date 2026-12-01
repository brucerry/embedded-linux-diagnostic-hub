"""Reacquire public inputs only. Never unpack to disk, install, execute, or upload."""
import argparse
import base64
import concurrent.futures
import hashlib
import json
import os
import pathlib
import re
import subprocess
import tarfile
import tempfile
import urllib.parse
import zipfile
from pathlib import Path

pins = Path(__file__).with_name("linux-installer-input-pins.json")
p = argparse.ArgumentParser()
p.add_argument("--plan", action="store_true")
args = p.parse_args()
rows = json.loads(pins.read_text())
assert rows["source"] == "8078fb5f83b4d87c70e9806b1f90881a5c26da05"
assert rows["tree"] == "e2b3d22a30a5a20be0c299a337dcf2144c13603d"
deps = rows["dependencies"]
assert len(deps) == 59
for key, v in deps.items():
    name = key.split("node_modules/")[-1]
    assert name == v["name"] and key.startswith("node_modules/")
    assert re.fullmatch(r"(?:(?:@[a-z0-9][a-z0-9._-]*)/)?[a-z0-9][a-z0-9._-]*", name)
    assert name not in {"ssh2", "esbuild", "app-builder-lib", "electron-builder", "cpu-features"}
    assert not name.startswith("@esbuild/")
    expected = f"https://registry.npmjs.org/{name}/-/{name.rsplit('/',1)[-1]}-{v['version']}.tgz"
    assert v["officialRegistryURL"] == expected
    assert len(base64.b64decode(v["sri"].removeprefix("sha512-"), validate=True)) == 64
    assert re.fullmatch(r"[0-9a-f]{64}", v["sha256"])
assert rows["node"]["officialURL"] == "https://nodejs.org/dist/v24.22.2/node-v24.22.2-linux-x64.tar.gz"
assert rows["electron"]["officialURL"] == "https://github.com/electron/electron/releases/download/v44.5.1/electron-v44.5.1-linux-x64.zip"
if args.plan:
    print("Validated 59 npm downloads and two upstream release bundle pins; no network or execution.")
    raise SystemExit(0)
assert os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted" and os.environ.get("RUNNER_ARCH") == "X64"

def acquire(v, output, hosts):
    cap = v.get("bytes", 80 * 1024**2)
    assert 0 < cap <= 150 * 1024**2
    response = subprocess.run([
        "curl", "--disable", "--proto", "=https", "--proto-redir", "=https",
        "--fail", "--silent", "--show-error", "--connect-timeout", "12",
        "--max-time", "130", "--max-filesize", str(cap), "--location", "--max-redirs", "3",
        "--output", str(output), "--write-out", "%{url_effective}", v.get("officialRegistryURL", v.get("officialURL"))
    ], text=True, stdout=subprocess.PIPE, check=True, timeout=135)
    dest = urllib.parse.urlsplit(response.stdout)
    assert dest.scheme == "https" and dest.hostname in hosts
    sha256, sha512 = hashlib.sha256(), hashlib.sha512()
    with output.open("rb") as f:
        for chunk in iter(lambda: f.read(2**20), b""):
            sha256.update(chunk)
            sha512.update(chunk)
    assert output.stat().st_size <= cap and sha256.hexdigest() == v["sha256"]
    if "bytes" in v:
        assert output.stat().st_size == v["bytes"]
    if "sri" in v:
        assert "sha512-" + base64.b64encode(sha512.digest()).decode() == v["sri"]

def validate_path(name):
    posix = pathlib.PurePosixPath(name)
    assert not posix.is_absolute() and ".." not in posix.parts and "\\" not in name
    return posix

def npm(i, v, scratch):
    path = scratch / f"input-{i}.tgz"
    acquire(v, path, {"registry.npmjs.org"})
    with tarfile.open(path, "r:gz") as t:
        roots, package, entries = set(), None, set()
        for member in t:
            name = validate_path(member.name)
            roots.add(name.parts[0])
            assert len(entries) < 12000 and name not in entries
            entries.add(name)
            assert member.isfile() or member.isdir()
            assert not member.mode & 0o7000
            if len(name.parts) == 2 and name.name == "package.json":
                assert member.isfile() and member.size <= 256 * 1024
                package = json.load(t.extractfile(member))
        assert len(roots) == 1 and package["name"] == v["name"] and package["version"] == v["version"]
    return path.stat().st_size

with tempfile.TemporaryDirectory(prefix="hub-linux-installer-input-") as work:
    scratch = Path(work)
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as tp:
        futures = [tp.submit(npm, i, v, scratch) for i,v in enumerate(deps.values())]
        npm_bytes = sum(f.result() for f in futures)
    node, electron = scratch/"node.tgz", scratch/"electron.zip"
    acquire(rows["node"], node, {"nodejs.org"})
    with tarfile.open(node, "r:gz") as t:
        members = {validate_path(m.name).as_posix() for m in t}
        assert "node-v24.22.2-linux-x64/bin/node" in members
    acquire(rows["electron"], electron, {"github.com", "release-assets.githubusercontent.com"})
    with zipfile.ZipFile(electron) as z:
        names = [validate_path(x).as_posix() for x in z.namelist()]
        assert len(names) == len(set(names)) and "electron" in names and "resources/default_app.asar" in names
    print(json.dumps({"npmArchivesVerified":len(futures),"npmBytesVerified":npm_bytes,
                      "officialNode":True,"officialElectron":True,"payloadsExecuted":False,
                      "artifactUploaded":False,"releaseAcceptance":False}))
