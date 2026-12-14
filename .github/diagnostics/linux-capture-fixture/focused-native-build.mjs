import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile,access} from 'node:fs/promises';
import path from 'node:path';
import {instrumentExactSaveMain} from './bridge-save-transform.mjs';
const [source,out]=process.argv.slice(2);
assert(source&&out&&path.isAbsolute(source)&&path.isAbsolute(out)&&source!==out);
const read=async name=>readFile(path.join(source,name));
const hash=b=>createHash('sha256').update(b).digest('hex');
assert.equal(hash(await read('package-lock.json')),'8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d');
const main=await read('electron/main.ts');
const instrumented=instrumentExactSaveMain(main.toString('utf8'));
const req=createRequire(path.join(source,'package.json'));
const {build}=req('esbuild');
const meta=JSON.parse((await read('package.json')).toString());
await access(path.join(out,'dist','index.html'));
await mkdir(path.join(out,'dist-electron'),{recursive:true});
const written=await build({
 absWorkingDir:source,entryPoints:['electron/main.ts','electron/preload.ts'],
 bundle:true,platform:'node',format:'cjs',external:['electron','ssh2'],
 outdir:path.join(out,'dist-electron'),outExtension:{'.js':'.cjs'},metafile:true,
 plugins:[{name:'exact-save-observer',setup(b){
  b.onLoad({filter:/electron[\\/]main\.ts$/},async args=>{
   assert.equal(args.path,path.join(source,'electron/main.ts'));
   assert.equal(hash(await readFile(args.path)),hash(main));
   return {contents:instrumented,loader:'ts',resolveDir:path.dirname(args.path)};
  });
 }}],
});
assert(Object.keys(written.metafile.inputs).some(name=>name.endsWith('bridge-save-state.mjs')));
await writeFile(path.join(out,'package.json'),JSON.stringify({name:meta.name,version:meta.version,productName:meta.productName,main:'dist-electron/main.cjs'}),{flag:'wx'});
assert.equal(hash(await read('electron/main.ts')),hash(main));
console.log('Exact source remained unchanged; built diagnostic main and stock preload');
