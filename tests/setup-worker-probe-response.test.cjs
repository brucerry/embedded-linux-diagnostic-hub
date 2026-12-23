'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parseProbe}=require('./fixtures/setup-worker-probe-response.cjs');
const e={root:'C:\\Private\\missing',profile:'C:\\Profile\\DiagnosticHub\\profiles\\(new installation)',version:'0.6.0'};
const fields={product:'DiagnosticHub',ok:'1',root:e.root,state:'new',installedVersion:'',candidateVersion:e.version,actions:'install',profile:e.profile,
 reviewToken:'a'.repeat(64),options:'[object Object]',needsRepair:'false',caninstall:'1',canlaunch:'0',canrepair:'0',canupdate:'0',canrollback:'0',canfinalize:'0',canfinishremove:'0',startMenu:'1',desktop:'0',launch:'0',message:'Ready for a new current-user installation.'};
const bytes=x=>Buffer.concat([Buffer.from([255,254]),Buffer.from('[setup]\r\n'+Object.entries(x).map(([k,v])=>k+'='+v).join('\r\n')+'\r\n','utf16le')]);
test('exact new read-only probe response is finite; refused raw message never emitted',()=>{
 assert.equal(parseProbe(bytes(fields),e),'new-probe-returned');
 assert.equal(parseProbe(bytes({product:'DiagnosticHub',ok:'0',message:'private path'}),e),'worker-refused');
 assert.equal(parseProbe(bytes({product:'DiagnosticHub',ok:'0',message:'spawnSync powershell.exe ENOENT'}),e),'powershell-not-found');
 assert.equal(parseProbe(bytes({product:'DiagnosticHub',ok:'0',message:'spawnSync powershell.exe ENOENT private data'}),e),'worker-refused');
});
test('invalid identity, operation flags, extra data, and malformed encoding refuse',()=>{
 for(const patch of [{root:'C:\\Other'},{profile:e.root},{actions:'repair'},{canrepair:'1'},{launch:'1'},{candidateVersion:'0.5.2'},{reviewToken:'private'},{extra:'untrusted'}])
  assert.throws(()=>parseProbe(bytes({...fields,...patch}),e));
 assert.throws(()=>parseProbe(bytes(fields).subarray(2),e));
 assert.throws(()=>parseProbe(Buffer.concat([bytes(fields),Buffer.from('root=x\r\n','utf16le')]),e));
});
