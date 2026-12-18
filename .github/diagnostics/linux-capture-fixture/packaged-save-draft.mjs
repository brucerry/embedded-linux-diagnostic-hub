import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {verifyNativeJsonReport} from './report-witness.mjs';
import {chmod,mkdtemp,writeFile,readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {readOwnedOutput} from './snapshot.mjs';

// Control only native destination selection; run against a stock, hash-pinned launch.
export async function exercisePackagedSaveCancel({app,view,root,expect,captureEvidence}) {
  const out=await mkdtemp(join(root,'cancel-out-')), name='report.json', filePath=join(out,name);
  await chmod(out,0o700);
  const original=Buffer.from('sentinel: existing file must survive cancellation');
  let installed=false;
  try {
    await writeFile(filePath,original,{flag:'wx',mode:0o600});
    await app.evaluate(({dialog},filePath)=>{
      assertNoDuplicate();
      function assertNoDuplicate(){if(globalThis.__hubTestSaveDestination)throw Error('Save fixture already installed');}
      const original=dialog.showSaveDialog;
      let calls=0,release;
      globalThis.__hubTestSaveDestination={
        calls:()=>calls,
        release:()=>release?.(),
        restore:()=>{release?.();dialog.showSaveDialog=original;delete globalThis.__hubTestSaveDestination;},
      };
      dialog.showSaveDialog=async()=>{
        if(++calls===1)await new Promise(resolve=>{release=resolve;});
        else if(calls!==2)throw Error('Unexpected additional native Save dialog');
        return {canceled:false,filePath};
      };
    },filePath);
    installed=true;
    const download=view.getByRole('button',{name:'Download QA results',exact:true});
    const cancel=view.getByRole('button',{name:'Cancel export',exact:true});
    const calls=()=>app.evaluate(()=>globalThis.__hubTestSaveDestination.calls());
    await view.getByLabel('Export format',{exact:true}).selectOption('json');
    await download.click();
    await expect.poll(calls,{timeout:8000}).toBe(1);
    await expect(cancel).toBeVisible({timeout:8000});
    await cancel.click();
    await expect(download).toBeDisabled();
    await app.evaluate(()=>globalThis.__hubTestSaveDestination.release());
    await expect(view.getByText('Export cancelled.',{exact:true})).toBeVisible({timeout:12000});
    await expect(download).toBeEnabled();
    assert.deepEqual(await readOwnedOutput(out,name,128*1024**2),original);
    assert.deepEqual(await readdir(out),[name]);
    await download.click();
    await expect.poll(calls,{timeout:8000}).toBe(2);
    await expect(view.getByText('Export saved.',{exact:true})).toBeVisible({timeout:100000});
    await expect(download).toBeEnabled();
    const bytes=await readOwnedOutput(out,name,128*1024**2);
    const verified=verifyNativeJsonReport(bytes,captureEvidence);
    assert.deepEqual(await readdir(out),[name]);
    return {destinationId:createHash('sha256').update(out).digest('hex').slice(0,32),outsideControlPreserved:true,partials:0,diagnosticOnly:true,memoryQualified:false,stage:'awaiting-native-destination',bytes:bytes.length,...verified};
  }finally{
    if(installed)await app.evaluate(()=>globalThis.__hubTestSaveDestination.restore()).catch(()=>{});
    await rm(out,{recursive:true,force:true});
  }
}
