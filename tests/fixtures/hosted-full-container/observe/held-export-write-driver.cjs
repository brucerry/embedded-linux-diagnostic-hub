'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
/** One private test scope only. Pass stock Electron original-fs.promises from the test driver. */
module.exports=function holdOneStagedWrite(api, captureRoot){
 const root=path.resolve(captureRoot), original=api.open;
 let observed, signal, release, used=false;
 const entered=new Promise(r=>{signal=r});
 const allow=new Promise(r=>{release=r});
 async function open(...args){
   const result=await Reflect.apply(original,this,args);
   const target=args[0];
   if(used || typeof target!=='string' || path.dirname(target)!==root ||
     !/^\.diagnostic-hub-export-[a-f0-9-]{36}\.tmp$/.test(path.basename(target))) return result;
   used=true;
   const actual=result.write;
   result.write=async function(...request){
     const value=await Reflect.apply(actual,this,request);
     result.write=actual;
     assert.ok(value.bytesWritten>0&&result.fd>=0);
     observed=Object.freeze({file:target,fd:result.fd,bytes:value.bytesWritten});
     signal(observed);
     await allow;
     return value;
   };
   return result;
 }
 api.open=open;
 assert.equal(api.open,open);
 return Object.freeze({entered,get observed(){return observed;},release,
   restore(){release();if(api.open===open)api.open=original;else throw Error('Other open driver changed ownership');}});
};
