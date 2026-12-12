import assert from 'node:assert/strict';

// Test-only adapter contract. Native host supplies actual observations; no
// fallback to the ordinary renderer download or the browser fault simulation.
export async function exerciseAggregateSaveRecovery(host, identity) {
    const { captureId, challenge, bytes } = identity;
    assert.match(captureId,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.match(challenge,/^[0-9a-f]{32}$/);
    assert.ok(Number.isSafeInteger(bytes)&&bytes>=262144&&bytes<=1048576);
    async function selection() {
        const seen=await host.selection();
        assert.deepEqual(seen,{captureIds:[captureId],format:'text',scope:'selected'});
    }
    await selection();
    assert.equal(await host.joinExportOwners(),0);
    const witness=await host.fileWitness({challenge,bytes});
    assert.match(witness.baselineSha256,/^[0-9a-f]{64}$/);
    for(const phase of ['fail','retry']){
        await selection();
        await host.arm({phase,challenge,round:challenge,bytes});
        await host.clickExport();
        const expectedNotice=phase==='fail'?'Export did not complete; stored captures are retained.':'Export saved.';
        const notice=await host.waitForNotice(expectedNotice);
        assert.equal(notice,expectedNotice);
        assert.equal(await host.joinExportOwners(),0);
        const receipt=await host.finish();
        assert.equal(receipt.invoked,true);
        assert.equal(receipt.token,challenge);
        assert.equal(receipt.phase,phase);
        assert.equal(receipt.rawErrno,phase==='fail'?'ENOSPC':null);
        if(phase==='fail') await witness.assertEmptyFailure();
        await selection();
    }
    const observed=await witness.finish();
    assert.equal(observed.retrySha256,witness.baselineSha256);
    assert.equal(observed.retryBytes,bytes);
    return Object.freeze({captureId, challenge, bytes, evidence:'native-save-recovery'});
}
