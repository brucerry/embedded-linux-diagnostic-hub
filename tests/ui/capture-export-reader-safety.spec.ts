import { expect, test } from '@playwright/test';
test('dedicated reader cannot upgrade schema, cannot mutate, and confirms exact read retirement', async ({
    page,
}) => {
    await page.goto('/');
    const result = await page.evaluate(async () => {
        const file = '/tests/fixtures/capture-lifecycle-browser.ts';
        await import(file);
        const q = window.lifecycleQA;
        const name = 'diagnostic-hub-captures-test-' + crypto.randomUUID() + '-v1';
        const { before, ids } = await q.seedLegacy(name);
        let upgradeRefused = false,
            mutationRefused = false,
            abortObserved = false;
        try {
            await (await q.IndexedDbCaptureStore.openExportReader(name)).close();
        } catch (e) {
            upgradeRefused = (e as { code: string }).code === 'unsupported';
        }
        const afterRefusal = await q.inspect(name);
        const writable = await q.IndexedDbCaptureStore.open(name);
        await writable.close();
        const reader = await q.IndexedDbCaptureStore.openExportReader(name);
        try {
            await reader.delete(ids[0]);
        } catch (e) {
            mutationRefused = (e as { code: string }).code === 'unsupported';
        }
        const iterator = reader.read(ids[0]);
        const meta = await iterator.next();
        const original = IDBDatabase.prototype.transaction;
        try {
            IDBDatabase.prototype.transaction = function (...args) {
                const tx = Reflect.apply(original, this, args) as IDBTransaction;
                if (this.name === name && tx.objectStoreNames.contains('frames'))
                    queueMicrotask(() => tx.abort());
                return tx;
            };
            try {
                await iterator.next();
            } catch {
                abortObserved = true;
            }
        } finally {
            IDBDatabase.prototype.transaction = original;
        }
        const closed = await reader.closeExportReader();
        const remaining = (await navigator.locks.query()).held?.filter((x) =>
            x.name?.startsWith(name + ':'),
        ).length;
        return {
            upgradeRefused,
            mutationRefused,
            abortObserved,
            closed,
            remaining,
            seeded: meta.value?.type === 'metadata',
            legacyUnchanged: JSON.stringify(before) === JSON.stringify(afterRefusal),
        };
    });
    expect(result).toEqual({
        upgradeRefused: true,
        mutationRefused: true,
        abortObserved: true,
        closed: true,
        remaining: 0,
        seeded: true,
        legacyUnchanged: true,
    });
});
