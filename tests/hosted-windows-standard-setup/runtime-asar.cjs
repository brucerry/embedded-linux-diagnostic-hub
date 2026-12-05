'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const names=['main.cjs','package.json'];
module.exports=async function makeControlAsar(asar,fixture,pkg,mark=()=>{}){
 mark('asar-create');
 assert.deepEqual(fs.readdirSync(fixture).sort(),names);
 const files=names.map(n=>path.join(fixture,n));
 for(const f of files) assert.ok(fs.lstatSync(f).isFile());
 // Explicit inputs avoid translating a Windows directory into a glob pattern.
 await asar.createPackageFromFiles(fixture,pkg,files);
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
