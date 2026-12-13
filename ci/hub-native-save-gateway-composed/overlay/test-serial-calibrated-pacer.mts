import assert from 'node:assert/strict';
import {installProductSerial} from './memory-product-serial';
const fixture=installProductSerial(),port=fixture.port;
const text=new TextEncoder();
const tick=()=>new Promise<void>(resolve=>setTimeout(resolve,2));
for(let pass=0;pass<2;pass++){
 await port.open({baudRate:115200});
 const reader=port.readable!.getReader(),writer=port.writable!.getWriter();
 try{
  fixture.configure({bytes:35,chunkBytes:16,tail:'TAIL',delayMs:1,calibratedWait:true});
  const before=fixture.snapshot().produced;
  await writer.write(text.encode('test'));
  await tick(); // No pending read, so no queued byte, prompt, or timer.
  assert.equal(fixture.snapshot().produced,before);
  assert.equal(fixture.snapshot().pacedChunks,0);
  const frames=[];
  for(let i=0;i<4;i++){
    const item=await reader.read();assert.ok(!item.done&&item.value);frames.push(item.value);
    await tick();
    assert.equal(fixture.snapshot().produced,before+frames.reduce((n,b)=>n+b.length,0));
    assert.equal(fixture.snapshot().pacedChunks,i+1);
  }
  assert.deepEqual(frames.map(x=>x.length),[16,16,3,17]);
  assert.equal(Buffer.concat(frames.map(x=>Buffer.from(x))).toString(),'x'.repeat(31)+'TAIL\r\nqualification# ');
  const completed=fixture.snapshot();
  assert.ok(completed.pacedMinMs!==null&&completed.pacedMinMs>=1&&completed.pacedTotalMs>=4);
  fixture.configure({bytes:64,chunkBytes:16,tail:'',delayMs:20,calibratedWait:true});
  const stable=fixture.snapshot().produced;
  await writer.write(text.encode('cancel'));
  const pending=reader.read();
  for(let retries=0;retries<10&&!fixture.snapshot().pumping;retries++)await tick();
  assert.equal(fixture.snapshot().pumping,true);
  await reader.cancel();
  assert.equal((await pending).done,true);
  assert.equal(fixture.snapshot().produced,stable);
  assert.equal(fixture.snapshot().pacedChunks,0);
  assert.equal(fixture.snapshot().pumping,false);
 }finally{
  await reader.cancel();
  reader.releaseLock();writer.releaseLock();await port.close();
 }
 assert.equal(fixture.snapshot().opens,fixture.snapshot().closes);
}
delete (navigator as any).serial;
console.log('Calibrated Serial fixture preserved bounded demand, exact chunks and prompt, >=1 ms wait, cancellation join and reopen.');
