import {readdirSync,lstatSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
const order=['file-child','node-test-driver','tsx-launcher'];
const types=new Set(['PipeWrap','TCPSocketWrap','TCPServerWrap','Timeout',
  'Immediate','FSReqCallback','FileHandleCloseReq','ProcessWrap','TIMERWRAP',
  'TTYWrap','UDPWrap','MessagePort','SignalWrap','GetAddrInfoReqWrap',
  'ShutdownWrap','WriteWrap','Other']);
try {
  const dir=process.env.HUB_SHUTDOWN_OBSERVE;
  const names=readdirSync(dir);
  if(names.length>3||names.some(x=>!/^process-[1-9][0-9]{0,9}\.jsonl$/.test(x))) throw Error();
  const rows=new Map();
  for(const name of names) {
    const f=join(dir,name), info=lstatSync(f);
    if(!info.isFile()||info.size<1||info.size>32768) throw Error();
    const raw=readFileSync(f,'utf8');
    if(raw.length>32768||!raw.endsWith('\n')) throw Error();
    const arr=raw.trimEnd().split('\n').map(x=>JSON.parse(x));
    if(arr.length>100||arr[0].event!=='start'||rows.has(arr[0].role)||!order.includes(arr[0].role)) throw Error();
    const role=arr[0].role;
    let last=-1,exited=false,drained=false;
    for(const [index,r] of arr.entries()) {
      if(Object.keys(r).sort().join(',')!=='elapsedMs,event,role,types'||r.role!==role||
        !['start','sample','beforeExit','exit'].includes(r.event)||exited||
        (index>0&&r.event==='start')||!Number.isInteger(r.elapsedMs)||r.elapsedMs<last||
        r.elapsedMs>120000||!r.types||Array.isArray(r.types)||
        Object.entries(r.types).some(([k,v])=>!types.has(k)||!Number.isInteger(v)||v<1||v>64)) throw Error();
      last=r.elapsedMs;
      drained ||= r.event==='beforeExit';
      exited = r.event==='exit';
    }
    const end=arr.at(-1);
    const counts=Object.entries(end.types).sort().map(([name,n])=>name+'='+n).join('/')||'none';
    rows.set(role,`${exited?'exit-observed':drained?'before-exit-observed':'no-exit-observed'},last=${end.elapsedMs}ms,types=${counts}`);
  }
  console.log('::notice title=Mac console shutdown witness::'+order.map(role=>role+':'+(rows.get(role)||'not-observed')).join('; '));
  process.exitCode=rows.size===3?0:1;
} catch {
  console.log('::error title=Mac console shutdown witness::invalid-receipt');
  process.exitCode=1;
}
