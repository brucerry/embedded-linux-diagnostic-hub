const {test}=require('node:test');
const a=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {nativePort,hashBoundImage}=require('./read-native-startup.cjs');
const x={pid:123,birth:'1777777',executable:'/private/demo.app/Contents/MacOS/Diagnostic Hub',sha256:'b'.repeat(64)};
const good={status:0,stderr:'',stdout:'{"outcome":"runtime-identity-matched"}'};
test('verified native identity brackets exact executable hash',()=>{
 const seen=[];
 const call=(w,args,opts)=>{
  a.equal(w,'/owned/helper');a.deepEqual(args,['--verify-runtime','123','1777777',x.executable]);
  a.equal(opts.timeout,3000);a.equal(opts.maxBuffer,4096);seen.push('process');return good;
 };
 const hash=(p)=>{a.equal(p,x.executable);seen.push('bytes');return x.sha256;};
 a.deepEqual(nativePort('/owned/helper',x,call,hash)(),x);
 a.deepEqual(seen,['process','bytes','process']);
});
test('failed process identity, wrong bytes, extra metadata and churn fail closed',()=>{
 let n=0;
 a.equal(nativePort('/owned/helper',x,()=>good,()=> '0'.repeat(64))(),null);
 a.equal(nativePort('/owned/helper',x,()=> ++n===1?good:{...good,status:1},()=>x.sha256)(),null);
 a.equal(nativePort('/owned/helper',x,()=>({...good,stdout:'{"outcome":"runtime-identity-matched","extra":1}'}),()=>x.sha256)(),null);
 a.equal(nativePort('/owned/helper',x,()=>({...good,stderr:'warning'}),()=>x.sha256)(),null);
});
test('exact byte hash follows no link and does not allow hard-linked replacement',()=>{
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'hub-startup-image-')));
 const image=path.join(root,'image'),link=path.join(root,'link');
 try{
  const bytes=Buffer.from('unexecuted synthetic bytes');
  fs.writeFileSync(image,bytes,{mode:0o600});
  a.equal(hashBoundImage(image),createHash('sha256').update(bytes).digest('hex'));
  fs.symlinkSync(image,link);a.throws(()=>hashBoundImage(link));fs.unlinkSync(link);
  fs.linkSync(image,link);a.throws(()=>hashBoundImage(image));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
