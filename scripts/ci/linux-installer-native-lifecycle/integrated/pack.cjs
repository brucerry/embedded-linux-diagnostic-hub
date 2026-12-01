const assert=require('node:assert/strict');
const asar=require(process.argv[2]);
const fs=require('node:fs'), path=require('node:path'), hash=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
const [base,out,entries,closure]=process.argv.slice(3);
const payload=path.join(out,'payload'), before=new Map(), after=new Map();
const pack=path.join(base,'resources','app.asar');
const report=JSON.parse(fs.readFileSync(path.join(entries,'verification-file-names.json')));
const keySet=['@automattic/ssh2','asn1','bcrypt-pbkdf','safer-buffer','tweetnacl'];
function list(dir){
  return fs.readdirSync(dir,{recursive:true,withFileTypes:true}).filter(d=>!d.isDirectory()).map(d=>{
     assert.ok(d.isFile());return path.relative(dir,path.join(d.parentPath,d.name));}).sort();
}
async function main(){
  assert.equal(hash(fs.readFileSync(pack)),'345c0311f88423dacc1c88ad0880e0b4f83d54a8dc8d9927dbd2e1808df812be');
  asar.extractAll(pack,payload);
  const get=f=>fs.readFileSync(path.join(payload,f));
  for(const f of list(payload))before.set(f,hash(get(f)));
  const expected=new Map();
  for(const {input, sha256} of report.desktop) {
    const file=path.basename(input).replace(/\.(cts|ts)$/,'.cjs');
    const from=path.join(entries,'bundles/linux-desktop',file);
    assert.equal(hash(fs.readFileSync(from)),sha256);
    fs.copyFileSync(from,path.join(payload,'dist-electron',file));
    expected.set('dist-electron/'+file,sha256);
  }
  for(const key of keySet){
    const rel='node_modules/'+key, from=path.join(closure,rel), into=path.join(payload,rel);
    assert.ok(fs.lstatSync(into).isDirectory() && !fs.lstatSync(into).isSymbolicLink());
    fs.rmSync(into,{recursive:true});fs.cpSync(from,into,{recursive:true});
    for(const f of list(from)) expected.set(rel+'/'+f, hash(fs.readFileSync(path.join(from,f))));
  }
  for(const f of list(payload)) after.set(f,hash(get(f)));
  for(const f of new Set([...before.keys(),...after.keys()])) {
    if(expected.has(f)) assert.equal(after.get(f),expected.get(f),f);
    else if(keySet.some(k=>f.startsWith('node_modules/'+k+'/'))) assert.ok(!after.has(f),f);
    else assert.equal(before.get(f),after.get(f),f);
  }
  assert.ok(!after.has('node_modules/@automattic/ssh2/install.js'));
  assert.ok(![...after.keys()].some(f=>f.startsWith('node_modules/cpu-features/')||f.startsWith('node_modules/ssh2/')));
  const output=path.join(out,'candidate.AppDir');
  fs.cpSync(base,output,{recursive:true});
  const archive=path.join(output,'resources/app.asar');
  await asar.createPackageWithOptions(payload,archive,{dot:true});
  for(const [f,h] of after) assert.equal(hash(asar.extractFile(archive,f)),h,f);
  assert.equal(asar.listPackage(archive).filter(f=>after.has(f.slice(1))).length,after.size);
  console.log(JSON.stringify({changedSurfaceFiles:expected.size,totalFilesVerified:after.size,
    appASARSHA256:hash(fs.readFileSync(archive)),releaseAdmission:false,generatedCodeExecuted:false}));
}
main().catch(e=>{console.error(e);process.exitCode=1});
