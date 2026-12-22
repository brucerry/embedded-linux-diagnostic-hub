import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {bindMeasuredOutputRetirement} from './native-measured-output-retirement';
async function fixture(){
    const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'hub-measured-output-')));
    const file=path.join(root,'report-'+randomUUID()+'.json');
    const data=Buffer.alloc(33*1024**2+64,97);
    await fs.writeFile(file,data,{mode:0o600,flag:'wx'});
    const other=path.join(root,'other');await fs.writeFile(other,'keep');
    const input={root,file,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};
    return {root,file,data,other,input};
}
test('stream large output witness, join, remove only exact file',async()=>{
    const x=await fixture();
    try {
        const bound=await bindMeasuredOutputRetirement(x.input);
        await bound.verify();
        let joins=0;
        assert.deepEqual(await bound.retire(async()=>{joins++}),
            {bytes:x.input.bytes,sha256:x.input.sha256,removed:true});
        assert.equal(joins,1);
        assert.equal(await fs.readFile(x.other,'utf8'),'keep');
        await assert.rejects(bound.retire(async()=>{}));
    }finally{await fs.rm(x.root,{recursive:true,force:true})}
});
test('refuse changed identity or unsuccessful join, leave exact output intact',async()=>{
    const x=await fixture();
    try{
        let bound=await bindMeasuredOutputRetirement(x.input);
        await assert.rejects(bound.retire(async()=>{throw Error('owner active')}));
        assert.equal((await fs.stat(x.file)).size,x.input.bytes);
        bound=await bindMeasuredOutputRetirement(x.input);
        await fs.rename(x.file,x.file+'.old');
        await fs.writeFile(x.file,x.data,{mode:0o600,flag:'wx'});
        await assert.rejects(bound.retire(async()=>{}));
        assert.equal((await fs.stat(x.file)).size,x.input.bytes);
    }finally{await fs.rm(x.root,{recursive:true,force:true})}
});

test('bind viewer download by exact ordinal, basename and format',async()=>{
    const x=await fixture();
    try{
        const name='viewer flow.svg',ordinal=17,format='svg';
        const target=path.join(x.root,'17-viewer_flow.svg');
        await fs.rename(x.file,target);
        const input={...x.input,file:target,viewerDownload:{ordinal,name,format}};
        await assert.rejects(bindMeasuredOutputRetirement({...input,viewerDownload:{ordinal:18,name,format}}));
        await assert.rejects(bindMeasuredOutputRetirement({...input,viewerDownload:{ordinal,name,format:'png'}}));
        assert.equal((await fs.stat(target)).size,x.input.bytes);
        const bound=await bindMeasuredOutputRetirement(input);
        assert.equal((await bound.retire(async()=>{})).removed,true);
        assert.equal(await fs.readFile(x.other,'utf8'),'keep');
    }finally{await fs.rm(x.root,{recursive:true,force:true})}
});
