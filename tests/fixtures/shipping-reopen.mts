import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { lstat, realpath, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { catalog, readyStockPage, type stockWorkload } from './shipping-cycle.mts';
import { exerciseProductSerial } from './memory-product-ui';
import type { planShippingCycle } from '../../scripts/lib/shipping-workload.mjs';

type Instance = {
    page: Page;
    expectReload?(): () => unknown;
    task: ReturnType<typeof stockWorkload>;
    catalogFile?: () => Promise<string>;
    close(): Promise<unknown>;
};
const list = async (root: string) => (await readdir(root)).filter((n) => n.startsWith('.catalog-'));
const membership = (file: string) => {
    const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
    try {
        assert.equal(db.prepare('PRAGMA quick_check').get()?.quick_check, 'ok');
        return db
            .prepare('SELECT sequence,id FROM membership ORDER BY sequence')
            .all()
            .map((row) => ({ ...row }));
    } finally {
        db.close();
    }
};
async function marker(page: Page) {
    const old = await page.evaluateHandle(() => document);
    return async () => {
        try {
            await assert.rejects(
                old.evaluate((value) => value === document),
                /context|destroy|disposed|JSHandle|object.*not found|target.*closed/i,
            );
        } finally {
            await old.dispose();
        }
    };
}
async function reload(page: Page) {
    const old = await marker(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await readyStockPage(page);
    await old();
}

// Browser and native interruption exercise real persistent stores in an additional stock
// instance. It is never substituted for a retained PID. Join every PID before checkpointing.
export async function shippingReopen(
    plan: ReturnType<typeof planShippingCycle>,
    profile: string,
    launch: (profile: string) => Promise<Instance>,
) {
    assert.ok(plan.reopen);
    let instance: Instance | undefined = await launch(profile);
    const exits: unknown[] = [];
    const retire = async () => {
        assert.ok(instance);
        const retiring = instance;
        instance = undefined;
        exits.push(await retiring.close());
    };
    try {
        const { page, task } = instance;
        assert.deepEqual(await catalog(page), []);
        await exerciseProductSerial(page, {
            ordinal: 5000 + plan.serialId,
            payloadBytes: 8192,
            viewer: false,
            resetDraft: true,
        });
        const initial = await catalog(page);
        assert.equal(initial.length, 2);
        const previous = await marker(page);
        const finishReload = instance.expectReload?.();
        const client = await task.ssh(plan, true);
        const interruptedRequests = finishReload?.();
        await previous();
        const prior = await catalog(page);
        assert.ok(prior.length > initial.length);
        for (const item of initial)
            assert.deepEqual(
                prior.find((r) => r.id === item.id),
                item,
            );
        const verify = async (p: Page) => {
            assert.deepEqual(await catalog(p), prior);
            return p.evaluate(async (rows) => {
                const facts = [];
                for (const row of rows) {
                    const value = await window.memoryProduct.readSummary(row.id);
                    if (!value.crcAndBoundariesVerified || value.bytes !== row.committedBytes)
                        throw Error('Reopen read mismatch.');
                    facts.push({
                        id: row.id,
                        bytes: value.bytes,
                        frames: value.frames,
                        completion: value.outcome?.completion ?? null,
                    });
                }
                return facts;
            }, prior);
        };
        const before = await verify(page);
        let versionchange, catalogRebuild;
        if (instance.catalogFile) {
            const original = await instance.catalogFile(),
                root = path.dirname(original);
            assert.equal(root, path.join(await realpath(profile), 'captures-v1'));
            assert.deepEqual(await list(root), [path.basename(original)]);
            const expected = prior
                .map(({ sequence, id }) => ({ sequence, id }))
                .sort((a, b) => a.sequence - b.sequence);
            assert.deepEqual(membership(original), expected);
            await retire();
            assert.deepEqual(await list(root), []);
            const bogus = { sequence: 900001, id: randomUUID() };
            const stale = path.join(root, '.catalog-' + randomUUID() + '.sqlite');
            const db = new DatabaseSync(stale, { allowExtension: false });
            try {
                db.exec(
                    'CREATE TABLE membership(sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE) STRICT; PRAGMA user_version=999;',
                );
                db.prepare('INSERT INTO membership (sequence,id) VALUES (?,?)').run(
                    bogus.sequence,
                    bogus.id,
                );
            } finally {
                db.close();
            }
            assert.deepEqual(membership(stale), [bogus]);
            instance = await launch(profile);
            // A visible window alone does not acknowledge that the native
            // capture store has finished opening and rebuilding its catalog.
            assert.deepEqual(await catalog(instance.page), prior);
            const active = await instance.catalogFile!();
            assert.notEqual(active, stale);
            assert.notEqual(active, original);
            assert.equal(path.dirname(active), root);
            await assert.rejects(lstat(stale), { code: 'ENOENT' });
            assert.deepEqual(await list(root), [path.basename(active)]);
            const contents = membership(active);
            assert.deepEqual(contents, expected);
            catalogRebuild = {
                original: path.basename(original),
                stale: path.basename(stale),
                active: path.basename(active),
                bogus,
                contents,
            };
        } else {
            versionchange = await page.evaluate(() =>
                (window.memoryProduct as any).abortActualVersionChange(),
            );
            assert.equal(versionchange.storeClosed, true);
            await reload(page);
        }
        const after = await verify(instance.page);
        assert.deepEqual(after, before);
        await instance.page.evaluate(() => window.memoryProduct.clear());
        assert.deepEqual(await catalog(instance.page), []);
        if (catalogRebuild) {
            await retire();
            instance = await launch(profile);
            assert.deepEqual(await catalog(instance.page), []);
            assert.deepEqual(membership(await instance.catalogFile!()), []);
        } else await reload(instance.page);
        const cleared = await catalog(instance.page);
        assert.deepEqual(cleared, []);
        await retire();
        if (catalogRebuild) assert.deepEqual(await list(path.join(profile, 'captures-v1')), []);
        return {
            client,
            interruptedRequests,
            before,
            after,
            versionchange,
            catalogRebuild,
            cleared,
            exits,
        };
    } catch (failure) {
        // retire() has already relinquished the instance if a close is in progress.
        // For an earlier failure, join once and retain both causes if that join fails.
        if (instance) {
            try {
                await instance.close();
            } catch (cleanup) {
                const location = (error: unknown) =>
                    (error instanceof Error &&
                        error.stack
                            ?.split('\n')
                            .slice(1)
                            .join('\n')
                            .match(/(?:tests|scripts)[\\/][a-zA-Z0-9.\\/_-]+:\d+:\d+/)?.[0]) ||
                    'unknown';
                throw new AggregateError(
                    [failure, cleanup],
                    'Reopen failed at ' +
                        location(failure) +
                        '. Cleanup also failed at ' +
                        location(cleanup) +
                        '.',
                    { cause: failure },
                );
            }
        }
        throw failure;
    }
}
