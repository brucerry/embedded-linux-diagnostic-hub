import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

export function chromiumProfileLink(name,target,{hostname,pid,tempRoot}) {
    if (name==='SingletonLock') return target===hostname+'-'+pid;
    if (name==='SingletonCookie') return /^(0|[1-9][0-9]{0,19})$/.test(target)&&BigInt(target)<=18446744073709551615n;
    if (name!=='SingletonSocket' || !path.isAbsolute(target) || path.normalize(target)!==target) return false;
    const parts=path.relative(tempRoot,target).split(path.sep);
    return parts.length===2 && /^\.?[a-zA-Z0-9][a-zA-Z0-9._-]{2,120}$/.test(parts[0]) && parts[1]==='SingletonSocket';
}

/** Count only regular files, without following the browser's IPC bookkeeping links. */
export async function privateProfileRegularBytes(root,identity) {
    assert.ok(path.isAbsolute(root)&&path.normalize(root)===root&&await fs.realpath(root)===root);
    assert.equal(typeof identity.hostname,'string');
    assert.ok(Number.isSafeInteger(identity.pid)&&identity.pid>1);
    let bytes=0;
    const ipcLinks=[];
    async function visit(dir,top) {
        for(const name of await fs.readdir(dir)){
            const file=path.join(dir,name);
            const info=await fs.lstat(file);
            if(info.isSymbolicLink()){
                if(!top || !chromiumProfileLink(name,await fs.readlink(file),identity))
                    throw Error('Unexpected profile link while counting regular files; root='+top);
                ipcLinks.push(name);
            }else if(info.isDirectory()) await visit(file,false);
            else{
                assert.ok(info.isFile(),'Unexpected profile filesystem entry');
                bytes+=info.size;
                assert.ok(Number.isSafeInteger(bytes));
            }
        }
    }
    await visit(root,true);
    return {bytes,ipcLinks:ipcLinks.sort()};
}
