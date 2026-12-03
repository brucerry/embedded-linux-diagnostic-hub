"""Build an exact five-member archive for an already verified macOS shutdown receipt."""
import hashlib,json,re,sys,zipfile
from pathlib import Path


def require(c):
    if not c:
        raise ValueError("macOS custody inputs do not bind to native shutdown")


def read_small(path,limit):
    require(not path.is_symlink() and path.is_file() and 0 < path.stat().st_size<=limit)
    with path.open("rb") as f:
        result=f.read(limit+1)
    require(0 < len(result)<=limit)
    return result


def hash_file(path,cap):
    require(not path.is_symlink() and path.is_file() and 0 < path.stat().st_size<=cap)
    digest=hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda:f.read(1048576),b""):
            digest.update(b)
    return digest.hexdigest()


def bind(root,arch,source,proof,expected_run,expected_commit,helper):
    require(arch in ("x64","arm64") and re.fullmatch("[a-f0-9]{40}",source)!=None)
    require(proof.get("arch")==arch and proof.get("source")==source and proof.get("runId")==expected_run and proof.get("controller")==expected_commit)
    require(proof.get("appShutdownWitness") is True and proof.get("nativeInstallObserved") is True and
            proof.get("gatekeeperQualified") is False and proof.get("releaseAcceptance") is False)
    require(type(proof.get("helpersObserved")) is int and 1<=proof["helpersObserved"]<=95)
    arc="Diagnostic-Hub-macos-"+arch+".zip"
    payload=root/arc
    sha=hash_file(payload,536870912)
    info_path=root/("macos-build-info-"+arch+".json")
    manifest=json.loads(read_small(info_path,32768))
    require(sha==manifest.get("sha256")==proof.get("archiveSHA256") and manifest.get("commit")==source and manifest.get("arch")==arch and manifest.get("version")=="0.6.0")
    require(manifest.get('notarized') is False and manifest.get("gatekeeperDownloadedAppQualified") is False)
    identity=manifest.get('payloadIdentity')
    require(type(identity) is dict and all(re.fullmatch("[a-f0-9]{64}",proof.get(k,"")) and identity.get(k)==proof[k] for k in ("executableSHA256","asarSHA256")))
    sidecar=root/(arc+".sha256")
    require(read_small(sidecar,256)==(sha+"  "+arc+"\n").encode())
    helper_path=root/"download-run-macos.sh"
    require(hash_file(helper_path,262144)==helper)
    helper_sha=root/(helper_path.name+".sha256")
    require(read_small(helper_sha,256)==(helper+"  "+helper_path.name+"\n").encode())
    return {arc:payload,sidecar.name:sidecar,info_path.name:info_path,helper_path.name:helper_path,
            helper_sha.name:helper_sha}


def pack(root,arch,source,receipt_path,run,controller,helper,out):
    proof=json.loads(read_small(receipt_path,4096))
    paths=bind(root,arch,source,proof,run,controller,helper)
    paths["installed-shutdown-receipt.json"]=receipt_path
    with zipfile.ZipFile(out,"x",compression=zipfile.ZIP_STORED) as z:
        for name,p in paths.items():z.write(p,arcname=name)
    with zipfile.ZipFile(out) as z:
        require(sorted(z.namelist())==sorted(paths))
        for name,p in paths.items():
            with z.open(name) as f:
                h=hashlib.sha256()
                for b in iter(lambda:f.read(1048576),b""):h.update(b)
            require(h.hexdigest()==hash_file(p,536870912))
    return proof


if __name__=="__main__":
    root,arch,source,receipt,run,controller,helper,out=sys.argv[1:]
    print(json.dumps(pack(Path(root),arch,source,Path(receipt),run,controller,helper,Path(out))))
