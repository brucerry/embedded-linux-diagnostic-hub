import {writeSync,openSync,closeSync} from 'node:fs';
import {join,basename} from 'node:path';
import {isMainThread} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
const dir=process.env.HUB_SHUTDOWN_OBSERVE;
const main=basename(process.argv[1] || '');
const inferred=main==='console-protocol.test.ts' && process.env.NODE_TEST_CONTEXT==='child-v8' ? 'file-child' : main==='fixture.mjs' ?
  'control-child' : main==='tsx'||main==='cli.mjs' ? 'tsx-launcher' :
    'other';
let used = false;
function install(role) {
  if (!isMainThread||!dir||used||!['file-child','control-child','tsx-launcher','node-test-driver'].includes(role)) return;
  used = true;
  const started=performance.now();
  const fd=openSync(join(dir,`process-${process.pid}.jsonl`),'wx',0o600);
  const permitted = new Set(['PipeWrap','TCPSocketWrap','TCPServerWrap','Timeout',
     'Immediate','FSReqCallback','FileHandleCloseReq','ProcessWrap','TIMERWRAP',
     'TTYWrap','UDPWrap','MessagePort','SignalWrap','GetAddrInfoReqWrap',
     'ShutdownWrap','WriteWrap']);
  let count=0,closed=false;
  function record(event) {
    if(closed||count>=100) return;
    count++;
    const types={};
    for(const type of process.getActiveResourcesInfo()) {
      const name=permitted.has(type)?type:'Other';
      types[name]=(types[name]||0)+1;
    }
    writeSync(fd,JSON.stringify({role,event,elapsedMs:Math.round(performance.now()-started),types})+'\n');
  }
  record('start');
  const observer=setInterval(()=>record('sample'),1000).unref();
  process.on('beforeExit',()=>record('beforeExit'));
  process.once('exit',()=>{clearInterval(observer);record('exit');closed=true;closeSync(fd);});
}

install(inferred);
export function observeTestDriver() { install('node-test-driver'); }
