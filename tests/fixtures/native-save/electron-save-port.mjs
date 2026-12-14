import assert from 'node:assert/strict';
import {dirname, isAbsolute, normalize} from 'node:path';
import {randomUUID} from 'node:crypto';

export async function openSavePort(application, {directory, original, rejected}) {
  assert(isAbsolute(directory) && directory===normalize(directory));
  for (const p of [original,rejected])
    assert(isAbsolute(p) && p===normalize(p) && dirname(p)===directory);
  assert(original!==rejected);
  const key=randomUUID();
  await application.evaluate(({dialog},{key,original,rejected})=>{
    if (globalThis.__hubSoakSavePort) throw Error('Save port busy');
    let count=0, settle;
    const old=dialog.showSaveDialog;
    const current=async()=>{
      if (++count===1) return new Promise(resolve=>{settle=resolve});
      if (count===2) return {canceled:false,filePath:rejected};
      if (count===3) return {canceled:false,filePath:original};
      throw Error('Unexpected Save call');
    };
    dialog.showSaveDialog=current;
    globalThis.__hubSoakSavePort={
      key,
      state:()=>({count,held:Boolean(settle)}),
      release:()=>{
        if(!settle || count!==1)throw Error('No held dialog');
        const resolve=settle; settle=undefined;
        resolve({canceled:false,filePath:original});
      },
      close:()=>{
        const resolve=settle; settle=undefined;
        resolve?.({canceled:true});
        delete globalThis.__hubSoakSavePort;
        if(dialog.showSaveDialog!==current)throw Error('Save port changed');
        dialog.showSaveDialog=old;
      }
    };
  },{key,original,rejected});
  let closed=false;
  const handle=(command)=>application.evaluate((_electron,{key,command})=>{
    const p=globalThis.__hubSoakSavePort;
    if(!p || p.key!==key)throw Error('Save port unavailable');
    if(command==='state')return p.state();
    if(command==='release')return p.release();
    if(command==='close')return p.close();
    throw Error('Unknown Save port command');
  },{key,command});
  return {
    state:()=>handle('state'),
    release:()=>handle('release'),
    async close(){if(!closed){await handle('close');closed=true}}
  };
}
