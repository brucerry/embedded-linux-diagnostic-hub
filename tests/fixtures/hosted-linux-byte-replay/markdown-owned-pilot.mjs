import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
export function verifyMarkdown(report,raw,selected) {
  assert.ok(Buffer.isBuffer(report)&&Buffer.isBuffer(raw)&&report.length>0&&report.length<=8*1024*1024&&raw.length<=2*1024*1024);
  assert.ok(typeof selected.id==='string'&&/^[a-zA-Z0-9_-]{8,80}$/.test(selected.id));
  assert.equal(sha(raw),selected.rawSHA256);
  const decode=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  const data=decode.decode(report), expected=decode.decode(raw);
  const head='\n### 📥 Detailed received output\n\nDecoded per stream as UTF-8 in receive-observation order; invalid bytes use replacement characters.\n\n';
  const tail='\n---\n\n**Export integrity:** all 1 captures read through their pinned committed high-water marks. **Incomplete captures:** 0.\n';
  // Synthetic fixture domain: markers must not occur in received input.
  assert.ok(!expected.includes(head)&&!expected.includes(tail));
  const sections=data.split(head); assert.equal(sections.length,2);
  const ids=[...sections[0].matchAll(/\*\*Capture ID:\*\* ([a-zA-Z0-9_-]+)/g)];
  assert.equal(ids.length,1);assert.equal(ids[0][1],selected.id);
  assert.ok(data.endsWith(tail));
  const body=sections[1].slice(0,-tail.length), end=body.indexOf('\n');
  assert.ok(end>=0);
  const m=/^(~{3,4096})text$/.exec(body.slice(0,end)); assert.ok(m);
  const fence=m[1];
  let longest=0; for(const x of expected.matchAll(/~+/g)) longest=Math.max(longest,x[0].length);
  assert.equal(fence.length,Math.max(3,longest+1));
  const close='\n'+fence+'\n';
  assert.ok(body.endsWith(close));
  const projection=body.slice(end+1,-close.length);
  assert.equal(projection,expected);
  return {format:'markdown',rawBytes:raw.length,rawSHA256:sha(raw),fileSHA256:sha(report),fullMemoryQualification:false};
}
