import {performance} from 'node:perf_hooks';
import {relative} from 'node:path';
import {openSync, writeSync, closeSync} from 'node:fs';
import {observeTestDriver} from './shutdown-observer.mjs';
const path = 'tests/console-protocol.test.ts';
const inventory = [
  [65, 'legacy capabilities and malformed owner operations refuse before opening or sending input'],
  [100, 'native protocol drives one console through distinct capability and sequential input while retaining null exits'],
  [137, 'actual authenticated GatewayClient carries bounded durable operation ACKs with gateway provenance'],
  [223, 'the operation port refuses duplicate reads and stale ACKs; delivery is not cleanup'],
  [251, 'native SSH link loss is not a user cancellation'],
  [251, 'explicit user Cancel remains cancelled'],
];
export default async function* (events) {
  observeTestDriver();
  const obs = openSync(process.env.HUB_CONSOLE_CASE_RECEIPT, 'wx', 0o600);
  const start = performance.now();
  const seen = new Set(), active = new Set(), ended = new Set();
  let entered = false;
  function record(kind, id, durationMs) {
    writeSync(obs, JSON.stringify({kind, id, elapsedMs:Math.round(performance.now()-start), durationMs})+'\n');
  }
  try {
    for await (const {type,data} of events) {
      if (!['test:dequeue','test:complete','test:pass','test:fail','test:summary'].includes(type) ||
          typeof data.file!=='string'||relative(process.cwd(),data.file)!==path) continue;
      if (type==='test:dequeue' && data.entryFile===undefined && !entered) {
        entered=true; record('file-start',0,0);
        yield JSON.stringify({stage:'test-file-start',file:path})+'\n';
        continue;
      }
      if (type==='test:summary' && data.entryFile===data.file) {
        const result=data.success===true && ended.size===inventory.length && !active.size ? 'passed' : 'failed';
        record(result==='passed'?'file-pass':'file-fail',0,0);
        yield JSON.stringify({stage:'test-file-finish',file:path,result})+'\n';
        continue;
      }
      if (data.entryFile!==data.file || data.nesting!==0) continue;
      const id=1+inventory.findIndex(([line,name])=>line===data.line&&name===data.name);
      if (!id) continue;
      if (type==='test:dequeue' && !seen.has(id)) {
        seen.add(id); active.add(id); record('case-start',id,0);
      } else if (type==='test:complete' && active.delete(id) && !ended.has(id)) {
        ended.add(id);
        record('case-complete',id,Math.round(data.details?.duration_ms??0));
      }
    }
  } finally { closeSync(obs); }
}
