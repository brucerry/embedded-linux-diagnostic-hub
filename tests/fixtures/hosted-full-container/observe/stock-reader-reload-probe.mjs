import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export async function verifyStockCaptureReload(page,id) {
  const call = req => page.evaluate(req => window.diagnosticHub.captureStorage(req),req);
  const value = reply => { assert.equal(reply.ok,true); return reply.value; };
  const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
  const {handle:oldLease} = value(await call({op:'read',id}));
  const first = value(await call({op:'pull',handle:oldLease}));
  assert.equal(first.done,false);
  assert.equal(first.events.length,1);
  assert.equal(first.events[0].type,'metadata');
  assert.equal(first.events[0].capture.id,id);
  const next = value(await call({op:'pull',handle:oldLease}));
  assert.ok(next.events.some(event => event.type==='frame'),'Require real read frame');
  assert.equal(next.done,false,'Fixture must leave real reader open');
  const url = page.url();
  await page.reload({waitUntil:'domcontentloaded',timeout:15000});
  await page.waitForFunction(() => !!window.diagnosticHub?.captureStorage, undefined, {timeout:10000});
  assert.equal(page.url(),url);
  const stale = await call({op:'pull',handle:oldLease});
  assert.equal(stale.ok,false);
  assert.equal(stale.error.code,'busy');
  assert.match(stale.error.message,/reader expired/i);
  const {handle:replacement} = value(await call({op:'read',id}));
  assert.notEqual(replacement,oldLease);
  try {
    const firstAfter = value(await call({op:'pull',handle:replacement}));
    const nextAfter = value(await call({op:'pull',handle:replacement}));
    assert.deepEqual(firstAfter,first);
    assert.deepEqual(nextAfter,next);
    return {heldReaderBeforeReload:true,oldHandleRejected:true,matchedBatchSHA256:digest(nextAfter)};
  } finally {
    value(await call({op:'return',handle:replacement}));
  }
}
