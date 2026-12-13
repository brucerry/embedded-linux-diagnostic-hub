#!/usr/bin/env python3
"""Verify authorized custody readback against independent expected GitHub run data."""
import hashlib, json, os, re, stat, subprocess, sys, tempfile
from pathlib import Path

SOURCE = "84eaa2f27949c3964950bea0f371b512aab75d91"
TREE = "e7fc38f30ae099fb966899d8881c383d4e77393b"
NAME = "Diagnostic-Hub-macos-arm64.zip"
MAXIMUM = 268435456

def require(ok, message):
    if not ok:
        raise ValueError(message)

def regular(path, max_bytes):
    fd = os.open(path, os.O_RDONLY | os.O_CLOEXEC | os.O_NOFOLLOW | os.O_NONBLOCK)
    f = os.fdopen(fd, "rb")
    st = os.fstat(fd)
    try:
        require(stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and st.st_uid == os.getuid()
            and st.st_mode & 0o022 == 0 and 0 < st.st_size <= max_bytes, "invalid bounded custody file")
    except BaseException:
        f.close()
        raise
    return f, st

def digest(f, size):
    h = hashlib.sha256()
    count = 0
    for chunk in iter(lambda:f.read(65536),b""):
        h.update(chunk)
        count += len(chunk)
        require(count <= size, "custody input grew")
    require(count == size, "custody input was truncated")
    return h.hexdigest()

def strict_pairs(rows):
    result={}
    for k,v in rows:
        require(k not in result,"duplicate receipt field")
        result[k]=v
    return result

def verify(received, output, keyhome, expected_run, expected_controller, expected_recipient):
    require(re.fullmatch(r"[1-9][0-9]{0,18}", expected_run)
        and re.fullmatch(r"[0-9a-f]{40}", expected_controller)
        and re.fullmatch(r"[A-F0-9]{40}", expected_recipient), "missing independently verified identity")
    require(output.is_dir() and output.resolve() == output.absolute() and output.stat().st_uid==os.getuid()
        and output.stat().st_mode & 0o077 == 0 and not list(output.iterdir()), "output must be empty and private")
    require(keyhome.is_dir() and keyhome.resolve() == keyhome.absolute() and keyhome.stat().st_uid==os.getuid()
        and keyhome.stat().st_mode & 0o077 == 0, "key directory must be private")
    f, st=regular(received/"mac-custody-receipt.json",8192)
    with f:
        raw=f.read(8193)
        require(len(raw)==st.st_size,"receipt changed")
        r=json.loads(raw,object_pairs_hook=strict_pairs)
    expected={"schema":1,"source":SOURCE,"tree":TREE,"controller":expected_controller,
              "runId":expected_run,"runAttempt":1,"arch":"arm64","archiveName":NAME,
              "recipientFingerprint":expected_recipient,"firstOpenVerified":False,"releaseAcceptance":False}
    require(all(type(r.get(k)) is type(v) and r[k]==v for k,v in expected.items()),"receipt identity mismatch")
    limits={"archiveBytes":MAXIMUM,"ciphertextBytes":MAXIMUM+1048576}
    hashes=("archiveSHA256","ciphertextSHA256")
    require(set(r)==set(expected)|set(limits)|set(hashes),"unexpected receipt fields")
    require(all(type(r[k]) is int and 0<r[k]<=cap for k,cap in limits.items())
        and all(isinstance(r[k],str) and re.fullmatch(r"[0-9a-f]{64}",r[k]) for k in hashes),"invalid digest or byte bounds")
    f, st=regular(received/"hub-mac-arm64-candidate.zip.gpg",limits["ciphertextBytes"])
    with f, tempfile.TemporaryDirectory(prefix=".unsealed-",dir=output) as tmp:
        require(st.st_size==r["ciphertextBytes"] and digest(f,st.st_size)==r["ciphertextSHA256"],"ciphertext digest mismatch")
        f.seek(0)
        temp_file=Path(tmp)/NAME
        # Keep the decrypted output private and unpublished if any condition fails.
        subprocess.run(["gpg","--homedir",str(keyhome),"--batch","--no-tty","--no-options",
            "--max-output",str(r["archiveBytes"]),"--output",str(temp_file),"--decrypt"],
            stdin=f,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True,timeout=180)
        after=os.fstat(f.fileno())
        require((st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns,st.st_ctime_ns)==
            (after.st_dev,after.st_ino,after.st_size,after.st_mtime_ns,after.st_ctime_ns),"ciphertext changed during decryption")
        archive, st=regular(temp_file,MAXIMUM)
        with archive:
            require(st.st_size==r["archiveBytes"] and digest(archive,st.st_size)==r["archiveSHA256"],"plaintext digest mismatch")
        os.link(temp_file,output/NAME,follow_symlinks=False)
    print(json.dumps({"runId":expected_run,"controller":expected_controller,"source":SOURCE,"tree":TREE,
        "archiveSHA256":r["archiveSHA256"],"archiveBytes":r["archiveBytes"],"firstOpenVerified":False,"releaseAcceptance":False},sort_keys=True))

if __name__=="__main__":
    try:
        require(len(sys.argv)==7,"expected artifact output keyhome run controller recipient")
        verify(*(Path(p) for p in sys.argv[1:4]),*sys.argv[4:])
    except (ValueError,OSError,subprocess.SubprocessError) as e:
        print(f"Mac custody readback refused: {e}",file=sys.stderr)
        raise SystemExit(1)
