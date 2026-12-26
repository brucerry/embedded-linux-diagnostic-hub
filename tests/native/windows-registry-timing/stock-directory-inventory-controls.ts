// Pure synthetic inventory fingerprint controls; no file/runtime effects.
import assert from 'node:assert/strict';
import { stockDirectoryInventoryFingerprint } from './stock-directory-inventory-fingerprint.ts';
const rows=[
    {
        "kind": "file",
        "path": "Diagnostic Hub.exe",
        "bytes": 1,
        "sha256": "2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881"
    },
    {
        "kind": "file",
        "path": "resources/app.asar",
        "bytes": 3,
        "sha256": "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    },
    {
        "kind": "file",
        "path": "empty.txt",
        "bytes": 0,
        "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    }
] as const;
const expected={count:3,bytes:4,sha256:'920b7e337ea389da8910fadca1b1d285b22c80a57dda7edb5da63e2e6fce6d8d'};
assert.deepEqual(stockDirectoryInventoryFingerprint(rows),expected);
assert.deepEqual(stockDirectoryInventoryFingerprint([...rows].reverse()),expected);
assert.notEqual(stockDirectoryInventoryFingerprint([{...rows[0],bytes:2},rows[1],rows[2]]).sha256,expected.sha256);
assert.throws(()=>stockDirectoryInventoryFingerprint([...rows,rows[0]]));
assert.throws(()=>stockDirectoryInventoryFingerprint([...rows,{...rows[2],path:'Resources/other.txt'}]));
assert.throws(()=>stockDirectoryInventoryFingerprint([...rows,{...rows[2],path:'empty.txt/child'}]));
assert.throws(()=>stockDirectoryInventoryFingerprint([{...rows[0],path:'PROGRA~1/file'}]));
assert.throws(()=>stockDirectoryInventoryFingerprint([{...rows[0],path:'CON .txt'}]));
assert.throws(()=>stockDirectoryInventoryFingerprint([{...rows[0],path:'../file'}]));
assert.throws(()=>stockDirectoryInventoryFingerprint([{...rows[0],path:'bad\u0000file'}]));
assert.throws(()=>stockDirectoryInventoryFingerprint([{...rows[0],bytes:-1}]));
assert.throws(()=>stockDirectoryInventoryFingerprint([{...rows[0],sha256:'0'.repeat(63)}]));
