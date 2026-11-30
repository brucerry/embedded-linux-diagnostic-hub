"""Stage only verified installer inputs. Never run package hooks or commands."""
import argparse
import base64
import hashlib
import io
import json
from pathlib import Path
import re
import tarfile

def require(test, message):
    if not test:
        raise ValueError(message)

def write_new(root, relative, data):
    out = root / relative
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("xb") as f:
        f.write(data)

def sane(name):
    return isinstance(name, str) and all(
        x not in (".", "..") and re.fullmatch(r"[A-Za-z0-9_.@+~-]+", x)
        for x in name.split("/"))

def bounded(path, limit):
    with path.open("rb") as f:
        raw = f.read(limit + 1)
    require(0 < len(raw) <= limit, f"invalid length for {path.name}")
    return raw

def package_files(raw):
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r|gz") as bundle:
        seen = set()
        size = 0
        for member in bundle:
            name = member.name
            require(sane(name) and (name == "package" or name.startswith("package/")), "package path")
            require(name not in seen and len(seen) < 10000, "duplicate or excessive package members")
            seen.add(name)
            if member.isdir():
                require(member.size == 0, "nonempty directory member")
                continue
            require(member.isfile() and not member.issparse() and name.startswith("package/"), "nonregular package member")
            rel = name[len("package/"):]
            require("node_modules" not in rel.split("/"), "pre-bundled module not allowed")
            size += member.size
            require(0 <= member.size <= 16_000_000 and size <= 40_000_000, "expanded package budget")
            file = bundle.extractfile(member)
            data = file.read(member.size + 1)
            require(len(data) == member.size, "short archive member")
            yield rel, data

def main():
    p = argparse.ArgumentParser()
    for key in ("source", "tarballs", "out"):
        p.add_argument("--"+key, required=True, type=Path)
    a = p.parse_args()
    pins = json.loads(Path(__file__).with_name("pins.json").read_bytes())
    source = pins["source"]
    npm = pins["npm"]
    require(len(source["directFilePins"]) == 29 and len(npm) == 18, "pin cardinality")
    a.out.mkdir(mode=0o700)
    receipt = {"source": source["commit"], "tree": source["tree"], "sourceFiles": {}, "packages": {},
               "installerRan": False, "productBuilt": False}
    for rel, expected in source["directFilePins"].items():
        require(sane(rel), "invalid source path")
        raw = bounded(a.source / rel, 1_000_000)
        require(hashlib.sha256(raw).hexdigest() == expected, "source integrity: "+rel)
        write_new(a.out / "source", rel, raw)
        receipt["sourceFiles"][rel] = expected
    for i, (rel, item) in enumerate(sorted(npm.items())):
        require(sane(rel) and rel.startswith("node_modules/"), "package installation path")
        raw = bounded(a.tarballs / f"{i:02d}.tgz", 5_000_000)
        sri = "sha512-"+base64.b64encode(hashlib.sha512(raw).digest()).decode("ascii")
        require(sri == item["integrity"], "package integrity: "+rel)
        name = rel.split("node_modules/")[-1]
        count = 0
        descriptor = None
        for tail, data in package_files(raw):
            if tail == "package.json":
                descriptor = json.loads(data)
            write_new(a.out / rel, tail, data)
            count += 1
        require(descriptor and descriptor["name"] == name and descriptor["version"] == item["version"], "package identity: "+rel)
        receipt["packages"][rel] = {"bytes": len(raw), "files": count, "sha256": hashlib.sha256(raw).hexdigest()}
    write_new(a.out, "receipt.json", (json.dumps(receipt, sort_keys=True, indent=2)+"\n").encode())
    print(f"Verified {len(receipt['sourceFiles'])} source files and {len(receipt['packages'])} archives. No installer executed.")

if __name__ == "__main__":
    main()
