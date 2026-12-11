import {lstatSync,openSync,closeSync,writeFileSync,readSync,fstatSync,constants} from 'node:fs';
import {join} from 'node:path';
const leaf='private-linux-readback-quit.json';
function profilePath(profile) {
    const info = lstatSync(profile);
    if(!info.isDirectory() || info.uid!==process.getuid() || (info.mode&0o077)!==0)
        throw Error('Expected a private diagnostic profile');
    return join(profile,leaf);
}
function evidence(result) {
    const keys=Object.keys(result??{}).sort().join(',');
    if(keys!=='accepted,phase,state'||result.phase!=='ready'||result.accepted!==true||
        !['closed','not-requested'].includes(result.state)) throw Error('Quit ownership evidence was not accepted');
    return Object.freeze({state:result.state,pipeExercised:result.state==='closed'});
}
export function recordQuitEvidence(profile, result) {
    evidence(result);
    writeFileSync(profilePath(profile), JSON.stringify(result), {flag:'wx',mode:0o600});
}
export function requireQuitEvidence(profile, child) {
    if(child.exitCode!==0||child.signalCode!==null) throw Error('Electron did not exit normally');
    const descriptor=openSync(profilePath(profile),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try {
        const info=fstatSync(descriptor);
        if(!info.isFile()||info.uid!==process.getuid()||(info.mode&0o077)!==0||info.size>256)
            throw Error('Invalid private quit receipt');
        const data=Buffer.alloc(257);
        const n=readSync(descriptor,data,0,data.length,0);
        if(n!==info.size||n>256)throw Error('Invalid quit receipt length');
        return evidence(JSON.parse(data.subarray(0,n)));
    } finally {closeSync(descriptor);}
}
