'use strict';
const a = require('node:assert/strict');
const delayMs = 8000;
const settleMs = 1000;
const delayLabel = 'Delay before Hosted second probe';
const cancelLabel = 'Flow cancelled. Commands already sent may continue on the device.';
const finishLabel = 'Flow finished. Retained results are ready to review or export.';
function expectEvents(events, wanted, now) {
    a.deepEqual(events.map(e => e.name), wanted);
    let prev = -1;
    for (const {ms} of events) {
        a.ok(Number.isSafeInteger(ms) && ms >= 0 && ms >= prev && ms <= now);
        prev = ms;
    }
}
async function drive(page, expect, host, arm, mark=()=>{}) {
    a.ok(arm === 'control' || arm === 'cancel');
    const status = page.locator('.automation-state');
    const cancel = page.getByRole('button', {name:'Cancel run', exact:true});
    mark('delay-observed');
    await expect(status).toHaveText(/^Delay before Hosted second probe(?: · Armed snapshot frozen; edits apply next run)?$/, {timeout:15000});
    const observed = host.now(), pre = host.events();
    expectEvents(pre, ['opened','first-ack'], observed);
    const earliest = pre[1].ms + delayMs;
    const latest = observed + delayMs;
    let cancelRequest;
    if (arm === 'cancel') {
        a.ok(observed < earliest, 'Too late to prove the Cancel click preceded eligibility');
        cancelRequest = host.now();
        const left = earliest - cancelRequest;
        a.ok(left > 0, 'No safe observation window remains');
        mark('cancel-click');
        await cancel.click({timeout:Math.min(left, 1500)});
        a.ok(host.now() < earliest, 'Cancel click could have crossed eligibility');
        await expect(status).toHaveText(cancelLabel, {timeout:10000});
        await expect(cancel).toHaveCount(0);
    } else {
        mark('control-finish');
        await expect(status).toHaveText(finishLabel, {timeout:15000});
        await expect(cancel).toHaveCount(0);
    }
    mark('observation-window');
    await host.sleepUntil(latest + settleMs);
    const lastObserved = host.now(), final = host.events();
    a.ok(lastObserved >= latest + settleMs);
    expectEvents(final, arm === 'control' ? ['opened','first-ack','second-ack','closed'] : ['opened','first-ack','closed'], lastObserved);
    if (arm === 'control') a.ok(final[2].ms >= earliest);
    return {serverEvents: final.map(e => e.name), transportFinal:arm === 'cancel' ? 'cancelled' : 'completed',
        ...(arm === 'cancel' ? {timeline:{firstReceipt:pre[1].ms, delayObserved:observed, cancelRequest,
            secondEligibleEarliest:earliest, secondEligibleLatest:latest, lastObserved}} : {})};
}
module.exports = {drive, delayMs, delayLabel, cancelLabel, finishLabel};
