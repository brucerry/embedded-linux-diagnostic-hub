import hashlib, json, pathlib, subprocess, sys

source=pathlib.Path(sys.argv[1])
root=pathlib.Path(sys.argv[2])
head="84eaa2f27949c3964950bea0f371b512aab75d91"
tree="e7fc38f30ae099fb966899d8881c383d4e77393b"
assert subprocess.check_output(["git","-C",source,"rev-parse",head+"^{tree}"]).decode().strip()==tree
p=root/"tests/fixtures"
pins={
"src/features/automation/AutomationPage.tsx":"53c4e9f4d6348698e09ffad6a151aa87a1408d2c58207a6833b634223cae36e2",
"src/services/GatewayClient.ts":"2a6afabb730af05aa94d0c360735ca69deb0954f4f14976e29d41de380762351",
"src/features/automation/capture/ssh-stream-client.ts":"9608ff1c0c9c7c04eb1ee46287762bfeb8487a75184274976626a158d9f3d56f",
}
for name,h in pins.items():
    assert hashlib.sha256((root/name).read_bytes()).hexdigest()==h
    assert (root/name).read_bytes()==subprocess.check_output(["git","-C",source,"show",head+":"+name])
def replace1(s,a,b):
    assert s.count(a)==1,a
    return s.replace(a,b,1)
old=(p/"memory-product-instrument.ts").read_text()
start=replace1(old,"import { currentProductPinChanges }","import { currentProductPinChanges as priorPins }")
n="/** Exact accepted preimages;"
out=replace1(start,n,"const currentProductPinChanges: Readonly<Record<string,string>> = Object.freeze({...priorPins, ..."+json.dumps(pins)+"});\n\n"+n)
(p/"memory-product-frozen-save-instrument.ts").write_text(out)
old=(p/"memory-product.vite.mts").read_text()
out=replace1(old,"import { productQualificationPlugin } from './memory-product-current-instrument';","import { productQualificationPlugin } from './memory-product-frozen-save-instrument';")
out=replace1(out,"            productQualificationPlugin(),","            {...productQualificationPlugin('current-e9bb9bc'), name: 'private-frozen-save-renderer-84eaa2f'},")
(p/"memory-product-frozen-save.vite.mts").write_text(out)
