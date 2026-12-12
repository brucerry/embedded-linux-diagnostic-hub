import assert from 'node:assert/strict';
import {scheduledCatalog} from './memory-product-aggregate-contract';
import {composedQuotaPlan} from './composed-quota-planned-inputs.mjs';
assert.equal(composedQuotaPlan.length,2);
assert.deepEqual(composedQuotaPlan.map(input=>scheduledCatalog(input.ordinal,input.catalogMode)),[1,2]);
assert.ok(composedQuotaPlan.every(input=>input.phase==='measured'&&input.payloadBytes===262144));
assert.throws(()=>scheduledCatalog(1,'constant'));
console.log('Composed quota plan matches both native catalog modes.');
