import assert from 'node:assert/strict';
import {mkdtemp,readdir,stat,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readOwnedOutput} from './snapshot.mjs';
import {verifyNativeJsonReport} from './report-witness.mjs';
export async function exercisePackagedPostwrite({app,view,root,expect,captureEvidence,report}) {
  const gateModule=fileURLToPath(new URL('./postwrite-gate.mjs',import.meta.url));
  const download=view.getByRole('button',{name:'Download QA results',exact:true});
  const cancel=view.getByRole('button',{name:'Cancel export',exact:true});
  await view.getByLabel('Export format',{exact:true}).selectOption('json');
  for(const scenario of ['cancel','io-failure']){
    const dir=await mkdtemp(join(root,'native-postwrite-'));
    const name='report.json', filePath=join(dir,name);
    const sentinel=Buffer.from('Hub fixture: preserve previous report');
    await writeFile(filePath,sentinel,{flag:'wx',mode:0o600});
    const old=await stat(filePath);
    let installed=false, verified=false;
    try {
      await app.evaluate(async({dialog},{gateModule,dir,filePath})=>{
        if(globalThis.__hubPostwriteFixture)throw Error('Duplicate test fixture');
        const load=process.getBuiltinModule('node:module').createRequire(process.execPath);
        const physical=load('original-fs');
        const {installPostwriteGate}=load(gateModule);
        const gate=await installPostwriteGate(physical,dir);
        const original=dialog.showSaveDialog;
        let calls=0, gateRestored=false;
        const restoreGate=()=>{if(!gateRestored){gate.restore();gateRestored=true;}};
        globalThis.__hubPostwriteFixture={
          status:()=>({...gate.status(),calls}),
          release:mode=>gate.release(mode),
          restoreGate,
          finish:()=>{try{restoreGate();}finally{dialog.showSaveDialog=original;delete globalThis.__hubPostwriteFixture;}},
          removePicker:()=>{dialog.showSaveDialog=original;delete globalThis.__hubPostwriteFixture;},
        };
        dialog.showSaveDialog=async()=>{
          if(++calls>2)throw Error('Unexpected synthetic report destination');
          return {canceled:false,filePath};
        };
      },{gateModule,dir,filePath});
      installed=true;
      await download.click();
      const status=()=>app.evaluate(()=>globalThis.__hubPostwriteFixture.status());
      await expect.poll(async()=>Boolean((await status()).observed),{timeout:12000}).toBe(true);
      const held=await status();
      assert.equal(held.calls,1);assert.equal(held.opened,1);assert(held.observed>0);
      const drafts=(await readdir(dir)).filter(n=>/^\.diagnostic-hub-export-[0-9a-f-]{36}\.tmp$/.test(n));
      assert.equal(drafts.length,1);
      assert.equal((await stat(join(dir,drafts[0]))).size,held.observed);
      assert.deepEqual(await readOwnedOutput(dir,name,1024),sentinel);
      report('export-real-write-held',{scenario,bytes:held.observed});
      if(scenario==='cancel'){
        await cancel.click();
        await expect(cancel).toBeDisabled({timeout:3000});
        await app.evaluate(()=>globalThis.__hubPostwriteFixture.release('continue'));
        await expect(view.getByText('Export cancelled.',{exact:true})).toBeVisible({timeout:12000});
      }else{
        await app.evaluate(()=>globalThis.__hubPostwriteFixture.release('fail'));
        await expect(view.getByRole('alert').filter({hasText:'Native Results export did not complete.'})).toBeVisible({timeout:12000});
      }
      await expect(download).toBeEnabled();
      assert.deepEqual(await readdir(dir),[name]);
      const unchanged=await stat(filePath);
      assert.deepEqual([unchanged.dev,unchanged.ino],[old.dev,old.ino]);
      assert.deepEqual(await readOwnedOutput(dir,name,1024),sentinel);
      await app.evaluate(()=>globalThis.__hubPostwriteFixture.restoreGate());
      await download.click();
      await expect(view.getByText('Export saved.',{exact:true})).toBeVisible({timeout:60000});
      assert.equal((await status()).calls,2);
      const result=verifyNativeJsonReport(await readOwnedOutput(dir,name,128*1024**2),captureEvidence);
      assert.deepEqual(await readdir(dir),[name]);
      report('export-postwrite-retry-verified',{scenario,...result});
      verified=true;
    } finally {
      if(installed){
        await app.evaluate((clean)=>{
          const fixture=globalThis.__hubPostwriteFixture;
          if(clean)fixture.removePicker();else fixture.finish();
        },verified);
      }
      if(verified)await rm(dir,{recursive:true,force:false});
    }
  }
}
