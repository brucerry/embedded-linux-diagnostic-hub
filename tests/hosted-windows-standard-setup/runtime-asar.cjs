'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {finished}=require('node:stream/promises');
const names=['main.cjs','package.json','preload.cjs'];
module.exports=async function makeControlAsar(asar,fixture,pkg,mark=()=>{}){
 mark('asar-create');
 assert.deepEqual(fs.readdirSync(fixture).sort(),names);
 const files=names.map(n=>path.join(fixture,n));
 for(const f of files) assert.ok(fs.lstatSync(f).isFile());
 // Explicit inputs avoid translating a Windows directory into a glob pattern.
 const output=await asar.createPackageFromFiles(fixture,pkg,files);
 // The pinned ASAR writer returns out.end(), not completion of the file stream.
 // Wait on a bounded completion event; a header is not proof of a flushed body.
 mark('asar-finish');
 assert.ok(output && typeof output.once==='function' && typeof output.writableFinished==='boolean');
 await finished(output,{signal:AbortSignal.timeout(10000),cleanup:true});
 assert.equal(output.writableFinished,true);
 mark('asar-header');
 const filesByName=asar.getRawHeader(pkg).header.files;
 assert.deepEqual(Object.keys(filesByName).sort(),names);
 mark('asar-content');
 for(const n of names){
    const info=filesByName[n];
    assert.ok(!info.files&&!info.link&&!info.unpacked);
    assert.deepEqual(asar.extractFile(pkg,n),fs.readFileSync(path.join(fixture,n)));
 }
};
