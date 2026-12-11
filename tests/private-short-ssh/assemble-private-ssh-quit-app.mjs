import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {copyFile,lstat,mkdir,mkdtemp,readFile,readdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {instrument,attachPrivateSnapshot} from './native-ack-snapshot-bundle.mjs';

import {observeFrozenQuit} from './linux-readback-final-with-receipt.mjs';

const source='/workspace/shared/recover-1717.IoRYHN/hub',renderer='/workspace/shared/hub-short-ssh-renderer.wQiFtD';
const main=path.join(source,'electron/main.ts'), preload=path.join(source,'electron/preload.ts');
const sha=data=>createHash('sha256').update(data).digest('hex');
const read=(p)=>readFile(p,'utf8');
const pins={
     preload:'66a7ddd3380603ef9263afc85e126478c3268b3a4ee7deb53b3d54e015afed15',
     lock:'8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d',
     ui:'81c7ea3f2d031c3ca93cef41ae113a2d39f72c8fc8e534dacb877da46b6292cd',
};
const git=args=>execFileSync('git',args,{cwd:source,encoding:'utf8'}).trim();
assert.equal(git(['rev-parse','HEAD']),'84eaa2f27949c3964950bea0f371b512aab75d91');
assert.equal(git(['status','--porcelain']),'');
const lockBytes=await readFile(path.join(source,'package-lock.json'));
assert.equal(sha(lockBytes),pins.lock);
const lock=JSON.parse(lockBytes);
assert.equal(sha(await readFile(preload)),pins.preload);
assert.equal(sha(await readFile(path.join(renderer,'index.html'))),pins.ui);
const frozenMain=await read(main);
const sshMain=attachPrivateSnapshot(instrument(frozenMain,await read(new URL('./native-ack-witness.mjs',import.meta.url))));
const quitMain=observeFrozenQuit(frozenMain,await read(path.join(source,'electron/linux-setup-readback-native.ts')),
    await read(path.join(source,'shared/quit-cleanup.ts')),await read(new URL('./linux-readback-owner-view.mjs',import.meta.url)),
    await read(new URL('./linux-readback-quit-receipt.mjs',import.meta.url)));
const boundary="            if (outcome.status === 'ready') app.quit();";
const [before,after]=frozenMain.split(boundary);
assert.equal(sshMain.split(boundary).length,2);
assert.equal(quitMain.split(before).length,2);
const [imports,tail]=quitMain.split(before);
assert.ok(tail.endsWith(after));
const mainSource=imports+sshMain.replace(boundary,tail.slice(0,-after.length));
const {build}=await import(pathToFileURL(path.join(source,'node_modules/esbuild/lib/main.js')));
const root=await mkdtemp('/workspace/shared/hub-short-ssh-quit-app.');
const manifest={scope:'test-only-not-release',privateQuitReceipt:true,source:git(['rev-parse','HEAD']),lockSha256:pins.lock,runtimeExecuted:false,files:{}};
async function copyTree(from,to,relative,limit){
    await mkdir(to,{recursive:true});
    for(const ent of (await readdir(from,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
        const input=path.join(from,ent.name), output=path.join(to,ent.name), key=path.join(relative,ent.name);
        if(ent.isDirectory()){await copyTree(input,output,key,limit);continue;}
        assert.ok(ent.isFile() && !ent.name.endsWith('.node'),'Non-regular or native dependency input');
        const stat=await lstat(input); assert.ok(stat.size<=limit);
        await copyFile(input,output); manifest.files[key]=sha(await readFile(output));
    }
}
await copyTree(renderer,path.join(root,'dist'),'dist',10*1024*1024);
for(const name of ['ssh2','asn1','bcrypt-pbkdf','safer-buffer','tweetnacl']){
    const dir=path.join(source,'node_modules',name);
    const metadata=JSON.parse(await read(path.join(dir,'package.json')));
    assert.equal(metadata.version,lock.packages['node_modules/'+name].version,'Dependency version mismatch');
    await copyTree(dir,path.join(root,'node_modules',name),'node_modules/'+name,10*1024*1024);
}
await build({absWorkingDir:source,entryPoints:[main,preload],bundle:true,platform:'node',format:'cjs',
    outdir:path.join(root,'dist-electron'),outExtension:{'.js':'.cjs'},external:['electron','ssh2'],
    plugins:[{name:'private-main-only',setup(b){b.onLoad({filter:/\/electron\/main\.ts$/},args=>{
        assert.equal(args.path,main);
        return {contents:mainSource,loader:'ts',resolveDir:path.dirname(main)};
    });}}]});
for(const name of ['main.cjs','preload.cjs']){
    const rel='dist-electron/'+name, file=path.join(root,rel);
    execFileSync(process.execPath,['--check',file]);
    manifest.files[rel]=sha(await readFile(file));
}
const original=JSON.parse(await read(path.join(source,'package.json')));
const metadata=JSON.stringify({name:original.name,version:original.version,productName:original.productName,main:'dist-electron/main.cjs'});
await writeFile(path.join(root,'package.json'),metadata);
manifest.files['package.json']=sha(metadata);
const receipt=JSON.stringify(manifest,null,2)+'\n';
await writeFile(path.join(root,'build-only-receipt.json'),receipt);
console.log(JSON.stringify({root,files:Object.keys(manifest.files).length,receiptSha256:sha(receipt),runtimeExecuted:false}));
