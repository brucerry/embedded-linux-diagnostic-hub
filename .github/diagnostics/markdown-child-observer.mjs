import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
const run=promisify(execFile);
export function classify(e){
 if(e?.killed && e.signal==='SIGTERM')return 'deadline-sigterm';
 if(e?.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER')return 'stdio-budget';
 if(e?.code==='ENOENT')return 'runtime-missing';
 const body=String(e?.stderr??'')+'\n'+String(e?.stdout??'');
 if(/Capture directories must be physical, unaliased directories\./.test(body))return 'temp-path-integrity';
 for(const [re,label] of [[/ERR_MODULE_NOT_FOUND|Cannot find package/,'module-resolution'],[/ENOSPC/,'storage-full'],[/EACCES|EPERM/,'filesystem-permission'],[/AssertionError|ERR_ASSERTION/,'test-assertion']])if(re.test(body))return label;
 if(e?.signal)return 'unexpected-signal';
 return Number.isInteger(e?.code)?'nonzero-unclassified':'wrapper-error';
}
export async function check(root){
 try {
  const result=await run(process.execPath,['--import','tsx','--test','--test-name-pattern=rich Markdown keeps command/output outside tables',path.resolve('tests/capture-storage.test.ts')],{timeout:12000,maxBuffer:1024*1024,env:{...process.env,HUB_CAPTURE_EVIDENCE:root}});
  assert.match(result.stdout,/^(?:ℹ|#) pass 1$/m);
  const ast=JSON.parse(await readFile(path.join(root,'representative-automation.ast.json'),'utf8'));
  assert.equal(ast.type,'root');
  assert.equal(ast.children.filter(n=>n.type==='table').length,1);
  assert.equal(ast.children.filter(n=>n.type==='html').length,0);
  return 'pass';
 } catch(e){return classify(e);}
}
