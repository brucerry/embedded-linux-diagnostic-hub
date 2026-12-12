import assert from 'node:assert/strict';
export function nativeSearchWitness({expected,atStart,pendingWithPrevious,pendingChanged,settledBad,settledAlert,last}) {
    for(const v of [expected,atStart,last])assert.ok(Number.isInteger(v)&&v>=0&&v<=21);
    for(const v of [pendingWithPrevious,pendingChanged,settledBad,settledAlert])assert.equal(typeof v,'boolean');
    return {expected,atStart,last,pendingWithPrevious,pendingChanged,settledBad,settledAlert};
}
