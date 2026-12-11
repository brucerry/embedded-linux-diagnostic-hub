import assert from 'node:assert/strict';
// Only a readback assertion; provenance and live workload remain external.
export function verifySavedLoss(row, read, expected) {
    const {stdout, stderr}=expected;
    assert.ok(Number.isSafeInteger(stdout) && Number.isSafeInteger(stderr)
        && stdout>=0 && stderr>=0 && stdout+stderr===96);
    assert.ok(row.state==='complete' || row.state==='incomplete');
    assert.equal(row.committedBytes,96);
    assert.equal(row.observedBytes,96);
    assert.equal(read.bytes,96);
    assert.ok(Number.isSafeInteger(read.frames) && read.frames>0);
    assert.equal(read.crcAndBoundariesVerified,true);
    assert.deepEqual(read.streamBytes,{stdout,stderr,serial:0});
    assert.deepEqual(read.streamSamples.stdout,Array(Math.min(32,stdout)).fill(65));
    assert.deepEqual(read.streamSamples.stderr,Array(Math.min(32,stderr)).fill(66));
    assert.deepEqual(read.streamSamples.serial,[]);
    assert.equal(read.outcome?.completion,'transport-error');
    assert.equal(read.outcome?.exitCode,null);
    return Object.freeze({bytes:96,completion:'transport-error',runtimeAttested:false,releaseQualified:false});
}
