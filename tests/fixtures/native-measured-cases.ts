import assert from 'node:assert/strict';

export function nativeCaseAdmission(input:{
    measured:boolean;viewer:boolean;component:boolean;externalObservation:boolean;
    sourceProfile:string;optIn:string|undefined;
}){
    if(!input.measured)return false;
    assert.equal(input.sourceProfile,'candidate-native-1324da88');
    assert.equal(input.viewer,true);
    assert.equal(input.component,false);
    assert.equal(input.externalObservation,false,'Measured cohort must exercise its own native port.');
    assert.equal(input.optIn,'native-long-v1');
    return true;
}
export function attestNativeExportPair(input:{
    observations:readonly {scope:string;outcome:string;requestID:number;qualified:boolean}[];
    qualified:boolean;
},retirement:{
    positive:{removed:boolean;bytes:number;sha256:string};
    receipts:readonly {removed:boolean;bytes:number;sha256:string}[];
}){
    assert.equal(input.qualified,false);
    assert.deepEqual(input.observations.map(x=>x.outcome),['cancelled','read-failure']);
    assert.equal(new Set(input.observations.map(x=>x.requestID)).size,2);
    for(const x of input.observations){
        assert.equal(x.scope,'native aggregate export observation');
        assert.equal(x.qualified,false);
        assert.ok(Number.isSafeInteger(x.requestID)&&x.requestID>0);
    }
    assert.equal(retirement.receipts.length,2);
    for(const r of [retirement.positive,...retirement.receipts]){
        assert.equal(r.removed,true);
        assert.ok(Number.isSafeInteger(r.bytes)&&r.bytes>0);
        assert.match(r.sha256,/^[a-f0-9]{64}$/);
    }
    return ['export-cancel','export-failure'] as const;
}
export function attestNativeCatalogRetirement(value:{
    case:string;backend:string;readersAndPinsRefused:boolean;
    oldDatabaseClosed:boolean;oldCatalogAbsent:boolean;replacementCatalogOpen:boolean;
    catalogSHA256:string;captureCount:number;artifactsUnchanged:boolean;qualified:boolean;
},count:number){
    assert.equal(value.case,'sqlite-catalog-retirement-rebuild');
    assert.equal(value.backend,'native-sqlite');
    assert.equal(value.captureCount,count);
    assert.ok(count>0&&count<=3);
    for(const field of ['readersAndPinsRefused','oldDatabaseClosed','oldCatalogAbsent',
        'replacementCatalogOpen','artifactsUnchanged'] as const)assert.equal(value[field],true);
    assert.match(value.catalogSHA256,/^[a-f0-9]{64}$/);
    assert.equal(value.qualified,false);
    return value.case;
}
