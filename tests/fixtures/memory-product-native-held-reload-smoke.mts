import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createNativeAggregateDriver } from './memory-product-aggregate-native';

const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'hub-held-reload-smoke-'));
const events = new Map<string, unknown>();
const deadline = Number(process.hrtime.bigint() / 1000000n) + 150_000;
let driver: Awaited<ReturnType<typeof createNativeAggregateDriver>> | undefined;
const failures: unknown[] = [];
try {
    driver = await createNativeAggregateDriver({
        lane: 'desktop',
        gcMode: 'normal',
        sourceProfile: 'release-1eacd58',
        profile: path.join(root, 'desktop'),
        signal: AbortSignal.timeout(155_000),
        workDeadlineMs: deadline,
        emit: async (name, payload) => {
            if (name.startsWith('aggregate-native-') && events.has(name) &&
                (name === 'aggregate-native-held-export-reload' ||
                    name === 'aggregate-native-reload-generation'))
                throw Error('Duplicate required native reload receipt: ' + name);
            events.set(name, payload);
        },
    });
    const row = await driver.cycle({ phase: 'warmup', ordinal: 1, payloadBytes: 4096, catalogMode: 'growing' });
    assert.ok(row.coverage.includes('reload'));
    assert.ok(!row.coverage.includes('versionchange') && !row.coverage.includes('export-cancel'));
    const held = events.get('aggregate-native-held-export-reload') as
        { scope: string; sealedCount: number; retryVerified: boolean } | undefined;
    assert.ok(held && held.scope === 'native-held-export-reload-only' &&
        held.sealedCount > 0 && held.retryVerified === true, 'Missing native held-Save retry witness.');
    const plain = events.get('aggregate-native-reload-generation') as { scope?: string } | undefined;
    assert.equal(plain?.scope, 'ordinary-reload-only');
} catch (error) {
    failures.push(error);
} finally {
    if (driver)
        try {
            await driver.teardown();
            await driver.assertDescendantsExited();
        } catch (error) {
            failures.push(error);
        }
    await fs.rm(root, { recursive: true, force: true });
}
if (failures.length) throw new AggregateError(failures, 'Native held-reload composition diagnostic failed.');
console.log('NATIVE_HELD_RELOAD_COMPOSITION_PASS (source diagnostic, not packaged qualification)');
