import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { candidateProfileCensus } from './fixtures/memory-product-candidate-profile-census';
test('private profile census counts regular bytes and link metadata but never target content',async()=>{
    const parent=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'hub-profile-census-'));
    try{
        const root=path.join(parent,'profile'), external=path.join(parent,'other');
        await fs.mkdir(root); await fs.mkdir(external);
        await fs.writeFile(path.join(external,'large'),Buffer.alloc(1024*1024,1));
        await fs.writeFile(path.join(root,'data'),Buffer.alloc(64,2));
        await fs.mkdir(path.join(root,'nested'));
        await fs.writeFile(path.join(root,'nested','small'),Buffer.alloc(8,3));
        await fs.symlink(external,path.join(root,'SingletonSocket'),'dir');
        await fs.symlink('does-not-exist',path.join(root,'SingletonLock'));
        const result=await candidateProfileCensus(root);
        assert.equal(result.fileBytes,72);
        assert.equal(result.regularFiles,2);
        assert.equal(result.metadata.length,2);
        assert.equal(result.metadataBytes,(await fs.lstat(path.join(root,'SingletonSocket'))).size+
            (await fs.lstat(path.join(root,'SingletonLock'))).size);
        assert.equal(result.logicalBytes,result.fileBytes+result.metadataBytes);
        await fs.symlink(root,path.join(parent,'alias'),'dir');
        await assert.rejects(candidateProfileCensus(path.join(parent,'alias')), /physical/);
    }finally{await fs.rm(parent,{recursive:true});}
});
