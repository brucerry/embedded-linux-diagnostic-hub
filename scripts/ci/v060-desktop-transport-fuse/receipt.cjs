'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const { REVIEW }=require('./interruption/ssh-provenance.cjs');
const dir=process.argv[2];
const read=f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));
const cases=['bulk-normal','bulk-forced','remote','cancel'];
const selected=process.argv[3];
assert.ok(process.argv.length===3||(process.argv.length===4&&cases.includes(selected)));
for(const n of selected?[selected]:cases) {
    const a=read(n+'.receipt.json'), e=read(n+'.exit.json');
    assert.equal(a.artifactSHA256,'3029cbedd145f2a49bfa249edbc65245a8920badeaf1fd5a7aeaba72ee449f57');
    assert.equal(a.sshProvenance.archiveSha,'6139ae175b1209f57ca571b09e64940599537a2c252ccfe4f5db108c28571b4f');
    assert.deepEqual(a.sshProvenance.loaded,REVIEW);
    assert.equal(a.sshProvenance.alternate,0);
    assert.equal(a.byteExact,true); assert.equal(a.chromiumSandbox,true);
    assert.equal(a.normalExit,true); assert.equal(a.openedFromPackagedUI,true);
    assert.match(a.mountedFSType,/^fuse(?:\.|$)/); assert.equal(a.mountReleased,true);
    assert.equal(e.driverExit,0); assert.equal(e.noOwnedChildren,true);
    if(n.startsWith('bulk-')){
        assert.equal(a.roleMode,n.slice(5));
        assert.equal(a.payloadBytes,34603008);
        assert.equal(a.verifiedPayloadSHA256,'b5e8701486cce57d439e5a6f4c1a0ed99b997e71a4d64e8d0c54c3b5d8312508');
    } else {
        assert.equal(a.fault,n); assert.equal(a.noCommandReplay,true); assert.equal(a.recovered,true);
        assert.equal(a.reason,n==='remote'?'transport-error':'cancelled');
        assert.equal(a.payloadBytes,8388650);
        assert.equal(a.payloadSHA256,'2aaeece48c199ba2bb6c1c52f0b3febafe90bed64b6ee0a176117fa2c6448b40');
    }
}
console.log(selected ?
    '::notice title=Mounted AppImage review::Verified '+selected+' with exact package, loaded SSH files, and clean exit.' :
    'Four mounted review cases verified, including loaded SSH variant; no release qualification.');
