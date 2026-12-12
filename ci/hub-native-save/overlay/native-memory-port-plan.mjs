import path from 'node:path';
// Path selection for a test-only hook. Both directories must already exist in an isolated VM.
export function saveTargets(root,challenge) {
    if(typeof root!=='string'||!path.isAbsolute(root)||path.normalize(root)!==root||root==='/'||
       typeof challenge!=='string'||!/^[a-f0-9]{32}$/.test(challenge))
        throw Error('invalid native test scope');
    const leaf='export-'+challenge+'.txt';
    return Object.freeze({
        fail:path.join(root,'full',leaf),
        retry:path.join(root,'retry',leaf),
    });
}
export function bindSaveVolumes(full,retry,uid,baselineBytes=262144) {
    if(!Number.isSafeInteger(baselineBytes)||baselineBytes<262144||baselineBytes>1048576)
        throw Error('invalid native Save baseline size');
    const required=BigInt(baselineBytes);
    if (!Number.isSafeInteger(uid)||uid<=0||!full||!retry||
        [full,retry].some(x=>x.uid!==uid||x.mode!==0o700||x.linked!==false||x.directory!==true||
                     typeof x.device!=='string'||!/^[0-9]+$/.test(x.device)||
                     typeof x.availableBytes!=='bigint'||x.availableBytes<0n)||
        full.device===retry.device||full.filesystem!=='tmpfs'||full.availableBytes>=required||
        retry.availableBytes<required)
        throw Error('private disk-full controls not independently verified');
    return true;
}
