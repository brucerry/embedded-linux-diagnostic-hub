import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {privateProfileRegularBytes} from './native-profile-disk.mjs';
const privateRoot=await fs.mkdtemp(path.join(os.tmpdir(),'hub-profile-disk-'));
const profile=path.join(privateRoot,'profile');
await fs.mkdir(path.join(profile,'cache'),{recursive:true,mode:0o700});
const identity={hostname:'profile-check',pid:123,tempRoot:privateRoot};
try {
    await fs.writeFile(path.join(profile,'cache','data'),Buffer.alloc(47));
    for(const [name,target] of [
        ['SingletonLock','profile-check-123'],
        ['SingletonCookie','18446744073709551615'],
        ['SingletonSocket',path.join(privateRoot,'.chromium-test','SingletonSocket')]
    ])await fs.symlink(target,path.join(profile,name));
    assert.deepEqual(await privateProfileRegularBytes(profile,identity),{
        bytes:47,ipcLinks:['SingletonCookie','SingletonLock','SingletonSocket']});
    await assert.rejects(privateProfileRegularBytes(profile,{...identity,pid:124}),/Unexpected profile link/);
    await fs.symlink('/unsafe/path',path.join(profile,'cache','SingletonLock'));
    await assert.rejects(privateProfileRegularBytes(profile,identity),/root=false/);
    await fs.unlink(path.join(profile,'cache','SingletonLock'));
    await assert.rejects(privateProfileRegularBytes(profile,{...identity,tempRoot:path.join(privateRoot,'elsewhere')}),/root=true/);
    await fs.symlink('/unsafe/path',path.join(profile,'NestedAlias'));
    await assert.rejects(privateProfileRegularBytes(profile,identity),/root=true/);
} finally {await fs.rm(privateRoot,{recursive:true,force:true});}
console.log('Profile byte observer: only named, shaped root IPC links accepted without following; wrong PID, wrong namespace and unrelated links refused.');
