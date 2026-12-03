'use strict';
const assert = require('node:assert/strict');
const operations = Object.freeze([
    'catalog', 'closeRepository', 'coldBaselineBeforeFirstMount', 'deleteCaptures',
    'joinAggregatePageOperations', 'ledgerDelta', 'mount', 'ownership', 'serial',
]);
async function probe(page) {
    // Observe the production renderer as packaged; never install or invoke test hooks.
    const kinds = await page.evaluate((names) => {
        const api = Reflect.get(globalThis, 'memoryProduct');
        return names.map(name => typeof api?.[name]);
    }, operations);
    assert.equal(kinds.length, operations.length);
    assert.ok(kinds.every(kind => ['undefined','object','function','boolean','string','symbol','number','bigint'].includes(kind)));
    const observed = operations.map((operation, index) => ({operation, kind:kinds[index]}));
    return {
        kind:'staged-appimage-soak-adapter-probe', observations:observed,
        absent:observed.filter(x => x.kind==='undefined').map(x => x.operation),
        releaseAcceptance:false, fullSoakDispatched:false,
    };
}

function requireAggregateStartup(receipt) {
    assert.equal(receipt.kind,'staged-appimage-soak-adapter-probe');
    assert.equal(receipt.releaseAcceptance,false);
    assert.equal(receipt.fullSoakDispatched,false);
    assert.deepEqual(receipt.observations.map(x=>x.operation), operations);
    assert.equal(receipt.observations.find(x=>x.operation==='coldBaselineBeforeFirstMount')?.kind,'function',
        'Packaged renderer does not expose the aggregate fixture cold-baseline hook');
    throw Error('Full soak remains blocked until the packaged workload, authoritative evidence and policy review exist');
}
module.exports = { probe, requireAggregateStartup };
