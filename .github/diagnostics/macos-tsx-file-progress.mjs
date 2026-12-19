import {relative} from 'node:path';
import {performance} from 'node:perf_hooks';
import {readFileSync} from 'node:fs';
const paths=JSON.parse(readFileSync(process.env.HUB_TEST_FILE_LIST,'utf8'));
if(!Array.isArray(paths)||paths.length>500||paths.length===0||
    new Set(paths).size!==paths.length||!paths.every(x=>/^tests\/[a-zA-Z0-9._-]+\.test\.(ts|mjs)$/.test(x)))
 throw Error('Invalid test-file inventory');
const accepted=new Set(paths);
export default async function* (events) {
 const active=new Map(), finished=new Set();
 for await(const {type,data} of events){
  if(!['test:dequeue','test:summary'].includes(type)||typeof data.file!=='string')continue;
  const file=relative(process.cwd(),data.file);
  if(!accepted.has(file)||finished.has(file))continue;
  if(type==='test:dequeue'&&data.entryFile===undefined&&data.nesting===0&&!active.has(file)){
   active.set(file,performance.now());
   yield JSON.stringify({stage:'test-file-start',file})+'\n';
  } else if(type==='test:summary'&&data.entryFile===data.file&&active.has(file)){
   const elapsedMs=Math.round(performance.now()-active.get(file));
   active.delete(file);finished.add(file);
   const result=data.success===true?'passed':data.success===false?'failed':'unknown';
   yield JSON.stringify({stage:'test-file-finish',file,result,elapsedMs})+'\n';
  }
 }
}
