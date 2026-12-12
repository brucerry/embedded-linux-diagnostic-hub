import {observeSaveTargets} from './native-memory-volume-witness.mjs';
export function createSaveDestinationHook(host,root,uid,probe=observeSaveTargets) {
    if(!host||typeof host.destination!=='function'||typeof probe!=='function')
        throw Error('trusted native Save hook unavailable');
    let flight=null;
    async function prepare(challenge,phase,baselineBytes) {
        if(flight||!['fail','retry'].includes(phase))throw Error('native test destination busy or invalid');
        const pending={original:host.destination,invoked:false,installed:false,file:null};
        flight=pending;
        try {
            const targets=await probe(root,challenge,uid,baselineBytes);
            if(host.destination!==pending.original)throw Error('native destination owner changed');
            pending.file=targets[phase];
            pending.override=async(format)=>{
                if(flight!==pending||pending.invoked||format!=='text')
                    throw Error('unexpected or duplicate native Save request');
                pending.invoked=true;
                return pending.file;
            };
            host.destination=pending.override;
            pending.installed=true;
        } catch(e) {flight=null;throw e;}
    }
    function finish() {
        if(!flight?.installed||host.exports?.size!==0||host.destination!==flight.override)
            throw Error('native test Save not owned or not joined');
        const last=flight;
        host.destination=last.original;
        flight=null;
        return Object.freeze({invoked:last.invoked,file:last.file});
    }
    return Object.freeze({prepare,finish});
}
