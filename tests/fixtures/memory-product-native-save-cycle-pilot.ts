import { keepCycleFailure } from './memory-product-native-cycle-custody';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createNativeAggregateDriver } from './memory-product-aggregate-native';

async function main() {
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(process.platform, 'linux');
    const root = process.env.HUB_MEMORY_SAVE_CYCLE_WORK!;
    assert.ok(path.isAbsolute(root) && (await fs.realpath(root)) === root);
    const stat = await fs.lstat(root);
    assert.ok(stat.isDirectory() && !stat.isSymbolicLink() && (stat.mode & 0o077) === 0);
    const payloadBytes = 33 * 1024 ** 2;
    const controller = new AbortController();
    const timeout = setTimeout(
        () => controller.abort(Error('Native Save cycle timed out.')),
        150000,
    );
    let phase = 'start',
        beforeCleanup = '',
        cycle:
            | Awaited<ReturnType<Awaited<ReturnType<typeof createNativeAggregateDriver>>['cycle']>>
            | undefined;
    try {
        const driver = await createNativeAggregateDriver({
            lane: 'desktop',
            gcMode: 'normal',
            profile: path.join(root, 'profile'),
            viewer: false,
            signal: controller.signal,
            workDeadlineMs: Number(process.hrtime.bigint() / 1000000n) + 150000,
            async emit(stage, evidence) {
                if (
                    !beforeCleanup &&
                    (stage === 'aggregate-native-page-cleanup' || stage === 'native-cleanup-step')
                )
                    beforeCleanup = phase;
                phase = stage;
                console.log('cycle-stage: ' + stage);
                if (stage === 'aggregate-native-profile-size') {
                    console.log(
                        '::notice title=Native profile logical byte accounting::' +
                            JSON.stringify(evidence),
                    );
                }
            },
        });
        await keepCycleFailure(
            async () => {
                assert.ok(driver.capabilities.supported.includes('export-cancel'));
                assert.ok(driver.capabilities.supported.includes('export-failure'));
                assert.ok(driver.capabilities.unsupported.versionchange);
                cycle = await driver.cycle({
                    phase: 'warmup',
                    ordinal: 0,
                    payloadBytes,
                    catalogMode: 'constant',
                });
                for (const mode of ['export-cancel', 'export-failure'])
                    assert.ok(cycle.coverage.includes(mode as never));
                assert.ok(cycle.coverage.includes('large-slow-capture'));
                assert.ok(cycle.capturedBytes >= payloadBytes);
                assert.ok(cycle.exportedBytes >= payloadBytes);
            },
            async () => {
                await driver.teardown();
                await driver.assertDescendantsExited();
            },
        );
        assert.ok(cycle);
        console.log(
            '::notice title=Observed one native Save aggregate cycle::' +
                JSON.stringify({
                    source: 'b6d8e21ec918465fc8a8533437f5414baae3277e',
                    saveCases: cycle.coverage.filter(
                        (x) => x === 'export-cancel' || x === 'export-failure',
                    ),
                    payloadBytes,
                    measuredCycles: 0,
                    warmupCycles: 1,
                    largeSlowCapture: cycle.coverage.includes('large-slow-capture'),
                    capturedBytes: cycle.capturedBytes,
                    exportedBytes: cycle.exportedBytes,
                    independentExit: true,
                    nativeVersionchangeNotQualified: true,
                    fullyQualified: false,
                }),
        );
    } catch (error) {
        console.error('First incomplete stage: ' + (beforeCleanup || phase));
        throw error;
    } finally {
        clearTimeout(timeout);
    }
}
void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
