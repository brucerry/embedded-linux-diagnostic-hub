'use strict';
// Scratch diagnostic only. Records writer layer and never content, arguments or stack traces.
function observeJSWrites(stream) {
    const prior=stream.write, own=Object.getOwnPropertyDescriptor(stream,'write');
    if(typeof prior!=='function'||(own&&!('value' in own))) throw Error('Unsupported stream writer.');
    let tries=0, successes=0, thrown=0, exhausted=false;
    function bump(n){if(n===64){exhausted=true;return n;}return n+1;}
    function observed(...args){
        tries=bump(tries);
        try{
            const result=Reflect.apply(prior,this,args);
            successes=bump(successes);
            return result;
        }catch(e){thrown=bump(thrown);throw e;}
    }
    if(own)Object.defineProperty(stream,'write',{...own,value:observed});
    else Object.defineProperty(stream,'write',{value:observed,writable:true,configurable:true});
    return Object.freeze({
        snapshot:()=>Object.freeze({tries,successes,thrown,exhausted,stillBound:stream.write===observed}),
        restore:()=>{
            if(stream.write!==observed) return false;
            if(own) Object.defineProperty(stream,'write',own);
            else delete stream.write;
            return true;
        }
    });
}
module.exports={observeJSWrites};
