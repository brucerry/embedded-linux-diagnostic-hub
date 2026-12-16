import assert from 'node:assert/strict';
import {readFileSync,lstatSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {homedir} from 'node:os';
import {resolve,sep} from 'node:path';
import {inspectGuardedGatewayDependencyBytes} from './with-pinned-alias.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const limit=16*1024*1024;
const bounded=file=>{
 const st=lstatSync(file);
 assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.size<=limit);
 const bytes=readFileSync(file);
 assert.equal(bytes.length,st.size);
 return bytes;
};
const root=realpathSync(resolve(process.argv[2]));
const lock=JSON.parse(bounded(resolve(root,'package-lock.json')));
const archives=Object.entries(lock.packages).filter(([p,x])=>p&&!x.optional).map(([path,x])=>{
 assert.match(x.integrity,/^sha512-[A-Za-z0-9+/]{86}==$/);
 const key=Buffer.from(x.integrity.slice(7),'base64').toString('hex');
 return {path,bytes:bounded(homedir()+'/.npm/_cacache/content-v2/sha512/'+key.slice(0,2)+'/'+key.slice(2,4)+'/'+key.slice(4))};
});
const proof=inspectGuardedGatewayDependencyBytes(lock,archives);
for(const row of proof.files){
 const file=resolve(root,row.path);
 assert.ok(file.startsWith(root+sep));
 assert.equal(realpathSync(file),file);
 assert.equal(sha(bounded(file)),row.sha256,'Installed dependency does not match admitted archive: '+row.path);
}
console.log(JSON.stringify({packages:proof.packages.length,files:proof.files.length,client:proof.files.find(x=>x.path==='node_modules/ssh2/lib/client.js').sha256}));
