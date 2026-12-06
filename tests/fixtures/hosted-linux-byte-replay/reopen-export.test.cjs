'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {admitReopen,checkCatalog}=require('./reopen-export.cjs');
const hash='f'.repeat(64);
function receipt(){
    return {artifactSHA256:hash,normalExit:true,mountReleased:true,chromiumSandboxEnabled:true,
        repeatedExportPilot:{mode:'normal',controlId:'control',profileInode:'13',cycles:[1,2].map(ordinal=>({ordinal,
            result:{captureId:'deleted-'+ordinal,captureDeleted:true,exportUnchanged:true,exportDigest:hash}}))}};
}
test('admit exact previous mode and require retained control only',()=>{
    const p=admitReopen(receipt(),'normal',hash);
    checkCatalog(['control'],p);
    a.throws(()=>checkCatalog([],p),/control alone/);
    a.throws(()=>checkCatalog(['control','deleted-2'],p),/control alone/);
});
test('refuse wrong bytes, mode or completed process evidence',()=>{
    a.throws(()=>admitReopen(receipt(),'normal','d'.repeat(64)));
    a.throws(()=>admitReopen(receipt(),'forced',hash));
    a.throws(()=>admitReopen({...receipt(),normalExit:false},'normal',hash));
});
test('refuse ambiguous control or corrupted export digest',()=>{
    const first=receipt();first.repeatedExportPilot.controlId='deleted-1';
    a.throws(()=>admitReopen(first,'normal',hash));
    const second=receipt();second.repeatedExportPilot.cycles[0].result.exportDigest='wrong';
    a.throws(()=>admitReopen(second,'normal',hash));
});
