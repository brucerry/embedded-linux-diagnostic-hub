import assert from 'node:assert/strict';
import {readReceipt} from './receipt.mjs';
import {fixtureIdentity} from './payload.mjs';
assert.equal(process.argv.length,4);
const [, ,file,packageSHA256]=process.argv;
const payloadSHA256=fixtureIdentity().sha256;
const result=await readReceipt(file,{mode:'normal',packageSHA256,payloadSHA256});
console.log(JSON.stringify({...result,scope:'capture-export-only',releaseQualified:false}));
