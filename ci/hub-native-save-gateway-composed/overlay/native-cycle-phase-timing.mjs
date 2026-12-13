import assert from 'node:assert/strict';
export const phaseNames=['serial','crossPageSetup','results','recovery','viewer','serialLifecycle','ssh','cleanup'];
export const reportNames=['selectedJson','selectedCsv','selectedMarkdown','selectedText','filteredJson','allJson'];
export const reportFormats=['json','csv','md','txt','json','json'];
export function timingReceipt(ordinal,phases,reports){
    assert.ok(ordinal===0||ordinal===1);
    assert.deepEqual(Object.keys(phases),phaseNames);
    assert.deepEqual(Object.keys(reports),reportNames);
    const total=(r)=>Object.values(r).reduce((n,x)=>n+x,0);
    assert.ok([...Object.values(phases),...Object.values(reports)].every(x=>Number.isFinite(x)&&x>=0));
    assert.ok(total(phases)<300000&&total(reports)<=phases.results);
    const round=(r)=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,Math.round(v)]));
    return {ordinal,phaseMs:round(phases),reportMs:round(reports),resultsOtherMs:Math.round(phases.results-total(reports)),totalTrackedMs:Math.round(total(phases)),qualification:false};
}
