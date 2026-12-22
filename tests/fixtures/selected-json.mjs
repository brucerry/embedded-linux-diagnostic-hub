import assert from 'node:assert/strict';
import { TextDecoder } from 'node:util';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const limit = 128 * 1024 ** 2;
function selectedSet(ids) {
    assert.ok(Array.isArray(ids) && ids.length > 0 && ids.length <= 1000);
    assert.ok(ids.every(id => typeof id === 'string' && uuid.test(id)));
    assert.equal(new Set(ids).size, ids.length);
    return [...ids].sort();
}
// Only admits selected JSON already obtained by a diagnostic-owned main Save.
// This parser knows neither the runtime owner nor file identity.
export function selectedCohort(bytes, expected, held) {
    assert.ok(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= limit);
    const target = selectedSet(expected);
    assert.ok(target.includes(held));
    const report = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    assert.equal(report.schemaVersion, 3);
    assert.deepEqual(Object.keys(report.scope).sort(), ['ids','title']);
    assert.equal(report.scope.title, 'Selected Serial captures');
    assert.deepEqual(selectedSet(report.scope.ids), target);
    assert.ok(Array.isArray(report.captures) && report.captures.length === target.length);
    assert.deepEqual(selectedSet(report.captures.map(item => item.capture.id)), target);
    return Object.freeze({ ids: Object.freeze(target), held });
}
