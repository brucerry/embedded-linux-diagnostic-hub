import assert from 'node:assert/strict';
import {mkdir,cp,readFile,writeFile,readdir,lstat} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const [source,mainOut,renderer,out]=process.argv.slice(2).map(x=>resolve(x));
const here=dirname(fileURLToPath(import.meta.url));
await mkdir(out);
assert.equal((await readdir(renderer)).includes('index.html'),true);
await cp(renderer,join(out,'dist'),{recursive:true});
const main=await readFile(join(mainOut,'main.cjs'),'utf8');
const insert='  import_electron.app.on("window-all-closed"';
assert.equal(main.split(insert).length,2);
assert.equal(main.split('const __memoryNativeQuit = createNativeQuitObserver(').length,2);
const base=join(out,'dist-electron');
await mkdir(base);
const quit=await readFile(join(here,'quit-bridge.cjs'),'utf8');
const fault=await readFile(join(here,'fault-add.cjs'),'utf8');
await writeFile(join(base,'main.cjs'),main.replace(insert,()=>quit+insert)+fault,{flag:'wx'});
await cp(join(mainOut,'preload.cjs'),join(base,'preload.cjs'));
const manifest=JSON.parse(await readFile(join(source,'package.json'),'utf8'));
const {name,version,productName}=manifest;
assert.equal(version,'0.6.0');
await writeFile(join(out,'package.json'),JSON.stringify({name,version,productName,main:'dist-electron/main.cjs'})+'\n',{flag:'wx'});
const deps={ssh2:['lib'],asn1:['lib'],'bcrypt-pbkdf':['index.js'],'safer-buffer':['safer.js','dangerous.js'],tweetnacl:['nacl-fast.js','nacl.js']};
for(const [dep,files] of Object.entries(deps)){
 const src=join(source,'node_modules',dep),dst=join(out,'node_modules',dep);
 await mkdir(dst,{recursive:true});
 for(const entry of ['package.json',...files]){
  const input=join(src,entry);assert.ok(!(await lstat(input)).isSymbolicLink());
  await cp(input,join(dst,entry),{recursive:true,filter:async f=>{
   const st=await lstat(f);assert.ok(st.isFile()||st.isDirectory());
   return st.isDirectory()||/\.js$|\/package\.json$/.test(f);
  }});
 }
}
