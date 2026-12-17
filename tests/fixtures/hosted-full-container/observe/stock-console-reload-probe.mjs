import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export async function verifyStockConsoleReload(page,id) {
  const call = req => page.evaluate(req => window.diagnosticHub.consoleStorage(req),req);
  const value = reply => { assert.equal(reply.ok,true); return reply.value; };
  const slots=async () => {
    const {handle}=value(await call({op:'read',id}));
    assert.match(handle,/^[a-f0-9-]{36}$/);
    return handle;
  };
  const get=async handle=>{
    const head=value(await call({op:'pull',handle}));
    const data=value(await call({op:'pull',handle}));
    assert.equal(head.done,false);
    assert.equal(head.value.kind,'metadata');
    assert.equal(head.value.capture.header.id,id);
    assert.equal(data.done,false);
    assert.equal(data.value.kind,'record');
    return [head,data];
  };
  const old=await slots(), baseline=await get(old);
  const url=page.url();
  await page.reload({waitUntil:'domcontentloaded',timeout:15000});
  await page.waitForFunction(() => !!window.diagnosticHub?.consoleStorage,undefined,{timeout:10000});
  assert.equal(page.url(),url);
  const stale=await call({op:'pull',handle:old});
  assert.equal(stale.ok,false);
  assert.equal(stale.error.code,'invalid');
  assert.match(stale.error.message,/console reader is stale/i);
  const fresh=await slots();
  assert.notEqual(fresh,old);
  try {
    const after=await get(fresh);
    assert.deepEqual(after,baseline);
    return {oldConsoleHandleRejected:true,matchingConsoleRecordSHA256:createHash('sha256').update(JSON.stringify(after)).digest('hex')};
  } finally {
    value(await call({op:'return',handle:fresh}));
  }
}
