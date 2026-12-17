'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {countDestinationDescriptors}=require('./export-stage-joined.cjs');
test('real descriptors: ordinary held, deleted but held, then closed', () => {
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'hub-fd-')));
 const dir=path.join(root,'exports'), neighbour=path.join(root,'exports-other');
 fs.mkdirSync(dir);fs.mkdirSync(neighbour);
 const foreign=fs.openSync(path.join(neighbour,'file'),'w');
 try{
  const file=path.join(dir,'file'),fd=fs.openSync(file,'w');
  try{
   assert.equal(countDestinationDescriptors(process.pid,root,dir),1);
   fs.unlinkSync(file);
   assert.equal(countDestinationDescriptors(process.pid,root,dir),1);
   assert.throws(()=>countDestinationDescriptors(process.pid,root,neighbour));
  }finally{fs.closeSync(fd);}
  assert.equal(countDestinationDescriptors(process.pid,root,dir),0);
 }finally{fs.closeSync(foreign);fs.rmSync(root,{recursive:true});}
});
