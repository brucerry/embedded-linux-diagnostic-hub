import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {isBuiltin} from 'node:module';
import {rolldown} from '../../../node_modules/rolldown/dist/index.mjs';
import {linuxDesktopSshAlias} from './linux-desktop-ssh-alias.mjs';
const host={platform:process.platform,arch:process.arch};
const report={generatedAppExecuted:false,packageScriptsExecuted:false,desktop:[]};
async function compile(lane,input){
    const plugins=linuxDesktopSshAlias({lane,...host});
    const external=['electron','original-fs',...(plugins.length?[]:['ssh2'])];
    const bundle=await rolldown({input,plugins,external,platform:'node',onwarn(w){throw Error(w.message)}});
    try{
        const dir=path.join('bundles',lane);
        await mkdir(dir,{recursive:true});
        const filename=path.basename(input).replace(/\.(?:cts|ts)$/,'.cjs');
        const {output}=await bundle.write({file:path.join(dir,filename),format:'cjs',codeSplitting:false});
        assert.equal(output.length,1);
        const chunk=output[0];
        assert.equal(chunk.type,'chunk');
        assert.ok(!chunk.moduleIds.some(id=>/(?:^|\/)node_modules\/(?:@automattic\/)?ssh2(?:\/|$)/.test(id)));
        const direct=[...chunk.code.matchAll(/(?:require|import)\(\s*["']([^"']+)["']\s*\)/g)].map(m=>m[1]);
        assert.ok(!direct.some(id=>['./'+filename,filename].includes(id)));
        const runtimeImports=[...new Set([...chunk.imports,...chunk.dynamicImports])].filter(id=>id!==filename).sort();
        assert.ok(runtimeImports.every(id=>isBuiltin(id)||external.includes(id)||(plugins.length&&id==='@automattic/ssh2')));
        return {input, imports:runtimeImports,
            sha256:createHash('sha256').update(chunk.code).digest('hex')};
    } finally {await bundle.close();}
}
const gateway='gateway/main.ts';
const baseline=await compile('baseline',gateway);
assert.ok(baseline.imports.includes('ssh2'));
for(const input of ['electron/main.ts','electron/preload.ts','scripts/linux-setup-review.cts',
 'scripts/linux-setup-install.cts','scripts/linux-setup-bootstrap.cts']){
    const row=await compile('linux-desktop',input);
    if(input==='electron/main.ts') assert.ok(row.imports.includes('@automattic/ssh2'));
    if(input==='electron/preload.ts') assert.deepEqual(row.imports,['electron']);
    assert.ok(!row.imports.includes('ssh2'));
    report.desktop.push(row);
}
const after=await compile('gateway',gateway);
assert.deepEqual(baseline,after);
report.gatewayRolldownControl=after;
console.log(JSON.stringify(report,null,2));
await writeFile('verification-file-names.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});
