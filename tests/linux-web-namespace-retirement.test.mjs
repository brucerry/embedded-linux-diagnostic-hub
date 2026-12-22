import assert from 'node:assert/strict';
import test from 'node:test';
import {
    observeLinuxWebRetirement,
    parseLinuxProcIdentity,
    validateLinuxWebRetirement,
    webRetirementFailureTag,
    webCensusFailureTag,
} from '../scripts/lib/linux-web-namespace-retirement.mjs';

test('Linux proc parses real comm end and independently retained start ticks', () => {
    const value = '42 (playwright ) old) S 1 ' + '0 '.repeat(17) + '123456 0\n';
    assert.deepEqual(parseLinuxProcIdentity(Buffer.from(value), 42), {
        pid: 42,
        parent: 1,
        startTicks: '123456',
        state: 'S',
    });
    assert.throws(() => parseLinuxProcIdentity(Buffer.from(value), 43));
    assert.throws(() => parseLinuxProcIdentity(Buffer.from(value.replace('123456', '00')), 42));
});

const startupSHA256 = 'a'.repeat(64);
function fixture() {
    return {
        schemaVersion: 1,
        engine: 'firefox',
        startupSHA256,
        namespaceObserver: { pid: 1, startTicks: '42', namespaceInode: '123456' },
        directBrowser: {
            pid: 5,
            startTicks: '43',
            parent: 1,
            executable: {
                basename: 'firefox',
                bytes: 100,
                sha256: 'b'.repeat(64),
                device: '0',
                inode: '9007199254741999',
            },
            exit: { code: 0, signal: null },
            close: { code: 0, signal: null },
        },
        baselinePids: [[1], [1]],
        activePids: [1, 5, 6],
        postClosePids: [[1], [1]],
        sdk: {
            pageClosed: true,
            contextClosed: true,
            browserDisconnected: true,
            serverClosed: true,
        },
        releaseAcceptance: false,
    };
}
test('retirement evidence correlates startup and actual process closure fields only', () => {
    const value = fixture();
    const expected = { engine: 'firefox', startupSHA256 };
    assert.equal(validateLinuxWebRetirement(value, expected).releaseAcceptance, false);
    for (const change of [
        (r) => {
            r.startupSHA256 = 'c'.repeat(64);
        },
        (r) => {
            r.postClosePids = [[1], [1, 17]];
        },
        (r) => {
            r.baselinePids = [[1], [1, 17]];
        },
        (r) => {
            r.directBrowser.parent = 2;
        },
        (r) => {
            r.directBrowser.exit = { code: null, signal: 'SIGKILL' };
        },
        (r) => {
            r.directBrowser.close = { code: 1, signal: null };
        },
        (r) => {
            r.sdk.browserDisconnected = false;
        },
        (r) => {
            r.activePids = [1, 6];
        },
        (r) => {
            r.activePids = [1, 5, 5];
        },
        (r) => {
            r.namespaceObserver.pid = 33;
        },
        (r) => {
            r.releaseAcceptance = true;
        },
    ]) {
        const changed = fixture();
        change(changed);
        assert.throws(() => validateLinuxWebRetirement(changed, expected));
    }
});

test('ordinary Node process cannot dispatch a browser without kernel PID namespace ownership', async () => {
    assert.notEqual(process.pid, 1);
    await assert.rejects(
        observeLinuxWebRetirement({
            engine: 'firefox',
            type: {
                name() {
                    assert.fail('must refuse before accessing SDK');
                },
            },
        }),
        /private PID namespace init/,
    );
});

test('failure report admits only fixed engine and phase enums', () => {
    assert.equal(
        webRetirementFailureTag('chromium', 'engine-launch'),
        'WEB_RETIREMENT_ENGINE=chromium WEB_RETIREMENT_PHASE=engine-launch',
    );
    assert.equal(
        webRetirementFailureTag('/private/engine', 'secret\nlog'),
        'WEB_RETIREMENT_ENGINE=unclassified WEB_RETIREMENT_PHASE=unclassified',
    );
});

test('census diagnostics expose bounded counts and never raw process values', () => {
    const counts = {
        adoptedZombie: 2,
        otherZombie: 0,
        adoptedLive: 1,
        otherLive: 0,
        unknown: 0,
        changed: false,
    };
    assert.equal(
        webCensusFailureTag(counts),
        'WEB_CENSUS=adoptedZombie:2,otherZombie:0,adoptedLive:1,otherLive:0,unknown:0,changed:no',
    );
    for (const altered of [
        { ...counts, path: '/hidden/pid' },
        { ...counts, unknown: 600 },
        { ...counts, changed: 'raw value' },
        { ...counts, adoptedLive: -1 },
    ])
        assert.equal(webCensusFailureTag(altered), 'WEB_CENSUS=not-classified');
});
