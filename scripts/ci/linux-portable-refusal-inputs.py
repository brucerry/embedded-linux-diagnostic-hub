"""Extract only the four exact locked npm archives for the installer regression."""
import base64
import hashlib
import io
import json
import pathlib
import sys
import tarfile
import urllib.request

packages = ("rolldown", "@rolldown/binding-linux-x64-gnu", "@rolldown/pluginutils", "semver")
cwd = pathlib.Path.cwd()
lock = json.loads((cwd / "package-lock.json").read_bytes())["packages"]
cache = pathlib.Path(sys.argv[1]) if len(sys.argv) == 2 else None
assert len(sys.argv) in (1, 2)
assert not (cwd / "node_modules").exists()
for name in packages:
    pin = lock["node_modules/" + name]
    leaf = name.split("/")[-1]
    filename = f"{leaf}-{pin['version']}.tgz"
    url = f"https://registry.npmjs.org/{name}/-/{filename}"
    assert pin["resolved"] == url
    if cache is not None:
        raw = (cache / f"{name.replace('/', '+')}-{pin['version']}.tgz").read_bytes()
    else:
        with urllib.request.urlopen(url, timeout=25) as response:
            assert response.geturl() == url
            raw = response.read(32 * 1024 * 1024 + 1)
    assert 0 < len(raw) <= 32 * 1024 * 1024
    integrity = "sha512-" + base64.b64encode(hashlib.sha512(raw).digest()).decode()
    assert integrity == pin["integrity"], name
    root = cwd / "node_modules" / name
    root.mkdir(parents=True, exist_ok=False)
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as archive:
        for member in archive:
            components = member.name.split("/")
            assert components[0] == "package" and len(components) > 1
            assert all(x not in ("", ".", "..") for x in components)
            dest = root.joinpath(*components[1:])
            if member.isdir():
                dest.mkdir(parents=True, exist_ok=True)
                continue
            assert member.isfile() and member.size <= 64 * 1024 * 1024
            dest.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(member) as data, dest.open("xb") as out:
                out.write(data.read())
