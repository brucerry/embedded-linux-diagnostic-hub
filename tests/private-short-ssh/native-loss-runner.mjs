import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {verifyNativeDropGate} from './native-loss-drop-gate.mjs';
import {verifySavedLoss} from './strict-loss.mjs';

export async function readMainPrefixCounts(application) {
    return application.evaluate(() => {
        const read=globalThis.__privatePrefixAckSnapshot;
        if (typeof read !== 'function') throw Error('Private Electron SSH readout not loaded');
        return read();
    });
}

export async function runNativePrefixLoss({application, target, readNewCapture, awaitExplicitRearm, context, beforeCaptureIds, timeoutMs=7500}) {
    assert.equal(target.host,'127.0.0.1');
    assert.ok(Number.isSafeInteger(timeoutMs) && timeoutMs>0 && timeoutMs<=10000);
    const deadline=performance.now()+timeoutMs;
    let proof;
    while (performance.now()<deadline) {
        const witness=await readMainPrefixCounts(application);
        if (witness.invalid || witness.done) throw Error('Invalid or already finalized SSH witness');
        if (witness.prefixAcknowledged) {
            proof=verifyNativeDropGate(witness,await target.snapshot(),context);
            break;
        }
        await sleep(10);
    }
    if (!proof || performance.now()>=deadline) throw Error('Durable prefix not observed before drop deadline');
    await target.dropOwnedClient();
    const {row, read}=await readNewCapture();
    assert.equal(row.command,context.command);
    assert.ok(!beforeCaptureIds.has(row.id));
    const stored=verifySavedLoss(row,read,{stdout:64,stderr:32});
    const rearm=await awaitExplicitRearm();
    assert.equal(rearm.originalExecutions,1);
    assert.equal(rearm.unchangedGeneration,false);
    assert.equal(rearm.explicit,true);
    return Object.freeze({beforeDrop:proof,stored,rearm});
}
