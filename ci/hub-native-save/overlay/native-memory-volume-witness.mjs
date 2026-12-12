import {constants as C,open,realpath,statfs} from 'node:fs/promises';
import path from 'node:path';
import {bindSaveVolumes,saveTargets} from './native-memory-port-plan.mjs';
const TMPFS=0x01021994n;
export async function observePrivateVolume(root,leaf,uid) {
    if(process.platform!=='linux'||!['full','retry'].includes(leaf)||!Number.isSafeInteger(uid)||uid<=0||
       typeof root!=='string'||root==='/'||!path.isAbsolute(root)||path.normalize(root)!==root||
       (await realpath(root))!==root)
        throw Error('unexpected private witness scope');
    const base=await open(root,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);
    let target;
    try {
        const parent=await base.stat({bigint:true});
        if(parent.uid!==BigInt(uid)||(parent.mode&0o777n)!==0o700n)throw Error('wrong private root custody');
        target=await open('/proc/self/fd/'+base.fd+'/'+leaf,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);
        const initial=await target.stat({bigint:true});
        const capacity=await statfs('/proc/self/fd/'+target.fd,{bigint:true});
        if(initial.uid!==BigInt(uid)||(initial.mode&0o777n)!==0o700n)
            throw Error('wrong private volume custody');
        return Object.freeze({uid,mode:0o700,linked:false,directory:true,device:String(initial.dev),
                               availableBytes:capacity.bavail*capacity.bsize,
                               filesystem:capacity.type===TMPFS?'tmpfs':'other'});
    } finally {
        try {await target?.close();}
        finally {await base.close();}
    }
}
export async function observeSaveTargets(root,challenge,uid,baselineBytes) {
    const targets=saveTargets(root,challenge);
    const full=await observePrivateVolume(root,'full',uid);
    const retry=await observePrivateVolume(root,'retry',uid);
    bindSaveVolumes(full,retry,uid,baselineBytes);
    return targets;
}
