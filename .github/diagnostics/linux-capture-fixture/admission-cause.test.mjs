import test from 'node:test';
import assert from 'node:assert/strict';
import {receipt} from './admission-cause.mjs';
test('returns only bounded diagnostic tags',()=>{
 assert.equal(receipt({code:'ERR_ASSERTION',stack:'secret\n at a (/path/private/collect.mjs:18:12)'}),'ERR_ASSERTION collect:18');
 assert.equal(receipt({code:'EACCES',stack:'data\n at q (file:///var/private/archive.mjs:39:9)'}),'EACCES archive:39');
 assert.equal(receipt({code:'secret-code',stack:'secret\n at some (/secret/test.mjs:123:11)'}),'OTHER unknown');
 assert.equal(receipt({code:'ENOENT',stack:'secret\n at some (/tmp/archive.mjs:0:11)'}),'ENOENT unknown');
});
