import assert from 'node:assert/strict';
// The fixture must hold the known command open until the app cancels it.
export async function verifyActiveCaptureCancel({ flow, expect, fixture, operation, lookup, now = () => performance.now() }) {
  const run=flow.getByRole('button',{name:'Run once',exact:true});
  const cancel=flow.getByRole('button',{name:'Cancel run',exact:true});
  const status=flow.getByRole('status');
  await expect(run).toBeEnabled({timeout:8000});
  await run.click();
  const admitted=await fixture.waitUntilHeld(operation,{timeoutMs:12000});
  assert.equal(admitted.operation,operation);
  assert(admitted.owned && admitted.bytesObserved>0 && !admitted.peerInitiatedClose);
  await expect(cancel).toBeEnabled({timeout:5000});
  const clickedAt=now();
  await cancel.click();
  await expect(status).toContainText('Flow cancelled',{timeout:12000});
  const closed=await fixture.waitUntilClosed(operation,{timeoutMs:12000});
  assert.equal(closed.operation,operation);
  assert(closed.owned && closed.closedAt>=clickedAt && !closed.peerInitiatedClose);
  const result=await lookup(operation);
  assert.equal(result.operation,operation);
  assert.equal(result.outcome,'cancelled');
  return Object.freeze({operation,outcome:'cancelled',activeBytesObserved:admitted.bytesObserved,diagnosticOnly:true});
}
