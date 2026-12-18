import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const raw=readFileSync(process.argv[2]);
assert.ok(raw.length>0&&raw.length<=16384&&raw.at(-1)===10);
const items=raw.toString('utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
assert.deepEqual(items.map(x=>x.stage),[
 'visible-fuse-window','trusted-connection','run-requested','capture-and-retire',
 'run-requested','capture-and-retire','two-cycle-witness','bounded-cycle-summary',
 'app-exited','fixture-closed',
]);
const cycles=items.filter(x=>x.stage==='capture-and-retire');
assert.deepEqual(cycles.map(x=>x.ordinal),[1,2]);
assert.equal(items[6].cycles,2);
assert.equal(items[6].qualifies,false);
assert.equal(items[8].code,0);
console.log('Both packaged capture/export cycles and normal exit witnessed; diagnostic only.');
