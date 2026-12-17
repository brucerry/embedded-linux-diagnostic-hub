import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {NativeConsoleJournal} from '../electron/console-journal';
void (async()=>{
 const profile=process.argv[2];
 assert.ok(path.isAbsolute(profile) && /^hub-console-profile\.[A-Za-z0-9]+$/.test(path.basename(profile)));
 const st=await fs.lstat(profile);
 assert.ok(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid!()&&(st.mode&0o777)===0o700);
 assert.deepEqual(await fs.readdir(profile),[]);
 const store=await NativeConsoleJournal.open(profile,{profileOwned:true});
 const at='2026-12-18T00:00:00.000Z';
 const payload=Buffer.from('stock console fixture#');
 let id='';
 try {
  const item=await store.begin({flowId:'stock-console-reload',startedAt:at,receiveTimeSource:'local-client',target:{endpoint:'synthetic journal only'},ready:{role:'shell-prompt',literals:['fixture#']}});
  id=item.header.id;
  await store.start({kind:'context',phase:'startup'},at);
  await store.observe(payload,at,'channel');
  await store.end('ready',{role:'shell-prompt',literal:'fixture#'},at);
  await store.start({kind:'context',phase:'shutdown'},at);
  await store.end('closed',null,at);
  const sealed=await store.finish('complete',payload.length,true);
  assert.equal(sealed.bytes,payload.length);
 } finally { await store.close(); }
 const journal=await fs.readFile(path.join(profile,'console-captures-v2',id,'raw.jsonl'));
 console.log(JSON.stringify({consoleId:id,journalSHA256:createHash('sha256').update(journal).digest('hex'),payloadBytes:payload.length,fixtureOnly:true}));
})().catch(e=>{console.error(e);process.exitCode=1});
