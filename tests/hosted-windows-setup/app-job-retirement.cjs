'use strict';

const assert = require('node:assert/strict');
const prefix = 'HUB_WINDOWS_APP_JOB ';
const streamsPrefix = 'HUB_WINDOWS_APP_STREAMS ';
const counts = [
    'limitsBeforeResume',
    'admittedActive',
    'admittedTotal',
    'liveActive',
    'liveTotal',
    'limitsAfterClose',
    'retiredActive',
    'retiredTotal',
    'retiredLimitTerminations',
    'rootExit',
];
const keys = ['pid', 'creationTime100ns', ...counts].sort();

function readAppJobRetirement(stdout) {
    assert.ok(typeof stdout === 'string' && Buffer.byteLength(stdout) <= 4096);
    const lines = stdout.trimEnd().split(/\r?\n/);
    assert.equal(lines.length, 4);
    assert.equal(lines[0], 'HUB_WINDOWS_MAINTENANCE public-window-observed');
    assert.equal(lines[1], 'HUB_WINDOWS_MAINTENANCE public-exit-zero');
    assert.ok(lines[2].startsWith(prefix));
    const serialized = lines[2].slice(prefix.length);
    const report = JSON.parse(serialized);
    assert.ok(report && typeof report === 'object' && !Array.isArray(report));
    assert.equal(JSON.stringify(report), serialized);
    assert.deepEqual(Object.keys(report).sort(), keys);
    assert.match(report.creationTime100ns, /^[1-9][0-9]{0,19}$/);
    assert.ok(BigInt(report.creationTime100ns) <= (1n << 64n) - 1n);
    assert.ok(Number.isInteger(report.pid) && report.pid > 0 && report.pid <= 0xffffffff);
    for (const key of counts) {
        assert.ok(Number.isInteger(report[key]) && report[key] >= 0 && report[key] <= 0xffffffff);
    }
    // KILL_ON_JOB_CLOSE is the only flag enabled. The final sample still owns
    // the live Job handle, before destruction could trigger that fail-safe.
    assert.equal(report.limitsBeforeResume, 0x2000);
    assert.equal(report.limitsAfterClose, report.limitsBeforeResume);
    assert.equal(report.admittedActive, 1);
    assert.equal(report.admittedTotal, 1);
    assert.ok(report.liveActive >= 2 && report.liveTotal >= report.liveActive);
    assert.equal(report.rootExit, 0);
    assert.equal(report.retiredActive, 0);
    assert.ok(report.retiredTotal >= report.liveTotal);
    assert.equal(report.retiredLimitTerminations, 0);
    assert.ok(lines[3].startsWith(streamsPrefix));
    const serializedStreams = lines[3].slice(streamsPrefix.length);
    const streams = JSON.parse(serializedStreams);
    assert.ok(streams && typeof streams === 'object' && !Array.isArray(streams));
    assert.equal(JSON.stringify(streams), serializedStreams);
    assert.deepEqual(Object.keys(streams).sort(), ['stderr', 'stdout']);
    for (const pipe of [streams.stdout, streams.stderr]) {
        assert.ok(pipe && typeof pipe === 'object' && !Array.isArray(pipe));
        assert.deepEqual(Object.keys(pipe).sort(), ['bytes', 'eof', 'readerClosed']);
        assert.ok(Number.isInteger(pipe.bytes) && pipe.bytes >= 0 && pipe.bytes <= 1048576);
        assert.equal(pipe.eof, true);
        assert.equal(pipe.readerClosed, true);
    }
    return { job: report, streams };
}

module.exports = { readAppJobRetirement };
