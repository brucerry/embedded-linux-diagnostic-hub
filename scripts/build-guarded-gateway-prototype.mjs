import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
const modules = ['asn1','bcrypt-pbkdf','safer-buffer','ssh2','tweetnacl'];
const expected = '2c855fb681f8eb5783384f085fda10e6639f0c49cc2df2bfdad91dccf65dff6f';
const sha = data => createHash('sha256').update(data).digest('hex');
const file = 'node_modules/ssh2/lib/client.js';
const before=await readFile(file);
assert.equal(sha(before),expected,'Guarded SSH dependency not admitted; no bundle written.');
const notices = [];
for(const name of modules) {
 const license = await readFile('node_modules/'+name+'/LICENSE','utf8');
 assert(license.trim().length>40 && license.length<24000);
 notices.push('Bundled dependency: '+name+'\n'+license.trim());
}
const result=await build({entryPoints:['gateway/main.ts'],bundle:true,platform:'node',format:'cjs',
 outfile:process.argv[2],external:['cpu-features','./crypto/build/Release/sshcrypto.node'],metafile:true,write:false,
 banner:{js:notices.join('\n\n').split('\n').map(s=>'// '+s).join('\n')}});
const outputs=Object.values(result.metafile.outputs);
assert.equal(outputs.length,1);
const output=outputs[0];
assert(output.inputs[file]?.bytesInOutput>0);
assert(!output.imports.some(x=>x.path==='ssh2'));
const deps=[...new Set(Object.keys(output.inputs).filter(x=>x.startsWith('node_modules/')).map(x=>x.split('/')[1]))].sort();
assert.deepEqual(deps,modules);
assert.deepEqual(await readFile(file),before);
assert.equal(result.outputFiles.length,1);
await writeFile(process.argv[2],result.outputFiles[0].contents,{mode:0o644,flag:'wx'});
console.log(sha(result.outputFiles[0].contents));
