import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {chmod,mkdtemp,mkdir,writeFile,readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {readOwnedOutput} from './snapshot.mjs';
import {verifyNativeJsonReport} from './report-witness.mjs';
export async function exerciseRejectedNativeDestination({app,view,root,expect,captureEvidence}) {
  const out=await mkdtemp(join(root,'recovery-out-'));await chmod(out,0o700);
  const bad=join(out,'directory.json'),name='report.json',file=join(out,name),sentinel=Buffer.from('directory content must survive');
  let installed=false;
  try{
    await mkdir(bad,{mode:0o700});
    await writeFile(join(bad,'sentinel'),sentinel,{flag:'wx',mode:0o600});
    await app.evaluate(({dialog},paths)=>{
      if(globalThis.__hubTestRecoveryDestination)throw Error('Recovery fixture already installed');
      const original=dialog.showSaveDialog;let calls=0;
      globalThis.__hubTestRecoveryDestination={calls:()=>calls,restore:()=>{dialog.showSaveDialog=original;delete globalThis.__hubTestRecoveryDestination;}};
      dialog.showSaveDialog=async()=>{
        const filePath=paths[calls++];
        if(!filePath)throw Error('Unexpected recovery Save dialog');
        return {canceled:false,filePath};
      };
    },[bad,file]);installed=true;
    const button=view.getByRole('button',{name:'Download QA results',exact:true});
    await view.getByLabel('Export format',{exact:true}).selectOption('json');
    const calls=()=>app.evaluate(()=>globalThis.__hubTestRecoveryDestination.calls());
    await button.click();
    await expect.poll(calls,{timeout:8000}).toBe(1);
    await expect(view.getByRole('alert').filter({hasText:'Native Results export did not complete.'})).toBeVisible({timeout:12000});
    await expect(button).toBeEnabled();
    assert.deepEqual(await readdir(out),['directory.json']);
    assert.deepEqual(await readdir(bad),['sentinel']);
    assert.deepEqual(await readOwnedOutput(bad,'sentinel',1024),sentinel);
    await button.click();
    await expect.poll(calls,{timeout:8000}).toBe(2);
    await expect(view.getByText('Export saved.',{exact:true})).toBeVisible({timeout:100000});
    await expect(button).toBeEnabled();
    const verified=verifyNativeJsonReport(await readOwnedOutput(out,name,128*1024**2),captureEvidence);
    assert.deepEqual((await readdir(out)).sort(),['directory.json','report.json']);
    assert.deepEqual(await readOwnedOutput(bad,'sentinel',1024),sentinel);
    return {destinationId:createHash('sha256').update(out).digest('hex').slice(0,32),outsideControlPreserved:true,partials:0,diagnosticOnly:true,memoryQualified:false,stage:'rejected-directory-destination',...verified};
  }finally{
    if(installed)await app.evaluate(()=>globalThis.__hubTestRecoveryDestination.restore()).catch(()=>{});
    await rm(out,{recursive:true,force:true});
  }
}
