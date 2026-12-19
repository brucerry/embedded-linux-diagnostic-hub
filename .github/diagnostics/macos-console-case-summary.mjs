import {lstatSync,readFileSync} from 'node:fs';
const rawExit=process.argv[2];
const file=process.env.HUB_CONSOLE_CASE_RECEIPT;
const maxBytes=4096;
try {
  if(!/^(?:0|[1-9][0-9]{0,2})$/.test(rawExit) || Number(rawExit)>255 || !file) throw Error();
  let text='';
  try {
    const info=lstatSync(file);
    if(!info.isFile()||info.size>maxBytes) throw Error();
    text=readFileSync(file,'utf8');
  } catch (e) { if(e.code!=='ENOENT') throw e; }
  if(text.length>maxBytes || (text && !text.endsWith('\n'))) throw Error();
  let phase='no-file-start', completed=0, active=0, elapsed=-1;
  const durations=[];
  for(const line of text ? text.slice(0,-1).split('\n') : []) {
    const r=JSON.parse(line);
    if(Object.keys(r).sort().join(',')!=='durationMs,elapsedMs,id,kind' ||
       !Number.isSafeInteger(r.elapsedMs) || r.elapsedMs<elapsed || r.elapsedMs>120000 ||
       !Number.isSafeInteger(r.durationMs)||r.durationMs<0||r.durationMs>120000 ||
       !Number.isSafeInteger(r.id)||r.id<0||r.id>6) throw Error();
    elapsed=r.elapsedMs;
    if(r.kind==='file-start'&&r.id===0&&r.durationMs===0&&phase==='no-file-start') phase='running';
    else if(phase!=='running') throw Error();
    else if(r.kind==='case-start'&&r.id===completed+1&&active===0&&r.durationMs===0) active=r.id;
    else if(r.kind==='case-complete'&&r.id>0&&r.id===active) {active=0;completed++;durations.push(r.durationMs);}
    else if(r.kind==='file-pass'&&r.id===0&&completed===6&&active===0&&r.durationMs===0) phase='file-pass';
    else if(r.kind==='file-fail'&&r.id===0&&r.durationMs===0) phase='file-fail';
    else throw Error();
  }
  const n=Number(rawExit);
  const ok=n===0&&phase==='file-pass';
  const mode=n===124?'timeout':n===0&&!ok?'incomplete':n===0?'pass':'runner-failure';
  console.log(`::${ok?'notice':'error'} title=Mac console isolated diagnostic::${mode}; phase=${phase} completed=${completed}/6 active-case=${active} durations-ms=${durations.length?durations.join('/'):'none'} exit=${n}`);
  process.exitCode=ok?0:n||1;
} catch {
  console.log('::error title=Mac console isolated diagnostic::invalid-receipt');
  process.exitCode=1;
}
