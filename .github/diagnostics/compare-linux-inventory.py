import hashlib
import json
import pathlib
import sys
import tarfile


def record(archive):
    rows = {}
    with tarfile.open(archive, "r|gz") as stream:
        for member in stream:
            assert member.name not in rows and len(rows) < 128
            assert member.isfile() or member.isdir()
            assert 0 <= member.size < 400 * 1024**2
            digest = None
            if member.isfile():
                h = hashlib.sha256()
                f = stream.extractfile(member)
                for chunk in iter(lambda: f.read(1024 * 1024), b""):
                    h.update(chunk)
                digest = h.hexdigest()
            rows[member.name] = {
                "mode": member.mode, "type": member.type.decode(),
                "bytes": member.size, "sha256": digest,
            }
    assert 1 <= len(rows) < 128
    return rows


reference = pathlib.Path(sys.argv[1])
current = record(sys.argv[2])
if len(sys.argv) == 4 and sys.argv[3] == "--record":
    with reference.open("x") as f:
        f.write(json.dumps(current, indent=2, sort_keys=True) + "\n")
else:
    assert len(sys.argv) == 3
    expected = json.loads(reference.read_text())
    differences = [
        {"path": p, "local": expected.get(p), "runner": current.get(p)}
        for p in sorted(expected.keys() | current.keys())
        if expected.get(p) != current.get(p)
    ]
    print(json.dumps({"local_members": len(expected), "runner_members": len(current),
                      "changed_count": len(differences), "first_changes": differences[:16]},
                     sort_keys=True))
