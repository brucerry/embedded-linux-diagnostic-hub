import test from 'node:test';
import a from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {saveCaptureExport} from '../electron/capture-store';

test('debug build holds the real writer and still preserves its commit semantics',{timeout:7000},async()=>{
    const root=await fs.mkdtemp(path.join(import.meta.dirname,'overlay-'));
    const prior=process.env.HUB_RETAINED_CANCEL_PROOF_DIR;
    process.env.HUB_RETAINED_CANCEL_PROOF_DIR=root;
    async function* body(){yield Buffer.from('new export\n');yield Buffer.from('complete\n');}
    try {
        for(const [phase,file] of [['mid-write','cancel-mid.json'],['commit-admitted','cancel-late.json']]){
            const signal=new AbortController();
            const out=path.join(root,file), ready=path.join(root,phase+'.ready');
            let admitted=false;
            const p=saveCaptureExport(out,body(),true,signal.signal,()=>{admitted=true;return true;});
            const pending=phase==='mid-write'?a.rejects(p,/cancelled before file commit/):p;
            try{
                for(let i=0;i<70;i++){
                    try{await fs.stat(ready);break;}catch{await wait(25);}
                }
                a.equal((await fs.readFile(ready,'utf8')).trim(),phase);
                a.equal(admitted,phase==='commit-admitted');
                await a.rejects(fs.stat(out),{code:'ENOENT'});
                a.equal((await fs.readdir(root)).filter(n=>n.startsWith('.diagnostic-hub-export-')).length,1);
                if(!admitted)signal.abort();
            }finally{await fs.writeFile(path.join(root,phase+'.continue'),'');
                await pending;}
            a.equal((await fs.readdir(root)).filter(n=>n.startsWith('.diagnostic-hub-export-')).length,0);
            if(admitted)a.equal(await fs.readFile(out,'utf8'),'new export\ncomplete\n');
            else await a.rejects(fs.stat(out),{code:'ENOENT'});
        }
    }finally{
        if(prior===undefined)delete process.env.HUB_RETAINED_CANCEL_PROOF_DIR;
        else process.env.HUB_RETAINED_CANCEL_PROOF_DIR=prior;
        await fs.rm(root,{recursive:true,force:true});
    }
});
