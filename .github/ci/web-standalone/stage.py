"""Stage only the exact locally reviewed Web renderer plus source reader; no npm scripts."""
import argparse
import base64
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile


def stage(root, cache, fetch):
    here = Path(__file__).resolve().parent
    pins = json.loads((here / "inputs.json").read_text())
    data = (root / "package-lock.json").read_bytes()
    assert hashlib.sha256(data).hexdigest() == pins["lockSHA256"]
    lock = json.loads(data)["packages"]
    packages = pins["packages"]
    assert len(packages) == 24
    for name, pin in sorted(packages.items()):
        assert re.fullmatch(r"(?:@[a-z0-9_.-]+/)?[a-z0-9_.-]+", name)
        assert not name.startswith(".") and "/." not in name
        lockpin = lock["node_modules/" + name]
        assert (pin["version"], pin["integrity"], pin["url"]) == (
            lockpin["version"], lockpin["integrity"], lockpin["resolved"])
        leaf = name.rsplit("/", 1)[-1]
        assert pin["url"] == f"https://registry.npmjs.org/{name}/-/{leaf}-{pin['version']}.tgz"
        file = cache / (name.replace("/", "+") + "-" + pin["version"] + ".tgz")
        if fetch:
            assert not file.exists()
            subprocess.run(["/usr/bin/curl", "--fail", "--silent", "--show-error",
                            "--proto", "=https", "--max-time", "25", "--max-filesize",
                            "12000000", pin["url"], "-o", str(file)], check=True)
        assert file.is_file() and not file.is_symlink() and 0 < file.stat().st_size <= 12000000
        content = file.read_bytes()
        assert pin["integrity"] == "sha512-" + base64.b64encode(hashlib.sha512(content).digest()).decode()
        if "sha256" in pin:
            assert len(content) == pin["bytes"] and hashlib.sha256(content).hexdigest() == pin["sha256"]
    mods = root / "node_modules"
    mods.mkdir(mode=0o755)
    for name, pin in sorted(packages.items()):
        file = cache / (name.replace("/", "+") + "-" + pin["version"] + ".tgz")
        out = mods / name
        out.mkdir(parents=True)
        seen, expanded = set(), 0
        with tarfile.open(file, "r:gz") as archive:
            for row in archive:
                assert len(seen) < 5000 and row.name.startswith("package/")
                relative = row.name.removeprefix("package/")
                path = PurePosixPath(relative)
                assert str(path) == relative and not path.is_absolute() and ".." not in path.parts
                assert path not in seen and (row.isreg() or row.isdir())
                seen.add(path)
                dest = out.joinpath(*path.parts)
                if row.isdir():
                    dest.mkdir(parents=True, exist_ok=True)
                    continue
                assert 0 <= row.size <= 48 * 1024 ** 2
                expanded += row.size
                assert expanded <= 64 * 1024 ** 2
                dest.parent.mkdir(parents=True, exist_ok=True)
                with dest.open("xb") as target:
                    part = archive.extractfile(row).read(row.size + 1)
                    assert len(part) == row.size
                    target.write(part)
        assert (out / "package.json").is_file()
    assert set(child.name for child in mods.iterdir()) == {n.split("/")[0] for n in packages}
    print("Pinned standalone Web runtime input packages staged:", len(packages))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("root", type=Path)
    p.add_argument("cache", type=Path)
    p.add_argument("--fetch", action="store_true")
    args = p.parse_args()
    stage(args.root.resolve(strict=True), args.cache.resolve(strict=True), args.fetch)
