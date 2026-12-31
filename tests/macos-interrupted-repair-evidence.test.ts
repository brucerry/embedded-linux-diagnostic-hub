import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
    interruptedRepairCase,
    interruptedRepairKind,
    interruptedRepairRecords,
    readMacInterruptedRepair,
} from '../scripts/lib/macos-interrupted-repair-evidence.mjs';

const stamp = (bytes: Buffer) => ({
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
});
const from = (text: string) => stamp(Buffer.from(text));

function fixture() {
    const sourceCommit = 'a'.repeat(40);
    const sourceTree = 'b'.repeat(40);
    const archive = from('Mac ZIP');
    const executable = from('executable');
    const asar = from('app.asar');
    const helper = from('helper');
    const install = { waitStatus: 0, processGroup: 99, ownedProcessGroupRetired: true };
    const files = {
        mainExecutable: executable,
        appAsar: asar,
        infoPlist: from('Info.plist'),
        nativeActivator: from('activate'),
    };
    const stage = '.DiagnosticHub-stage.Gj37tzBq';
    const pending = Buffer.alloc(120);
    for (const [index, value] of [1n, 12n, 13n, 12n, 14n, 12n, 15n, 12n, 16n, 12n, 90n].entries())
        pending.writeBigUInt64LE(value, index * 8);
    pending.write(stage, 88, 'ascii');
    const inactive = { identity: ['12', '16'], files };
    const before = {
        stage,
        directoryIdentity: ['12', '13'],
        stageIdentity: ['12', '14'],
        extractedIdentity: ['12', '15'],
        inactive,
        active: { identity: ['12', '90'], files },
        lock: { state: ['12', '11'], lock: ['12', '10'] },
        pendingRecord: stamp(pending),
    };
    const manifest = Buffer.from(
        JSON.stringify({
            platform: 'darwin',
            arch: 'arm64',
            version: '0.6.0',
            commit: sourceCommit,
            asset: 'Diagnostic-Hub-macos-arm64.zip',
            sha256: archive.sha256,
            asarSHA256: asar.sha256,
            payloadIdentity: {
                schemaVersion: 1,
                inventorySHA256: from('inventory').sha256,
                entries: 6,
                files: 3,
                bytes: 102,
                executableSHA256: executable.sha256,
                asarSHA256: asar.sha256,
            },
            bundleIdentifier: 'dev.diagnostichub.desktop',
            minimumMacOSVersion: '12.0',
            signature: 'ad-hoc',
            adHocIntegrityVerified: true,
            notarized: false,
            gatekeeperDownloadedAppQualified: false,
        }),
    );
    const report = {
        schemaVersion: 2,
        kind: 'macos-stock-native-sigkill-repair-recovery',
        releaseAcceptance: false,
        candidateCommit: sourceCommit,
        candidateTree: sourceTree,
        runId: '981',
        runAttempt: '2',
        architecture: 'arm64',
        phase: 'completed',
        status: 'recovered',
        offlineReleaseMetadataFixture: {
            tag_name: 'v0.6.0',
            target_commitish: sourceCommit,
            draft: false,
        },
        package: {
            'Diagnostic-Hub-macos-arm64.zip': archive,
            'macos-build-info-arm64.json': stamp(manifest),
            'download-run-macos.sh': helper,
        },
        beforeSignal: before,
        afterSignal: structuredClone(before),
        originalActive: inactive,
        signal: {
            pid: 101,
            processGroup: 101,
            session: 101,
            activatorPid: 102,
            launchFixturePid: 103,
            waitStatus: 9,
            terminatingSignal: 9,
            ownedProcessGroupRetired: true,
            activatorExecutable: files.nativeActivator,
        },
        baselineExit: install,
        profileBefore: from('profile'),
        restart: {
            newActive: { identity: ['12', '91'], files },
            lock: before.lock,
            termination: { ...install, processGroup: 104 },
            reviewAction: 'Repair',
            interruptedStageRetired: true,
            profileFixture: from('profile'),
        },
    };
    const expected = {
        lane: 'darwin-arm64',
        version: '0.6.0',
        sourceCommit,
        sourceTree,
        runId: '981',
        runAttempt: '2',
        artifacts: Object.entries(report.package).map(([name, file]) => ({ name, ...file })),
    };
    const initialLog = Buffer.from(
        'Install [i]\nInstalled Diagnostic Hub 0.6.0\nNo launch requested.',
    );
    const interruptedLog = Buffer.from('Repair and open [o]');
    const recoveredLog = Buffer.from(
        'Repair [i]\nInstalled Diagnostic Hub 0.6.0\nNo launch requested.\nRecovered an interrupted installation stage.',
    );
    function replay() {
        const raw = {
            report: Buffer.from(JSON.stringify(report)),
            pending,
            manifest,
            initialLog,
            interruptedLog,
            recoveredLog,
        };
        const evidence = new Map<string, Buffer>();
        const records = Object.fromEntries(
            Object.entries(interruptedRepairRecords(expected.lane)).map(([role, { file }]) => {
                const bytes = raw[role as keyof typeof raw];
                evidence.set(file, bytes);
                return [role, { path: file, ...stamp(bytes) }];
            }),
        );
        return readMacInterruptedRepair(
            { kind: interruptedRepairKind, records },
            { id: interruptedRepairCase, evidence: Object.values(records) },
            expected,
            async (file: string) => evidence.get(file),
        );
    }
    return { report, pending, replay };
}

test('interrupted macOS Repair replays the native transaction and keeps publication blocked', async () => {
    assert.deepEqual(await fixture().replay(), {
        status: 'macos-native-interrupted-repair-replayed',
        releaseAcceptance: false,
    });
});

test('interrupted macOS Repair rejects a rehashed run, inode, signal or restart substitution', async () => {
    const run = fixture();
    run.report.runAttempt = '1';
    await assert.rejects(run.replay());

    const inode = fixture();
    inode.pending.writeBigUInt64LE(99n, 80);
    inode.report.beforeSignal.pendingRecord = stamp(inode.pending);
    inode.report.afterSignal.pendingRecord = stamp(inode.pending);
    await assert.rejects(inode.replay(), /does not bind the observed swap/);

    const cut = fixture();
    cut.report.signal.waitStatus = 15;
    await assert.rejects(cut.replay());

    const restart = fixture();
    restart.report.restart.termination.ownedProcessGroupRetired = false;
    await assert.rejects(restart.replay());
});
