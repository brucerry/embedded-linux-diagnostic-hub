import { keepCycleFailure } from './memory-product-native-cycle-custody';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { newCycleTiming } from './memory-product-cycle-timing';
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
        510000,
    );
    const cycles: {
        ordinal: number;
        elapsedMs: number;
        bytesRetired: number;
        filesRetired: number;
        receiptHash: string;
        diskRecords: number;
        phaseMs: Record<string, number>;
    }[] = [];
    let timing: ReturnType<typeof newCycleTiming> | undefined;
    const details = new Map<"serial" | "results", Array<[string, number]>>();
    function detailSummary() {
        const output: Partial<Record<"serial" | "results", Record<string, number>>> = {};
        for (const group of ["serial", "results"] as const) {
            const list = details.get(group);
            assert.ok(list && list.at(-1)?.[0] === "end");
            assert.equal(list.length, group === "serial" ? 9 : 11);
            const sums: Record<string, number> = {};
            for (let i = 0; i < list.length - 1; i++) {
                const [label, at] = list[i];
                assert.ok(!Object.hasOwn(sums, label) && list[i + 1][1] >= at);
                sums[label] = Math.round(list[i + 1][1]) - Math.round(at);
            }
            output[group] = sums;
        }
        return output;
    }
    let lastReceipt:
        | { files: { name: string; bytes: number; sha256: string }[]; totalBytes: number }
        | undefined;
    let phase = 'start',
        beforeCleanup = '',
        activeOrdinal = -1,
        cycle:
            | Awaited<ReturnType<Awaited<ReturnType<typeof createNativeAggregateDriver>>['cycle']>>
            | undefined;
    try {
        const driver = await createNativeAggregateDriver({
            lane: 'desktop',
            gcMode: 'normal',
            profile: path.join(root, 'profile'),
            viewer: false,
            hashOnlyOutputs: true,
            timingMark: (phase) => timing?.mark(phase),
            detailMark(group, label) {
                assert.ok(timing);
                let list = details.get(group);
                if (!list) details.set(group, (list = []));
                assert.ok(list.length < 16 && /^[a-z-]{1,48}$/.test(label));
                list.push([label, performance.now()]);
            },
            signal: controller.signal,
            workDeadlineMs: Number(process.hrtime.bigint() / 1000000n) + 510000,
            async emit(stage, evidence) {
                if (
                    !beforeCleanup &&
                    (stage === 'aggregate-native-page-cleanup' || stage === 'native-cleanup-step')
                )
                    beforeCleanup = phase;
                phase = stage;
                console.log('cycle-stage: ' + stage);
                if (stage === 'native-test-output-receipt') {
                    assert.equal(lastReceipt, undefined);
                    lastReceipt = evidence as typeof lastReceipt;
                    console.log(
                        'native-test-output-receipt: ' +
                            JSON.stringify({ ordinal: activeOrdinal, receipt: lastReceipt }),
                    );
                }
                if (stage === 'aggregate-native-serial-receive-timing') {
                    console.log('::notice title=Hub Serial receive timing::' +
                        JSON.stringify({ ordinal: activeOrdinal, evidence }));
                }
                if (stage === 'aggregate-native-serial-catalog-join') {
                    console.log('::notice title=Hub Serial catalog join::' +
                        JSON.stringify({ ordinal: activeOrdinal, evidence }));
                }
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
                for (const ordinal of [0, 1, 2]) {
                    activeOrdinal = ordinal;
                    beforeCleanup = '';
                    phase = 'diagnostic-cycle-' + ordinal;
                    const at = performance.now();
                    timing = newCycleTiming(at);
                    details.clear();
                    lastReceipt = undefined;
                    cycle = await driver.cycle({
                        phase: 'warmup',
                        ordinal,
                        payloadBytes,
                        catalogMode: ordinal % 2 ? 'growing' : 'constant',
                    });
                    if (ordinal === 0)
                        for (const mode of ['export-cancel', 'export-failure'])
                            assert.ok(cycle.coverage.includes(mode as never));
                    assert.ok(cycle.coverage.includes('large-slow-capture'));
                    assert.ok(cycle.capturedBytes >= payloadBytes);
                    assert.ok(cycle.exportedBytes >= payloadBytes);
                    const receipt = lastReceipt as
                        | undefined
                        | {
                              totalBytes: number;
                              files: { name: string; bytes: number; sha256: string }[];
                          };
                    assert.ok(
                        receipt &&
                            receipt.files.length >= 4 &&
                            receipt.totalBytes >= 4 * payloadBytes,
                    );
                    assert.deepEqual(await fs.readdir(path.join(root, 'native-downloads')), []);
                    await assert.rejects(fs.lstat(path.join(root, 'native-results')), {
                        code: 'ENOENT',
                    });
                    const done = performance.now();
                    const phaseMs = timing.finish(done);
                    const detailMs = detailSummary();
                    assert.ok(Object.values(detailMs.serial!).reduce((a, b) => a + b, 0) <= phaseMs["serial-start"] + 1);
                    assert.ok(Object.values(detailMs.results!).reduce((a, b) => a + b, 0) <= phaseMs["results-and-exports"] + 1);
                    console.log('::notice title=Hub cycle phase detail::' + JSON.stringify({ ordinal, elapsedMs: Math.round(done - at), detailMs }));
                    timing = undefined;
                    cycles.push({
                        ordinal,
                        elapsedMs: Math.round(done - at),
                        phaseMs,
                        bytesRetired: receipt.totalBytes,
                        filesRetired: receipt.files.length,
                        receiptHash: createHash('sha256')
                            .update(JSON.stringify(receipt))
                            .digest('hex'),
                        diskRecords: cycle.diskRecords,
                    });
                }
            },
            async () => {
                await driver.teardown();
                await driver.assertDescendantsExited();
            },
        );
        assert.ok(cycle);
        console.log(
            '::notice title=Observed hash-only repeated native pilot::' +
                JSON.stringify({
                    source: '46bf69ffb21758af50e263d1fdedeac749bf99b0',
                    saveCasesAtCycleZero: ['export-cancel', 'export-failure'],
                    payloadBytes,
                    measuredCycles: 0,
                    diagnosticCycles: cycles,
                    preflightOnly: true,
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
