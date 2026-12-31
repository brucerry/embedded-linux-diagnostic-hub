import assert from 'node:assert/strict';
import test from 'node:test';
import { ActivityReleaseQueue } from '../src/features/automation/activity-release';
import {
    trackProductPageRefs,
    readProductPageCustody,
    beginStockPageRetirement,
    assertStockPageRetired,
    type PageCustodyRefs,
} from './fixtures/memory-product-page-refs';

function page() {
    const inspection = { current: 'actual-run' };
    const epoch = { current: 5 };
    const queue = new ActivityReleaseQueue(() => {});
    const refs: PageCustodyRefs = {
        arming: { current: false },
        armAttempt: { current: null },
        cleanupActivity: { current: undefined },
        cleanupActivityRetirement: { current: undefined },
        cleanupClock: { current: undefined },
        cleanupConsoleResults: { current: undefined },
        pendingClockSamples: { current: 0 },
    };
    const track = () => trackProductPageRefs(inspection, epoch, refs, queue);
    return { inspection, epoch, queue, refs, track };
}

// Exercise the missing-observation path deterministically, with no assumptions
// about when a particular JS engine will run its garbage collector.
function missing(links: WeakRef<object>[], check: () => void) {
    for (const link of links)
        Object.defineProperty(link, 'deref', { configurable: true, value: () => undefined });
    try {
        check();
    } finally {
        for (const link of links) Reflect.deleteProperty(link, 'deref');
    }
}

test('unverified stock Pages cannot disappear, lose any ref or queue, or be replaced', () => {
    const before = page(),
        next = page();
    const row = before.track();
    assert.equal(before.track(), row);
    assert.throws(() => next.track(), /before verified retirement/);
    assert.throws(
        () => trackProductPageRefs(before.inspection, before.epoch, before.refs, next.queue),
        /identity changed/,
    );
    const links = [row.inspection, row.epoch, ...row.custody];
    assert.equal(links.length, 9);
    for (const link of links)
        missing([link], () => {
            assert.throws(readProductPageCustody, /custody observation incomplete/);
            assert.throws(
                () => beginStockPageRetirement(row),
                /custody observation incomplete|Missing mounted Page/,
            );
        });
    missing([row.stock!.queue], () => assert.throws(readProductPageCustody, /activity queue/));
    const gone = () =>
        missing(links, () => {
            assert.throws(readProductPageCustody, /disappeared before verified/);
            assert.throws(next.track, /disappeared before verified/);
        });
    gone();
    const settled = beginStockPageRetirement(row);
    assert.equal(settled(), false, 'Page interruption has not yet advanced its epoch.');
    assert.throws(() => assertStockPageRetired(row), /unverified/);
    gone();
    before.epoch.current++;
    assert.equal(settled(), true);
    assert.throws(settled, /already settled/);
    assertStockPageRetired(row);
    assert.throws(before.track, /identity changed/);
    assert.throws(
        () => trackProductPageRefs(next.inspection, next.epoch, next.refs, before.queue),
        /reused an owner/,
    );
    assert.throws(
        () =>
            trackProductPageRefs(
                next.inspection,
                next.epoch,
                { ...next.refs, arming: before.refs.arming },
                next.queue,
            ),
        /reused an owner/,
    );
    missing([row.custody[2]], () =>
        assert.throws(readProductPageCustody, /custody observation incomplete/),
    );
    missing(links, () => assertStockPageRetired(row));
});

test('the retired Page must finish every actual owner and any renewed work stays visible', () => {
    const old = page();
    const row = old.track();
    const settle = beginStockPageRetirement(row);
    old.epoch.current++;
    const busy = {
        arming: true,
        armAttempt: Symbol('arm'),
        cleanupActivity: 'lease',
        cleanupActivityRetirement: async () => {},
        cleanupClock: () => {},
        cleanupConsoleResults: () => {},
        pendingClockSamples: 1,
    };
    function visit(check: () => void) {
        for (const key of Object.keys(busy) as (keyof PageCustodyRefs)[]) {
            const ref = old.refs[key],
                idle = ref.current;
            ref.current = busy[key];
            try {
                check();
            } finally {
                ref.current = idle;
            }
        }
    }
    visit(() => assert.equal(settle(), false));
    assert.equal(settle(), true);
    visit(() => assert.throws(() => assertStockPageRetired(row), /Retired Page resumed/));
    assertStockPageRetired(row);
});

test('runner settlement cannot certify a pending or failed Page lease release or late reactivation', async () => {
    const old = page(),
        row = old.track(),
        settle = beginStockPageRetirement(row);
    old.epoch.current++;
    let finish!: () => void;
    const released = new Promise<void>((resolve) => {
        finish = resolve;
    });
    let failing = true;
    const task = old.queue.create(async () => {
        await released;
        if (failing) throw Error('lease rejected');
    }, [() => {}])();
    assert.equal(settle(), false);
    finish();
    await assert.rejects(task, /lease rejected/);
    assert.throws(settle, /activity release failed/);
    assert.throws(() => assertStockPageRetired(row), /unverified/);
    failing = false;
    await old.queue.retryFailures();
    assert.equal(settle(), true);
    const renewed = old.queue.create(async () => {}, [])();
    assert.throws(() => assertStockPageRetired(row), /resumed activity release/);
    await renewed;
    assertStockPageRetired(row);
});
