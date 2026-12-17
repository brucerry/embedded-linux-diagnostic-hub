'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
function countDestinationDescriptors(pid, root, directory){
  assert.ok(Number.isSafeInteger(pid)&&pid>1);
  assert.equal(fs.realpathSync(root),root);
  assert.equal(fs.realpathSync(directory),directory);
  assert.equal(path.dirname(directory),root);
  assert.ok(['exports','retry'].includes(path.basename(directory)));
  const proc='/proc/'+pid;
  assert.equal(fs.statSync(proc).uid,process.getuid());
  let count=0;
  for(const handle of fs.readdirSync(proc+'/fd')){
    assert.match(handle,/^\d+$/);
    let target;
    try{target=fs.readlinkSync(proc+'/fd/'+handle);}
    catch(error){if(error.code==='ENOENT')continue;throw error;}
    const name=target.replace(/ \(deleted\)$/,'');
    if(name===directory || name.startsWith(directory+path.sep))count++;
  }
  return count;
}
module.exports={countDestinationDescriptors};
