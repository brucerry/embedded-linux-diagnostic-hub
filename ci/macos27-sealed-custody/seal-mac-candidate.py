#!/usr/bin/env python3
"""Seal one verified test ZIP to one pinned recipient. No launch or release authority."""
import hashlib, json, os, re, stat, subprocess, sys, tempfile
from pathlib import Path

SOURCE = "84eaa2f27949c3964950bea0f371b512aab75d91"
TREE = "e7fc38f30ae099fb966899d8881c383d4e77393b"
def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def owned(path, limit):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        before = os.fstat(f.fileno())
        require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1 and before.st_uid == os.getuid()
                and 0 < before.st_size <= limit and before.st_mode & 0o022 == 0, "unsafe input")
        data = f.read(limit + 1)
        after = os.fstat(f.fileno())
        sig = lambda s: (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns)
        require(len(data) == before.st_size and sig(before) == sig(after) == sig(path.lstat()), "changed input")
        return data

def seal(release, output, public_key, recipient, run, attempt, controller):
    require(bool(re.fullmatch(r"[1-9][0-9]{0,18}", run)) and attempt == "1"
        and bool(re.fullmatch(r"[0-9a-f]{40}", controller))
        and bool(re.fullmatch(r"[A-F0-9]{40}", recipient)), "run or recipient unbound")
    require(output.is_dir() and output.resolve() == output.absolute() and output.stat().st_uid == os.getuid()
        and output.stat().st_mode & 0o077 == 0 and not list(output.iterdir()), "output must be empty and private")
    name = "Diagnostic-Hub-macos-arm64.zip"
    archive = owned(release/name, 268435456)
    archive_digest = hashlib.sha256(archive).hexdigest()
    info = json.loads(owned(release/"macos-build-info-arm64.json", 16384))
    require(info.get("arch") == "arm64" and info.get("version") == "0.6.0"
        and info.get("source") == SOURCE == info.get("commit") and info.get("asset") == name
        and info.get("sha256") == archive_digest and info.get("signature") == "ad-hoc"
        and info.get("notarized") is False and info.get("gatekeeperDownloadedAppQualified") is False,
        "archive manifest does not bind exact unqualified target")
    require(owned(release/(name+".sha256"),256).decode() == f"{archive_digest}  {name}\n", "checksum sidecar mismatch")
    key = owned(public_key, 65536)
    with tempfile.TemporaryDirectory(prefix="hub-seal-gpg-") as tg:
        cmd = ["gpg","--homedir",tg,"--batch","--no-tty","--no-options"]
        result = subprocess.run(cmd+["--with-colons","--import-options","show-only","--dry-run","--import"],
                                input=key,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,check=True,timeout=20)
        rows = [row.split(":") for row in result.stdout.decode("utf-8").splitlines()]
        primary = [rows[i+1][9] for i,row in enumerate(rows) if row[0]=="pub" and i+1<len(rows) and rows[i+1][0]=="fpr"]
        require(len([row for row in rows if row[0]=="pub"])==1 and primary == [recipient], "public key fingerprint mismatch")
        require(not any(row[0] in ("sec","ssb") for row in rows), "public key data required")
        subprocess.run(cmd+["--import"],input=key,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True,timeout=20)
        sealed = output/"hub-mac-arm64-candidate.zip.gpg"
        subprocess.run(cmd+["--trust-model","always","--compress-algo","none","--recipient",recipient,"--output",str(sealed),"--encrypt"],
                       input=archive,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True,timeout=180)
    protected = owned(sealed, 269484032)
    require(protected != archive, "non-encrypted output")
    proof = {"schema":1,"source":SOURCE,"tree":TREE,"controller":controller,"runId":run,"runAttempt":1,
        "arch":"arm64","archiveName":name,"archiveSHA256":archive_digest,"archiveBytes":len(archive),
        "ciphertextSHA256":hashlib.sha256(protected).hexdigest(),"ciphertextBytes":len(protected),
        "recipientFingerprint":recipient,"firstOpenVerified":False,"releaseAcceptance":False}
    with (output/"mac-custody-receipt.json").open("x") as f:
        f.write(json.dumps(proof,sort_keys=True)+"\n")
        f.flush();os.fsync(f.fileno())

if __name__ == "__main__":
    try:
        if len(sys.argv) != 8:
            raise ValueError("expected release output public-key fingerprint run attempt controller")
        seal(*(Path(p) for p in sys.argv[1:4]),*sys.argv[4:])
    except (ValueError,OSError,subprocess.SubprocessError) as e:
        print(f"Mac custody refused: {e}",file=sys.stderr)
        raise SystemExit(1)
