import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { Page } from '@playwright/test';
import { assertNativeProductSshReleased } from './memory-product-native-ssh-ui';
import { aggregateNativeResourceCounts } from './memory-product-aggregate-contract';
import type { ShippingConnections } from './shipping-cycle.mts';

async function sizeOf(directory: string) {
    let databases = 0;
    let count = 0,
        bytes = 0;
    async function visit(root: string) {
        for (const entry of await fs.readdir(root, { withFileTypes: true })) {
            assert.ok(++count < 20000);
            const file = path.join(root, entry.name);
            if (entry.isDirectory()) {
                await visit(file);
                continue;
            }
            if (entry.isSymbolicLink()) {
                // Chromium creates these profile coordination symlinks on POSIX. Never follow them.
                assert.ok(
                    root === directory && /^Singleton(?:Cookie|Socket|Lock)$/.test(entry.name),
                );
                continue;
            }
            assert.ok(entry.isFile());
            const info = await fs.lstat(file);
            assert.ok(info.isFile() && info.nlink === 1);
            bytes += info.size;
            if (entry.name === 'IndexedDB.sqlite3' && info.size > 0) databases++;
        }
    }
    await visit(directory);
    return { bytes, databases, count };
}

export async function shippingDisk(page: Page, profile?: string, persistentWebKit = false) {
    const census = profile ? await sizeOf(profile) : null;
    const origin = persistentWebKit
        ? await page.evaluate(() => window.memoryProduct.storageUsage())
        : null;
    if (persistentWebKit) {
        assert.ok(census && census.databases > 0);
        assert.ok(origin && Number.isSafeInteger(origin.usageBytes) && origin.usageBytes! > 0);
    }
    const value = profile
        ? {
              usageBytes: census!.bytes,
              profileFiles: census!.count,
              ...(persistentWebKit ? { origin, databases: census!.databases } : {}),
              quotaBytes: null,
              precision: 'private user profile, logical file bytes',
          }
        : await page.evaluate(() => window.memoryProduct.storageUsage());
    assert.ok(
        Number.isSafeInteger(value.usageBytes) &&
            value.usageBytes !== null &&
            value.usageBytes >= 0 &&
            value.usageBytes <= 64 * 1024 ** 2,
        'Missing or excessive durable storage: ' + JSON.stringify(value),
    );
    return value;
}

export async function rendererSnapshot(page: Page) {
    return page.evaluate(async () => {
        const api = window.memoryProduct;
        const { pendingRuns: privateBuildOnly, ...custody } = (api as any).bind().page;
        const owners = api.ownership();
        const { product, observer, uncertainties, patches } = window.memoryProductLedger.snapshot();
        const mounted: Record<string, number> = {},
            transient: Record<string, number> = {};
        const listeners: Record<string, number> = {};
        for (const item of product) {
            const disposition = item.target?.disposition;
            if (item.kind === 'event-listener') {
                const key =
                    disposition === 'connected' || disposition === 'detached'
                        ? disposition
                        : [disposition, item.detail.type, item.detail.capture].join('/');
                listeners[key] = (listeners[key] ?? 0) + 1;
            } else if (item.kind === 'canvas') {
                const key = 'canvas-' + disposition;
                mounted[key] = (mounted[key] ?? 0) + 1;
            } else {
                const group = [
                    'interval',
                    'idb-connection',
                    'mutation-observer',
                    'resize-observer',
                ].includes(item.kind)
                    ? mounted
                    : transient;
                group[item.kind] = (group[item.kind] ?? 0) + 1;
            }
        }
        const snapshot = api.serial.snapshot();
        const {
            opens,
            closes,
            readerActive,
            writerActive,
            pumping,
            remaining,
            promptPending,
            heldWrite,
            heldOpen,
        } = snapshot;
        const locks = window.diagnosticHub ? null : await navigator.locks.query();
        return {
            owners: owners.owners,
            retained: owners.retained,
            custody,
            runner: api.runnerState(),
            serial: {
                opens,
                closes,
                readerActive,
                writerActive,
                pumping,
                remaining,
                promptPending,
                heldWrite,
                heldOpen,
                isOwned: api.serialStatus().isOwned,
            },
            resources: {
                mounted,
                transient,
                listeners,
                observer: observer.length,
                uncertainties,
                replaced: patches.filter((v) => !v.installed).map((v) => v.name),
            },
            locks: locks ? { held: locks.held?.length, pending: locks.pending?.length } : null,
            controlsClosed: window.shippingControls.assertClean(),
        };
    });
}
function zero(values: Record<string, unknown>) {
    for (const [name, count] of Object.entries(values))
        assert.equal(count, 0, 'Unsettled owner: ' + name);
}
export async function idleRenderer(page: Page, native: boolean) {
    const end = performance.now() + 13000;
    for (;;) {
        const row = await rendererSnapshot(page);
        const { opens, closes, remaining, ...serial } = row.serial;
        const { pages, ...custody } = row.custody;
        const { mounted, transient, listeners, uncertainties, replaced } = row.resources;
        assert.deepEqual(uncertainties, []);
        assert.deepEqual(replaced, []);
        if (
            (Object.keys(transient).length || row.owners.pin || row.owners.rpc) &&
            performance.now() < end
        ) {
            await wait(180);
            continue;
        }
        assert.deepEqual(transient, {});
        assert.ok(Number.isSafeInteger(pages) && pages >= 1);
        zero(custody);
        assert.equal(opens, closes);
        assert.equal(remaining, 0);
        for (const active of Object.values(serial)) assert.equal(active, false);
        assert.deepEqual(row.runner, { busy: false, cleanupPending: false });
        zero(row.owners);
        assert.equal(mounted['idb-connection'] ?? 0, native ? 0 : 1);
        assert.equal(mounted.interval, 1);
        assert.equal(mounted['mutation-observer'], 1);
        assert.equal(page.workers().length, 0);
        assert.ok(listeners.connected > 0);
        if (native) assert.equal(row.locks, null);
        else assert.deepEqual(row.locks, { held: 0, pending: 0 });
        for (const entry of row.retained) {
            if (entry.kind === 'gateway') zero(entry.details);
        }
        assert.equal(row.controlsClosed, true);
        return row;
    }
}

export async function idleService(links: ShippingConnections) {
    if (!links.native) return { gateway: await links.gateway.checkpoint() };
    const { catalogFile, ...row } = await links.native.snapshot();
    assertNativeProductSshReleased(row, true);
    zero(aggregateNativeResourceCounts(row));
    zero(row.capture.owners);
    zero(row.main.owners);
    assert.equal(row.main.quitPhase, 'idle');
    assert.equal(row.controlledRead, null);
    assert.equal(row.exportState, 'idle');
    assert.equal(row.ingressState, 'idle');
    assert.deepEqual(row.activity, { lease: false, suspended: false });
    assert.deepEqual(row.capture.services, { rpcTimer: true, storeOpen: true, catalogOpen: true });
    return { native: row, target: links.target.quiescent() };
}
