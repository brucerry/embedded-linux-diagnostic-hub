'use strict';
const fs=require('node:fs'),f=fs.promises,p=require('node:path'),a=require('node:assert/strict'),crypto=require('node:crypto');
const [mode,root,lower]=process.argv.slice(2);
const q=require('./qualification-a-pins.json');
const app='Diagnostic-Hub-linux-x64',src=lower+'/src';
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const h=path=>sha(fs.readFileSync(path));
(async()=>{
 a(['prepare','assemble','verify'].includes(mode));
 a.equal(fs.realpathSync(root),root);a.equal(fs.realpathSync(lower),lower);
 a.notEqual(root,lower);
 a.equal(p.dirname(root),p.dirname(lower));
 if(mode==='prepare'){
  a.deepEqual(fs.readdirSync(lower),[]);
  fs.cpSync(root+'/src',src,{recursive:true});
  for(const key of ['dist','dist-electron']){
   const item=src+'/'+key;
   if(fs.existsSync(item))fs.renameSync(item,lower+'/old-'+key);
  }
  for(const key of ['package.json','package-lock.json']){
   const file=src+'/'+key;
   let text=fs.readFileSync(file,'utf8');
   const count=key==='package.json'?1:2;
   for(let i=0;i<count;i++){
    a(text.includes('"version": "0.6.0"'));
    text=text.replace('"version": "0.6.0"','"version": '+JSON.stringify(q.version));
   }
   const j=JSON.parse(text);a.equal(j.version,q.version);
   if(key==='package-lock.json')a.equal(j.packages[''].version,q.version);
   fs.writeFileSync(file,text);
  }
  return;
 }
 if(mode==='verify'){
  const archive=lower+'/'+app+'.tar.gz';
  a.equal(fs.statSync(archive).size,q.archive.bytes);
  a.equal(h(archive),q.archive.sha256);
  console.log('Private predecessor archive matches exact local build; no upload.');
  return;
 }
 const A=require(src+'/node_modules/@electron/asar');
 for(const [k,expected] of Object.entries(q.entries))a.equal(h(src+'/dist-electron/'+k),expected,k);
 const out=lower+'/'+app;
 fs.cpSync(root+'/'+app,out,{recursive:true,preserveTimestamps:true});
 const dest=out+'/resources/app.asar', original=lower+'/asar-tree';
 // Do not inherit the newer permanent-entry code from the copied package.
 const standalone=out+'/resources/linux-setup-install.cjs';
 fs.copyFileSync(src+'/dist-electron/linux-setup-install.cjs',standalone);
 fs.chmodSync(standalone,0o644);
 a.equal(h(standalone),q.entries['linux-setup-install.cjs']);
 A.extractAll(root+'/'+app+'/resources/app.asar',original);
 const versioned=original+'/package.json';
 const text=fs.readFileSync(versioned,'utf8');
 a.equal(text.split('"version": "0.6.0"').length,2);
 fs.writeFileSync(versioned,text.replace('"version": "0.6.0"','"version": '+JSON.stringify(q.version)));
 fs.renameSync(original+'/dist',lower+'/old-b-renderer');
 fs.cpSync(src+'/dist',original+'/dist',{recursive:true});
 for(const name of Object.keys(q.entries)) fs.copyFileSync(src+'/dist-electron/'+name,original+'/dist-electron/'+name);
 const fresh=lower+'/predecessor.app.asar';
 await A.createPackageWithOptions(original,fresh,{dot:true});
 a.equal(JSON.parse(A.extractFile(fresh,'package.json').toString()).version,q.version);
 a.equal(sha(A.extractFile(fresh,'dist-electron/main.cjs')),q.entries['main.cjs']);
 fs.copyFileSync(fresh,dest);fs.chmodSync(dest,0o644);
 const {createLinuxReviewCapability}=await import(src+'/scripts/lib/linux-review-package.mjs');
 fs.writeFileSync(out+'/resources/linux-setup-review.json',
    JSON.stringify(createLinuxReviewCapability(q.version,fs.readFileSync(out+'/resources/linux-setup-review.cjs')))+'\n');
 for(const [rel,wanted] of Object.entries(q.changedMembers)){
  a.equal(h(out+'/'+rel),wanted.sha256,rel);
  const st=fs.statSync(out+'/'+rel);
  a.equal(st.size,wanted.bytes,rel);a.equal(st.mode&0o777,wanted.mode,rel);
 }
})().catch(e=>{console.error(e.message);process.exitCode=1});
