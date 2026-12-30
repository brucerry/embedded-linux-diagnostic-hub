'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readAppJobRetirement } = require('./app-job-retirement.cjs');

const job = {
    pid: 123,
    creationTime100ns: '134429933154344000',
    limitsBeforeResume: 8192,
    admittedActive: 1,
    admittedTotal: 1,
    liveActive: 4,
    liveTotal: 4,
    limitsAfterClose: 8192,
    retiredActive: 0,
    retiredTotal: 5,
    retiredLimitTerminations: 0,
    rootExit: 0,
};
const lines = (value) =>
    'HUB_WINDOWS_MAINTENANCE public-window-observed\r\n' +
    'HUB_WINDOWS_MAINTENANCE public-exit-zero\r\n' +
    'HUB_WINDOWS_APP_JOB ' +
    JSON.stringify(value) +
    '\r\n';

test('reads the exact bound native Job component fields', () => {
    assert.deepEqual(readAppJobRetirement(lines(job)), job);
});

test('refuses breakaway, missing membership, retirement or actual GUI closure', () => {
    for (const [key, value] of Object.entries({
        limitsBeforeResume: 8192 | 0x800,
        limitsAfterClose: 8192 | 0x1000,
        admittedActive: 0,
        liveActive: 1,
        retiredActive: 1,
        retiredTotal: 3,
        retiredLimitTerminations: 1,
        rootExit: 1,
        offlineObserved: true,
    })) {
        assert.throws(() => readAppJobRetirement(lines({ ...job, [key]: value })));
    }
    assert.throws(() =>
        readAppJobRetirement(lines(job).replace('public-exit-zero', 'refused-normal-exit')),
    );
    assert.throws(() => readAppJobRetirement(lines(job) + lines(job)));
});
