const {test}=require('node:test');
const a=require('node:assert/strict');
const f=require('node:fs');
const p=require('node:path');
const {tmpdir}=require('node:os');
const {stages,readOwnedStartup:read}=require('./reader.cjs');
const nonce='a'.repeat(32);
const expected={pid:100,birth:'123456789',executable:'/private/demo.app/Contents/MacOS/Diagnostic Hub',sha256:'b'.repeat(64)};
function fixture(fn){
  const root=f.realpathSync(f.mkdtempSync(p.join(tmpdir(),'hub-reader-test-')));
  const d=p.join(root,'hub-mac-startup-'+nonce), x=p.join(d,'startup.ndjson');
  f.mkdirSync(d,{mode:0o700});
  const input=(count=10,changes={},newline='\n')=>stages.slice(0,count).map((stage,seq)=>JSON.stringify({
    schema:1,run:nonce,pid:expected.pid,seq,stage,...changes,
  })).join('\n')+newline;
  const write=(v,mode=0o600)=>f.writeFileSync(x,v,{mode});
  try{fn({root,d,x,input,write,run:(observe=()=>({...expected}),port=f)=>read(d,nonce,expected,observe,port)});}
  finally{f.rmSync(root,{recursive:true,force:true});}
}
test('whole sequence and valid pre-window prefix each identify only reached stages',()=>fixture(({input,write,run})=>{
  write(input(5));
  a.deepEqual([run().status,run().count,run().reached,run().qualifying],['observed_prefix',5,'ready-handler-registered',false]);
  write(input());
  a.deepEqual([run().status,run().count,run().reached],['observed_prefix',10,'load-url-resolved']);
}));
test('missing and empty evidence are not observed, truncated evidence is incomplete',()=>fixture(({input,write,run})=>{
  a.equal(run().status,'not_observed'); write(''); a.equal(run().status,'not_observed');
  write(input(3,{},'')); a.equal(run().status,'incomplete');
}));
for(const changes of [{pid:101},{run:'e'.repeat(32)},{seq:7},{stage:'window-constructed'},{arbitrary:'not allowed'}])
  test('reject non-exact row '+Object.keys(changes)[0],()=>fixture(({input,write,run})=>{
    write(input(2,changes)); a.equal(run().status,'malformed');
  }));
for(const changes of [{pid:101},{birth:'987654320'},{executable:'/private/foreign'},{sha256:'c'.repeat(64)}])
  test('reject changed second identity '+Object.keys(changes)[0],()=>fixture(({input,write,run})=>{
    write(input(3)); let n=0; a.equal(run(()=>++n===1?expected:{...expected,...changes}).status,'identity_unconfirmed');
  }));
test('deny a symlink, hard link and non-private file before reading',()=>fixture(({root,x,write,run})=>{
  const target=p.join(root,'foreign'); f.writeFileSync(target,'anything',{mode:0o600});
  f.symlinkSync(target,x); a.equal(run().status,'file_refused'); f.unlinkSync(x);
  f.linkSync(target,x); a.equal(run().status,'file_refused'); f.unlinkSync(x);
  write('too public',0o644); a.equal(run().status,'file_refused');
}));
test('reject oversize and invalid UTF-8',()=>fixture(({write,run})=>{
  write(Buffer.alloc(4097,65)); a.equal(run().status,'file_refused');
  write(Buffer.from([255,10])); a.equal(run().status,'malformed');
}));
test('reject content appended during second independent process observation',()=>fixture(({x,input,write,run})=>{
  write(input(3)); let n=0;
  a.equal(run(()=>{if(++n===2)f.appendFileSync(x,'\n');return expected;}).status,'changed');
}));
test('reject an alias directory and wrong mode',()=>fixture(({root,d,run})=>{
  const z=p.join(root,'alias'); f.symlinkSync(root,z); const alias=p.join(z,p.basename(d));
  a.equal(read(alias,nonce,expected,()=>expected).status,'directory_refused');
  f.chmodSync(d,0o755); a.equal(run().status,'directory_refused');
}));
