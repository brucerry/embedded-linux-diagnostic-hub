"""Check all twenty private component receipts without promoting a policy."""
import hashlib,json,re,sys
from pathlib import Path

FROZEN="56227b49468dab61d691a453a4bc09b668dfeae128b001ef7f878e04680d5585"
def need(x,reason):
    if not x: raise ValueError(reason)
def read(path):
    need(not path.is_symlink() and path.is_file(),"missing-receipt")
    with path.open("rb") as f:
        data=f.read(8*1024*1024+1)
    need(0<len(data)<=8*1024*1024,"unbounded-receipt")
    return data,json.loads(data)
def sha(b):
    return hashlib.sha256(b).hexdigest()
def only_dir(root,pattern):
    items=sorted(root.iterdir())
    need(len(items)==1 and not items[0].is_symlink() and items[0].is_dir()
         and re.fullmatch(pattern,items[0].name),"unexpected-receipt-layout")
    return items[0]
def validate(root):
    batch=only_dir(root,r"calibration-[A-Za-z0-9]{6}")
    b,p=read(batch/"policy-review.json")
    need(p.get("status")=="unreviewed-component-calibration-collection"
         and p.get("reviewed") is False and "ceilings" in p and p["ceilings"] is None,"review-not-unreviewed")
    need((p.get("runtime"),p.get("sourceSHA256"),p.get("profile"),p.get("payloadBytes"),p.get("gcMode"),p.get("observerMode"))==
         ("linux/x64/v24.22.3",FROZEN,"fast",1048576,"forced-diagnostic","sampled"),"unexpected-config")
    sampled=[]
    control=[]
    for i in range(10):
        for mode,observer,listref in (("sampled","sampled",sampled),("no-sampler","disabled",control)):
            leaf=only_dir(batch/f"{i}-{mode}",r"none-[A-Za-z0-9]{6}")
            raw,m=read(leaf/"measurement.json")
            _,parent=read(leaf/"receipt.json")
            need(type(parent) is dict,"invalid-parent-receipt")
            c=m["config"]
            need((c.get("platform"),c.get("arch"),c.get("node"),c.get("sourceSHA256"),c.get("profile"),c.get("payloadBytes"),c.get("gcMode"))==
                 ("linux","x64","v24.22.3",FROZEN,"fast",1048576,"forced-diagnostic"),"mixed-config")
            need(c.get("runtimeIdentity")==p.get("runtimeIdentity") and c["contract"].get("observer")==observer
                 and c["contract"]|{"observer":"sampled"}==p["contract"],"mixed-runtime-or-observer")
            listref.append(sha(raw))
    need(p.get("cleanRuns")==sampled and p.get("unsampledReceiptSHA256s")==control
         and len(set(sampled+control))==20,"receipt-list-mismatch")
    return {"kind":"hosted-node-component-calibration","source":FROZEN,"matched_pairs":10,
            "policy_sha256":sha(b),"reviewed":False,"packaged_acceptance":False,"release_acceptance":False}
if __name__=="__main__":
    print("::notice title=Hosted Node component collection::"+json.dumps(validate(Path(sys.argv[1])),sort_keys=True))
