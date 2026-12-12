import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {NativeCaptureHost} from '../../electron/capture-host';

const root=await fs.mkdtemp(path.join(os.tmpdir(),'hub-empty-refusal-'));
let host: NativeCaptureHost | undefined;
try {
    const profile=path.join(root,'profile'), downloads=path.join(root,'downloads');
    await fs.mkdir(profile,{mode:0o700});
    await fs.mkdir(downloads,{mode:0o700});
    const file=path.join(downloads,'empty.json');
    let invite=Promise.withResolvers<void>(), choose=Promise.withResolvers<string|null>();
    host=await NativeCaptureHost.open(profile,{profileOwned:true},async format=>{
        assert.equal(format,'json');
        invite.resolve();
        return choose.promise;
    });
    const request={op:'export',format:'json',scope:{filter:{transport:'serial',query:'__deterministically_empty__'}}};
    let settled=false;
    const pending=host.dispatch(request).finally(()=>{settled=true;});
    await invite.promise;
    assert.equal(settled,false);
    choose.resolve(file);
    const refusal=await pending;
    assert.deepEqual(refusal,{ok:false,error:{code:'invalid',message:'No stored captures match this export.'}});
    assert.deepEqual(await fs.readdir(downloads),[]);
    invite=Promise.withResolvers<void>();choose=Promise.withResolvers<string|null>();
    const cancelled=host.dispatch(request);
    await invite.promise;
    choose.resolve(null);
    assert.deepEqual(await cancelled,{ok:true,value:false});
    assert.deepEqual(await fs.readdir(downloads),[]);
} finally {
    try{await host?.shutdown();}finally{await fs.rm(root,{recursive:true,force:true});}
}
console.log('Native Save destination is requested first; approved empty export gives exact error and no files; cancel is distinct.');
