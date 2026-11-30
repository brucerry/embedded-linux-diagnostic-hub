import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';

assert.equal(process.argv.length,3);
const root=fs.realpathSync(process.argv[2]);
assert.equal(root,path.join(fs.realpathSync(process.env.RUNNER_TEMP),'helper-only'));
assert.ok(process.getuid()>0&&process.getuid()===process.geteuid());
const rootStat=fs.lstatSync(root);
assert.ok(rootStat.isDirectory()&&rootStat.uid===process.getuid()&&(rootStat.mode&0o777)===0o700);
const stage=path.join(root,'installer-stage');
const seeded=path.join(stage,'source');
const emit=path.join(stage,'final-emit');
const requireStage=createRequire(path.join(stage,'private.cjs'));
const asar=requireStage('@electron/asar');
const {planLinuxPermanentEnvelope}=await import(path.join(seeded,'scripts/lib/linux-setup-envelope.ts'));
const {createLinuxReviewCapability}=await import(path.join(seeded,'scripts/lib/linux-review-package.mjs'));
const version='0.6.0-qualification.0';
const src='8078fb5f83b4d87c70e9806b1f90881a5c26da05';
const runtime=path.join(root,'vendor'), inputs=path.join(root,'fixture-inputs'), output=path.join(root,'checked-envelope');
const sha=x=>createHash('sha256').update(x).digest('hex');
const hash=(file)=>sha(fs.readFileSync(file));
const write=(dir,rel,bytes,mode=0o644)=>{
    fs.mkdirSync(path.join(dir,path.dirname(rel)),{recursive:true,mode:0o700});
    fs.writeFileSync(path.join(dir,rel),bytes,{flag:'wx',mode});
    fs.chmodSync(path.join(dir,rel),mode);
};
const sorted=(a,b)=>a.path<b.path?-1:a.path>b.path?1:0;
function inventory(dir,prefix=''){
    return fs.readdirSync(dir,{withFileTypes:true}).flatMap(ent=>{
        const f=path.join(dir,ent.name), rel=prefix+ent.name;
        const st=fs.lstatSync(f);
        assert.ok(st.uid===process.getuid()&&!(st.mode&0o7022));
        if(ent.isDirectory()) return inventory(f,rel+'/');
        assert.ok(ent.isFile()&&st.nlink===1);
        return [{path:rel,bytes:st.size,sha256:hash(f),mode:st.mode&0o777}];
    }).sort(sorted);
}
const shippedRuntime=['electron','libffmpeg.so','icudtl.dat','resources.pak','snapshot_blob.bin','v8_context_snapshot.bin'];
assert.deepEqual(fs.readdirSync(runtime).sort(),[...shippedRuntime].sort());
for(const n of shippedRuntime){
    const bytes=fs.readFileSync(path.join(runtime,n));
    if(n==='electron') assert.equal(sha(bytes),'9155dd17c16f0edeaadb74db4fd91e2730511cca83e8b130d59bab57aa4d4e4b');
    write(inputs,n==='electron'?'diagnostic-hub':n,bytes,n==='electron'?0o755:0o644);
}
const abi=JSON.parse(fs.readFileSync(path.join(root,'helper-abi.json')));
const helper=fs.readFileSync(path.join(root,'diagnostic_hub_rename_noreplace.node'));
assert.equal(abi.kind,'native-helper-elf-abi');
assert.equal(abi.sha256,sha(helper));
assert.equal(fs.readFileSync(path.join(root,'helper-build.sha256'),'ascii'),abi.sha256+'\n');
write(inputs,'resources/diagnostic_hub_rename_noreplace.node',helper);
const expected=JSON.parse(fs.readFileSync(new URL('./emitted-digests.json',import.meta.url)));
assert.deepEqual(JSON.parse(fs.readFileSync(path.join(stage,'emitted-digests.json'))),expected);
assert.equal(Object.keys(expected).length,24);
for(const [rel,digest] of Object.entries(expected)){
    const bytes=fs.readFileSync(path.join(emit,rel));
    assert.equal(sha(bytes),digest);
    write(inputs,'resources/'+rel,bytes);
}
const entry=fs.readFileSync(path.join(emit,'scripts/linux-setup-install.cjs'),'utf8');
const rewritten=entry.replaceAll('require("../electron/','require("./electron/');
assert.equal((entry.match(/require\("\.\.\/electron\//g)||[]).length,3);
write(inputs,'resources/linux-setup-install.cjs',rewritten);
for(const [file,out] of [['linux-launcher.sh','AppRun'],
        ['linux-installed-launcher.sh','resources/linux-installed-AppRun'],
        ['linux-setup-install.sh','resources/linux-setup-install.sh']]){
    write(inputs,out,fs.readFileSync(path.join(seeded,'scripts',file)),0o755);
}
const review=Buffer.from('/* diagnostic fixture: read-only review bytes, not a product */\n');
write(inputs,'resources/linux-setup-review.cjs',review);
write(inputs,'resources/linux-setup-review.json',JSON.stringify(createLinuxReviewCapability(version,review))+'\n',0o600);
write(inputs,'resources/linux-setup-bootstrap.cjs','/* diagnostic fixture has no bootstrap entry */\n');
const semver=path.join(stage,'node_modules/semver');
for(const row of inventory(semver))
    write(inputs,'resources/node_modules/semver/'+row.path,fs.readFileSync(path.join(semver,row.path)));
const asarInput=path.join(root,'fixture-asar');
write(asarInput,'package.json',JSON.stringify({name:'embedded-linux-diagnostic-hub',version,fixture:true})+'\n');
const asarOut=path.join(inputs,'resources/app.asar');
await asar.createPackage(asarInput,asarOut);
assert.deepEqual(asar.listPackage(asarOut),['/package.json']);
assert.deepEqual(JSON.parse(asar.extractFile(asarOut,'package.json')),{name:'embedded-linux-diagnostic-hub',version,fixture:true});

// The planner's input archive is the separately prepared diagnostic tar, not a release receipt.
const files=inventory(inputs);
const archivePath=path.join(root,'fixture.tar.gz');
const {spawnSync}=await import('node:child_process');
const tar=spawnSync('/usr/bin/tar',['--format=ustar','-czf',archivePath,'-C',inputs,'.'],{
    env:{PATH:'/usr/bin:/bin',LC_ALL:'C'},stdio:['ignore','ignore','inherit'],timeout:75000});
assert.equal(tar.status,0);
const plan=planLinuxPermanentEnvelope({
    platform:'linux',arch:'x64',uid:process.getuid(),euid:process.geteuid(),
    home:root,sourceRoot:inputs,outputRoot:output,archivePath,
    archive:{asset:'Diagnostic-Hub-linux-x64.tar.gz',bytes:fs.statSync(archivePath).size,sha256:hash(archivePath)},
    layout:'flat-linux-portable',version,sourceCommit:src,files,inventorySHA256:sha(JSON.stringify(files))
});
for(const member of plan.files){
    const from=member.path==='AppRun'?plan.appRunSource:member.path;
    const bytes=fs.readFileSync(path.join(inputs,from));
    assert.equal(sha(bytes),member.sha256);
    write(output,'app/'+member.path,bytes,member.mode);
}
write(output,'diagnostic-hub-setup-payload.json',plan.descriptor,0o600);
assert.deepEqual(inventory(path.join(output,'app')),plan.files);
assert.equal(hash(path.join(output,'diagnostic-hub-setup-payload.json')),plan.descriptorSHA256);
assert.deepEqual(fs.readdirSync(output).sort(),['app','diagnostic-hub-setup-payload.json']);
const receipt={kind:'runner-local-diagnostic-envelope',qualification:false,installerRan:false,sourceCommit:src,
    helperSha256:abi.sha256,descriptorSha256:plan.descriptorSHA256,fileCount:plan.files.length};
write(root,'fixture-receipt.json',JSON.stringify(receipt)+'\n',0o600);
console.log(JSON.stringify(receipt));
