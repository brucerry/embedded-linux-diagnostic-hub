"""Join actual isolated startup to the same-job source and Web archive proof."""
import hashlib, json, os, pathlib, stat, subprocess, sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from memory_sample import validate

ARCHIVE = {"name": "Diagnostic-Hub-Web-0.6.0.zip", "bytes": 474308,
           "sha256": "52d999bc69ee212064e8a77a21f8b60a2c9b1b336da4595363665c7e867f6a43"}


def exact(path, cap):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        st = os.fstat(f.fileno())
        assert stat.S_ISREG(st.st_mode) and 0 < st.st_size <= cap
        buf = f.read(cap+1)
        after = os.fstat(f.fileno())
    identity = lambda s: (s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
    assert len(buf)==st.st_size and identity(st)==identity(after)==identity(path.lstat())
    return buf


def bind(out, proof):
    env = os.environ
    assert env["RUNNER_ENVIRONMENT"] == "github-hosted"
    assert env["GITHUB_REF"] == "refs/heads/review/v060-web-hosted-producer"
    assert env["GITHUB_RUN_ATTEMPT"] == "1" and env["GITHUB_JOB"] == "hosted-web"
    commit, tree = (subprocess.check_output(["git","rev-parse",ref],text=True,timeout=3).strip()
                    for ref in ("HEAD","HEAD^{tree}"))
    assert commit == env["GITHUB_SHA"]
    context = {"scope":"web","version":"0.6.0","sourceCommit":commit,"sourceTree":tree,
               "runId":env["GITHUB_RUN_ID"],"runAttempt":"1","jobKey":"hosted-web"}
    observer = {"runId":context["runId"],"runAttempt":"1","jobId":env["HUB_CHECK_RUN_ID"],
                "toolingCommit":commit}
    sha = lambda b: hashlib.sha256(b).hexdigest()
    pre = exact(out/"resource-input-preflight.json",16384)
    assert json.loads(pre) == {"schemaVersion":1,"kind":"hosted-web-resource-input-preflight",
          "context":context,"observer":observer,"archive":ARCHIVE,
          "checksumSHA256":sha(exact(out/(ARCHIVE["name"]+".sha256"),1024)),
          "buildRecordSHA256":sha(exact(out/"web-build.json",16*1024**2)),
          "browserExecutableAdmitted":False,"resourceMeasured":False,"releaseAcceptance":False}
    assert sha(exact(out/ARCHIVE["name"],ARCHIVE["bytes"])) == ARCHIVE["sha256"]
    raw = exact(proof,16384)
    v = json.loads(raw)
    assert v["archiveSHA256"] == ARCHIVE["sha256"] and v["productStartupObserved"] is True
    assert v["rendererEvidenceConsistent"] is True and v["wholeNamespaceEmpty"] is True
    assert v["releaseAcceptance"] is False and v["environmentBound"] is False
    assert v["memoryScope"]=="complete-owned-browser-descendant-census"
    assert validate(v["memorySamples"],v["observedRenderers"])
    identities = [[r["role"],r["pid"],r["start"]] for r in v["memorySamples"][0]["rows"]]
    assert v["processIdentitySHA256"] == sha(json.dumps(identities,separators=(",",":")).encode())
    samples=tuple({k:s[k] for k in ("selectedPssKiB","selectedRssKiB")} for s in v["memorySamples"])
    sample_bytes=json.dumps(v["memorySamples"],sort_keys=True,separators=(",",":")).encode()
    return {"kind":"hosted-exact-web-startup-smoke", "memorySamplesSHA256":sha(sample_bytes),
            "memoryScope":v["memoryScope"],"processIdentitySHA256":v["processIdentitySHA256"],"ownedTreeMemoryKiB":samples,"context":context,"observer":observer,
            "archiveSHA256":ARCHIVE["sha256"],"preflightSHA256":sha(pre),"browserProofSHA256":sha(raw),
            "productStartupObserved":True,"resourceQualification":False,"releaseAcceptance":False}


if __name__ == "__main__":
    assert len(sys.argv)==3
    print(json.dumps(bind(pathlib.Path(sys.argv[1]),pathlib.Path(sys.argv[2])),sort_keys=True))
