const {createHash}=require('node:crypto');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const [archiveModule,fresh,root]=process.argv.slice(2);
const asar=require(archiveModule);
const folder=path.join(root,'Diagnostic-Hub-linux-x64'), archive=path.join(folder,'resources/app.asar');
const payload=path.join(root,'payload'), checkout=path.join(root,'source');
const hash=b=>createHash('sha256').update(b).digest('hex');
function files(root){
 const tree=fs.readdirSync(root,{recursive:true,withFileTypes:true});
 for(const e of tree) assert.ok(e.isDirectory()||e.isFile());
 return tree.filter(e=>e.isFile()).map(e=>path.relative(root,path.join(e.parentPath,e.name))).sort();
}
(async()=>{
 const original=fs.readFileSync(archive);
 assert.equal(hash(original),'4a72fbcc78992d2b5efcc72cfb61babc04616900a408971a39a88295e62794a3');
 asar.extractAll(archive,payload);
 fs.rmSync(path.join(payload,'dist'),{recursive:true});
 fs.cpSync(path.join(fresh,'dist'),path.join(payload,'dist'),{recursive:true});
 const renderer={};
 for(const f of files(path.join(fresh,'dist'))) renderer[f]=hash(fs.readFileSync(path.join(fresh,'dist',f)));
 assert.equal(renderer['index.html'],'6a76e6bd605fef20a90f419e257cda3686c93326cef78a7779308ce0cb7dec17');
 const close=path.join(root,'fresh.asar');
 await asar.createPackageWithOptions(payload,close,{dot:true});
 for(const f of files(payload)) assert.deepEqual(asar.extractFile(close,f),fs.readFileSync(path.join(payload,f)),f);
 for(const [f,sha] of Object.entries(renderer)) assert.equal(hash(asar.extractFile(close,'dist/'+f)),sha,f);
 fs.renameSync(close,archive);
 const resources=path.join(folder,'resources');
 for(const name of ['linux-setup-review.cjs','linux-setup-review.json','linux-setup-install.cjs','linux-setup-bootstrap.cjs','diagnostic_hub_rename_noreplace.node','linux-setup-install.sh','linux-installed-AppRun'])
     fs.unlinkSync(path.join(resources,name));
 await require(path.join(checkout,'scripts/linux-after-pack.cjs'))({
     electronPlatformName:'linux',appOutDir:folder,arch:1,packager:{appInfo:{version:'0.6.0'}}});
 const readback={};
 for(const name of ['linux-setup-review.cjs','linux-setup-install.cjs','linux-setup-bootstrap.cjs']){
     const target=fs.readFileSync(path.join(resources,name));
     assert.deepEqual(target,fs.readFileSync(path.join(checkout,'dist-electron',name)));
     readback[name]=hash(target);
 }
 const helper=JSON.parse(fs.readFileSync(path.join(fresh,'dist-linux-native/build-info.json')));
 assert.equal(hash(fs.readFileSync(path.join(resources,helper.filename))),helper.sha256);
 readback[helper.filename]=helper.sha256;
 console.log(JSON.stringify({renderer,resources:readback,helperReceiptSHA256:hash(fs.readFileSync(path.join(fresh,'dist-linux-native/build-info.json'))),asar:hash(fs.readFileSync(archive)),releaseAdmission:false}));
})().catch(e=>{console.error(e);process.exitCode=1});
