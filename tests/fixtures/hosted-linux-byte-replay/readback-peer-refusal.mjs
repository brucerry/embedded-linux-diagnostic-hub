import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fixturePayloadMetadata,fixturePayloadInventory} from './scripts/lib/linux-owned-fixture-records.ts';
const H=(x)=>createHash('sha256').update(x).digest('hex');
const source='84eaa2f27949c3964950bea0f371b512aab75d91';
const asar='64a93d920ab663e0700a0ff8f35b5426c3d65bcb99b22ab439b3e6592c019f62';
const root=process.env.HUB_BUILD_ROOT, phase=process.env.INSTALL_PHASE;
const target=path.join(root,'installed'),envelope=path.join(root,'envelope-b'),uid=process.getuid();
assert.ok(uid>0&&uid===process.geteuid()&&fs.realpathSync(root)===root&&root.startsWith(process.env.HOME+'/'));
const safeDir=p=>{const s=fs.lstatSync(p);assert.ok(s.isDirectory()&&s.uid===uid&&(s.mode&0o777)===0o700);};
safeDir(root);
const id=s=>[s.dev,s.ino,s.mode,s.uid,s.nlink,s.size,s.mtimeNs,s.ctimeNs];
function read(p,max){
  const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try{
    const s=fs.fstatSync(fd,{bigint:true});
    assert.ok(s.isFile()&&s.uid===BigInt(uid)&&s.nlink===1n&&s.size<=BigInt(max));
    const bytes=fs.readFileSync(fd);
    assert.equal(BigInt(bytes.length),s.size);
    assert.deepEqual(id(s),id(fs.fstatSync(fd,{bigint:true})));
    assert.deepEqual(id(s),id(fs.lstatSync(p,{bigint:true})));
    return bytes;
  }finally{fs.closeSync(fd);}
}
function inventory(directory){
  const files=[],directories=[];let total=0;
  function descend(d,prefix){
    safeDir(d);const before=fs.lstatSync(d,{bigint:true});
    for(const name of fs.readdirSync(d).sort()){
      assert.ok(/^[A-Za-z0-9_.@ +()-]{1,180}$/.test(name)&&name!=='.'&&name!=='..');
      assert.ok(files.length+directories.length<4096);
      const f=path.join(d,name),k=prefix+name,s=fs.lstatSync(f);
      if(s.isDirectory()){directories.push({path:k,mode:s.mode&0o777});descend(f,k+'/');}
      else{const b=read(f,350*2**20);total+=b.length;assert.ok(total<=1024*2**20);files.push({path:k,bytes:b.length,sha256:H(b),mode:s.mode&0o777});}
    }
    assert.deepEqual(id(before),id(fs.lstatSync(d,{bigint:true})));
  }
  descend(directory,'');const cmp=(a,b)=>a.path<b.path?-1:a.path>b.path?1:0;
  return {files:files.sort(cmp),directories:directories.sort(cmp)};
}
const archive=path.join(root,'build-b','Diagnostic-Hub-linux-x64.tar.gz'),archiveBytes=read(archive,400*2**20);
assert.equal(H(archiveBytes),process.env.FOLDER_ARCHIVE_SHA256);
safeDir(envelope);
const descriptor=read(path.join(envelope,'diagnostic-hub-setup-payload.json'),4*2**20);
const recorded=read(path.join(root,'records-b/descriptor.json'),4*2**20);
assert.ok(descriptor.equals(recorded));
const expected=JSON.parse(descriptor),observedEnvelope=inventory(envelope);
assert.equal(expected.sourceCommit,source);
assert.equal(expected.version,'0.6.0');assert.equal(expected.layout,'linux-folder');
assert.equal(expected.entryPoint,'app/diagnostic-hub');assert.equal(expected.platform,'linux');assert.equal(expected.arch,'x64');
assert.equal(expected.files.find(f=>f.path==='app/resources/app.asar')?.sha256,asar);
assert.deepEqual(observedEnvelope.files.filter(f=>f.path.startsWith('app/')).map(({path,bytes,sha256})=>({path,bytes,sha256})),
expected.files.map(({path,bytes,sha256})=>({path,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0));
if(phase==='pre'){
  try{fs.lstatSync(target);assert.fail('target already exists');}catch(e){assert.equal(e.code,'ENOENT');}
}else{
  assert.fail('refusal-only workflow has no post-install readback');
}
