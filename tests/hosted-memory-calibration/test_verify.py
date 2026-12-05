import json,tempfile,unittest
from pathlib import Path
from verify import FROZEN,sha,validate

def dump(path,value):
    raw=json.dumps(value,separators=(",",":")).encode()
    path.write_bytes(raw)
    return sha(raw)
def model(p):
    b=p/"calibration-A12bc9"; b.mkdir()
    cfg=dict(platform="linux",arch="x64",node="v24.22.3",sourceSHA256=FROZEN,profile="fast",
             payloadBytes=1048576,gcMode="forced-diagnostic",runtimeIdentity={"id":"fixture"},
             contract={"observer":"sampled"})
    policy=dict(cfg,runtime="linux/x64/v24.22.3",observerMode="sampled",reviewed=False,ceilings=None,
                status="unreviewed-component-calibration-collection",cleanRuns=[],unsampledReceiptSHA256s=[])
    for i in range(10):
        for mode,observer,key in (("sampled","sampled","cleanRuns"),("no-sampler","disabled","unsampledReceiptSHA256s")):
            r=b/f"{i}-{mode}"/"none-A12bc9"; r.mkdir(parents=True)
            policy[key].append(dump(r/"measurement.json",{"config":dict(cfg,contract=dict(observer=observer)),"marker":[i,mode]}))
            dump(r/"receipt.json",{})
    pfile=b/"policy-review.json";dump(pfile,policy)
    return b,pfile,policy
class Verify(unittest.TestCase):
    def test_complete_stays_unreviewed(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t); model(p); result=validate(p)
            self.assertFalse(result["packaged_acceptance"])
            self.assertFalse(result["reviewed"])
            self.assertEqual(result["matched_pairs"],10)
    def test_refuses_policy_promotion(self):
        for k,v in (("reviewed",True),("ceilings",{"heap":123})):
            with tempfile.TemporaryDirectory() as t,self.subTest(k=k):
                p=Path(t); _,f,x=model(p); x[k]=v; dump(f,x)
                with self.assertRaisesRegex(ValueError,"review-not-unreviewed"):validate(p)
    def test_missing_child_and_changed_measurement(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t); b,f,x=model(p); r=b/"0-no-sampler"/"none-A12bc9"/"measurement.json"
            original=r.read_bytes()
            r.write_bytes(original+b"\n")
            with self.assertRaisesRegex(ValueError,"receipt-list-mismatch"):validate(p)
            r.unlink()
            with self.assertRaisesRegex(ValueError,"missing-receipt"):validate(p)
    def test_wrong_observer_rejected_even_if_hash_updated(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t); b,f,x=model(p); r=b/"0-no-sampler"/"none-A12bc9"/"measurement.json"
            m=json.loads(r.read_bytes());m["config"]["contract"]["observer"]="sampled"
            x["unsampledReceiptSHA256s"][0]=dump(r,m);dump(f,x)
            with self.assertRaisesRegex(ValueError,"mixed-runtime-or-observer"):validate(p)
