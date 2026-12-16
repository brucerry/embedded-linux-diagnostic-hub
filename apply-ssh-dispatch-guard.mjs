import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, writeFileSync, renameSync, rmSync, lstatSync} from 'node:fs';
import {join} from 'node:path';
const root=process.argv[2];
assert.ok(root?.startsWith('/'),'absolute dependency directory required');
const meta=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
assert.equal(meta.name,'@automattic/ssh2'); assert.equal(meta.version,'1.17.1');
const parent=join(root,'lib'), file=join(parent,'client.js');
const stat=lstatSync(file); assert.ok(stat.isFile()&&!stat.isSymbolicLink());
const sha=b=>createHash('sha256').update(b).digest('hex');
const expected='edd3484daa9d942bc5a6412edc9cf11f85df40b2db10b07877bbfe694beac7f4';
const patched='2c855fb681f8eb5783384f085fda10e6639f0c49cc2df2bfdad91dccf65dff6f';
const contents=readFileSync(file);const before=sha(contents);
if(before===patched){console.log('already applied: '+patched);}
else{
 assert.equal(before,expected,'unexpected ssh2 client bytes');
 const from='      todo.push(() => reqExec(chan, cmd, opts, cb));';
 const text=contents.toString('utf8');
 assert.equal(text.split(from).length,2,'unexpected SSH2 dispatch call site');
 const to=`      todo.push(() => {
        if (!opts?.commandNotNeeded?.()) {
          reqExec(chan, cmd, opts, cb);
          return;
        }
        const error = new Error('SSH command stopped before dispatch');
        error.code = 'SSH_EXEC_NOT_DISPATCHED';
        chan.once('close', () => cb(error));
        chan.resume();
        chan.stderr.resume();
        chan.close();
      });`;
 const exportLine='module.exports = Client;';
 assert.equal(text.split(exportLine).length,2,'unexpected SSH2 export');
 const marker="Object.defineProperty(Client.prototype.exec, 'ownedDispatchGuard', { value: 1 });";
 const out=text.replace(from,to).replace(exportLine,marker+'\n'+exportLine);
 assert.equal(sha(out),patched);
 const temp=mkdtempSync(join(parent,'.ssh-dispatch-guard-'));
 try {writeFileSync(join(temp,'client.js'),out,{mode:stat.mode&0o777,flag:'wx'});renameSync(join(temp,'client.js'),file);}
 finally{rmSync(temp,{recursive:true,force:true});}
 console.log('applied: '+patched);
}
