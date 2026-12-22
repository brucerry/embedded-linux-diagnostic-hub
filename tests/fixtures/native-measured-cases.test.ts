import assert from 'node:assert/strict';import test from 'node:test';
import {nativeCaseAdmission,attestNativeExportPair,attestNativeCatalogRetirement} from './native-measured-cases';
const admission={measured:true,viewer:true,component:false,externalObservation:false,
    sourceProfile:'candidate-native-1324da88',optIn:'native-long-v1'};
test('measured native allows only the explicitly pinned full viewer driver',()=>{
    assert.equal(nativeCaseAdmission(admission),true);
    for(const v of [{viewer:false},{component:true},{externalObservation:true},
        {sourceProfile:'candidate-native-57450758'},{optIn:undefined}])assert.throws(()=>nativeCaseAdmission({...admission,...v}));
    assert.equal(nativeCaseAdmission({...admission,measured:false}),false);
});
const pair={qualified:false,observations:['cancelled','read-failure'].map((outcome,i)=>
    ({scope:'native aggregate export observation',outcome,requestID:i+1,qualified:false}))};
const file={removed:true,bytes:30,sha256:'a'.repeat(64)};
const retired={positive:file,receipts:[file,file]};
test('native cancellation/read failure requires two actual joined and removed outputs',()=>{
    assert.deepEqual(attestNativeExportPair(pair,retired),['export-cancel','export-failure']);
    assert.throws(()=>attestNativeExportPair({...pair,observations:[pair.observations[0]]},retired));
    assert.throws(()=>attestNativeExportPair(pair,{...retired,positive:{...file,removed:false}}));
    assert.throws(()=>attestNativeExportPair({...pair,observations:pair.observations.map(v=>({...v,requestID:1}))},retired));
});
const catalog={case:'sqlite-catalog-retirement-rebuild',backend:'native-sqlite',
    readersAndPinsRefused:true,oldDatabaseClosed:true,oldCatalogAbsent:true,replacementCatalogOpen:true,
    catalogSHA256:'b'.repeat(64),captureCount:2,artifactsUnchanged:true,qualified:false};
test('native retirement coverage requires old catalog absent and byte-preserving reopened catalog',()=>{
    assert.equal(attestNativeCatalogRetirement(catalog,2),catalog.case);
    assert.throws(()=>attestNativeCatalogRetirement({...catalog,oldCatalogAbsent:false},2));
    assert.throws(()=>attestNativeCatalogRetirement({...catalog,artifactsUnchanged:false},2));
    assert.throws(()=>attestNativeCatalogRetirement({...catalog,backend:'indexeddb'},2));
});
