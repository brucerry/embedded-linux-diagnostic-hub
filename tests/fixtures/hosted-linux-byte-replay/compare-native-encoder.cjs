'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const order=['old-first','new-first','new-second','old-second'];
function compare(rows,manifests) {
    assert.deepEqual(rows.map(x=>x.arm),order);
    for(const key of ['source','tree'])assert.notEqual(manifests.old[key],manifests.new[key]);
    for(const key of ['appImage','asar'])assert.notEqual(manifests.old[key],manifests.new[key]);
    const sample=rows.map(({arm,ui,exit})=>{
        const m=manifests[arm.split('-')[0]],r=ui.nativePairReceipt;
        assert.match(m.source,/^[a-f0-9]{40}$/);assert.match(m.tree,/^[a-f0-9]{40}$/);
        assert.match(m.appImage,/^[a-f0-9]{64}$/);assert.match(m.asar,/^[a-f0-9]{64}$/);
        assert.equal(ui.artifactSHA256,m.appImage);assert.equal(ui.asarSHA256,m.asar);
        for(const k of ['normalExit','chromiumSandboxEnabled','mountReleased'])assert.equal(ui[k],true);
        assert.equal(exit.noOwnedChildren,true);assert.equal(exit.driverExit,0);
        assert.equal(ui.releaseAcceptance,false);assert.equal(ui.fullMemoryQualification,false);
        assert.equal(r.bytes,34603008);assert.equal(r.frames,2146);assert.equal(r.batches,537);
        assert.equal(r.physicalSerialQualified,false);assert.equal(r.fullMemoryQualification,false);
        assert.equal(r.journalBytes,46434527);assert.equal(r.journalSha256,'701df6d3436ab7d885a62c16b6f03445f224011b4a09b0ecc57f7780b52cce58');
        for(const k of ['writeMs','sealMs','readMs','cycleMs'])assert.ok(Number.isSafeInteger(r[k])&&r[k]>=0);
        assert.ok(r.cycleMs+2>=r.writeMs+r.sealMs+r.readMs);
        return {arm,cycleMs:r.cycleMs,writeMs:r.writeMs,sealMs:r.sealMs,readMs:r.readMs,wroteAndSealedMs:r.writeMs+r.sealMs};
    });
    const differences=[sample[0].wroteAndSealedMs-sample[1].wroteAndSealedMs,sample[3].wroteAndSealedMs-sample[2].wroteAndSealedMs];
    const cycleDifferences=[sample[0].cycleMs-sample[1].cycleMs,sample[3].cycleMs-sample[2].cycleMs];
    return {manifests,sample,differences,cycleDifferences,journalSha256:rows[0].ui.nativePairReceipt.journalSha256,physicalSerialQualified:false,fullMemoryQualification:false,releaseAcceptance:false};
}
module.exports={compare};
if(require.main===module){
    const dir=fs.realpathSync(process.argv[2]);
    const m=Object.fromEntries(['old','new'].map(arm=>{
        const [,source,tree,appImage,asar]=fs.readFileSync(path.join(dir,arm+'.manifest'),'utf8').trim().split('\n');
        return [arm,{source,tree,appImage,asar}];
    }));
    const read=f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));
    const rows=order.map(arm=>({arm,ui:read(arm+'-gui.json'),exit:read(arm+'-exit.json')}));
    console.log('::notice title=Frozen-derived AppImage storage-cycle comparison::'+JSON.stringify(compare(rows,m)));
}
