import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fixturePayloadMetadata,fixturePayloadInventory} from './scripts/lib/linux-owned-fixture-records.ts';
const H=(x)=>createHash('sha256').update(x).digest('hex');
const source='490ce48ee091815317b52352b819ab59b1190c2e';
const asar='a4d491b11d5e5d9d700c8b3a5b8f461b50fc80f007f7833c1744426c66c77899';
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
assert.equal(expected.files.find(f=>f.path==='app/resources/linux-setup-proc-owner-probe.node')?.sha256,'e6061255ac7e159e656c4dfc8636ecd1757bff01b3961bc007c41dbe9457043c');
assert.deepEqual(observedEnvelope.files.filter(f=>f.path.startsWith('app/')).map(({path,bytes,sha256})=>({path,bytes,sha256})),
expected.files.map(({path,bytes,sha256})=>({path,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0));
if(phase==='pre'){
  try{fs.lstatSync(target);assert.fail('target already exists');}catch(e){assert.equal(e.code,'ENOENT');}
}else{
  assert.equal(phase,'post');
  const pt=JSON.parse(read(path.join(root,'operations/install/pty-result.json'),24576));
  assert.equal(pt.operation,'install');assert.equal(pt.version,'0.6.0');assert.equal(pt.sourceCommit,source);
  assert.equal(pt.helperExit,0);
  for(const k of ['waitpidObserved','ptyEOF','consentSent','noSignals'])assert.equal(pt[k],true);
  assert.equal(pt.executableDiskSHA256,expected.files.find(f=>f.path==='app/diagnostic-hub')?.sha256);
  assert.equal(pt.entryDiskSHA256,expected.files.find(f=>f.path==='app/resources/linux-setup-install.cjs')?.sha256);
  safeDir(target);
  const {manifest}=fixturePayloadMetadata(
    read(path.join(target,'.diagnostic-hub-release.json'),4*2**20),
    read(path.join(target,'.diagnostic-hub-installation.json'),16384),
    read(path.join(target,'.diagnostic-hub-ownership.json'),16384),expected,target);
  const plan={files:observedEnvelope.files.filter(f=>f.path.startsWith('app/')).map(f=>({...f,path:f.path.slice(4)})),
              directories:observedEnvelope.directories.filter(f=>f.path.startsWith('app/')).map(f=>f.path.slice(4))};
  fixturePayloadInventory(manifest,plan,inventory(target));
  console.log('::notice title=Linux owned folder install::'+JSON.stringify({source,version:manifest.version,
    sha256:H(archiveBytes),asar,files:manifest.files.length,noIntegrations:true,cleanInstallerExit:true,runtimeVerified:false,
    qualificationScope:'linux-folder-fresh-install-diagnostic',releaseQualified:false}));
}
