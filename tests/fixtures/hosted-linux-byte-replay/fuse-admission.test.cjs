'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {admit, ASAR} = require('./gui.cjs');
const work='/tmp/isolated';
const image='/tmp/Diagnostic-Hub-linux-x64.AppImage';
const mount=work+'/.mount_diagnostic';
const identity={version:'0.6.0',image,packaged:true,mainPid:100,rendererPid:101,rendererSandbox:true,bypass:false};
const check=(type)=>admit(identity,image,mount,work,type,ASAR);
test('admits exact GitHub runner FUSE subtype with filename dot',()=>check('fuse.Diagnostic-Hub-linux-x64.AppImage'));
test('admits bare FUSE reported by older findmnt',()=>check('fuse'));
test('rejects unrelated, truncated and suffixed FUSE types',()=>{
    for(const type of ['fuse.sshfs','fuse.Diagnostic-Hub-linux-x64','fuse.Diagnostic-Hub-linux-x64.AppImage.extra','fuseblk','overlay','']) assert.throws(()=>check(type),/expected FUSE type/);
});
test('still rejects wrong mount directory, ASAR and disabled sandbox',()=>{
    assert.throws(()=>admit(identity,image,'/other/.mount_diagnostic',work,'fuse',ASAR));
    assert.throws(()=>admit(identity,image,mount,work,'fuse','0'.repeat(64)));
    assert.throws(()=>admit({...identity,rendererSandbox:false},image,mount,work,'fuse',ASAR));
});
