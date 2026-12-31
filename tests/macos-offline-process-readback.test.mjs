import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
    MAC_OFFLINE_PROCESS_OBSERVATION,
    readMacOfflineProcessObservation,
} from '../scripts/lib/macos-offline-lifecycle.mjs';

function fixture() {
    const caseId = 'macos-bundle:offline-launch';
    const expected = {
        sourceCommit: 'a'.repeat(40),
        sourceTree: 'b'.repeat(40),
        runId: '12',
        runAttempt: '1',
        lane: 'darwin-arm64',
    };
    const file = (digit) => ({ bytes: 10, sha256: digit.repeat(64) });
    const archive = { name: 'Diagnostic-Hub-macos-arm64.zip', ...file('1') };
    const process = (pid) => ({ pid, auditVersion: 2, startTime: '2026-12-30T01:02:03.400Z' });
    const root = process(82),
        child = process(83),
        driver = process(81);
    const installedImage = { device: '123', inode: '456' };
    const installedExecutable = file('2'),
        installedAsar = file('3');
    const offlineCaseRecord = { path: 'cases/macos-bundle/offline-launch.json', ...file('4') };
    const value = {
        package: archive,
        observation: {
            installedPayload: {
                payloadIdentity: {
                    executableSHA256: installedExecutable.sha256,
                    asarSHA256: installedAsar.sha256,
                },
            },
            prequit: { identity: { pid: root.pid } },
            closed: { closure: { pid: root.pid } },
        },
    };
    const control = (role, first) => [
        { role, kind: 'fork', sequence: first },
        {
            role,
            kind: 'exec',
            sequence: first + 1,
            process: process(first + 2),
            trueExecutable: true,
        },
        { role, kind: 'exit', sequence: first + 2, process: process(first + 2), waitStatus: 0 },
    ];
    const record = {
        schemaVersion: 3,
        kind: 'macos-independent-offline-installer-process-observation',
        status: 'offline-process-lineage-observed-retired',
        observerReady: true,
        releaseAcceptance: false,
        caseId,
        ...expected,
        observerCommit: expected.sourceCommit,
        app: {
            root,
            driver,
            rootExitSequence: 9,
            installedImage,
            archive,
            installedExecutable,
            installedAsar,
            offlineCaseRecord,
            allObservedProcessIdsAbsentAfterNormalQuit: true,
            observedDescendants: 1,
        },
        streamFirstSequence: 1,
        streamLastSequence: 17,
        eventSequences: Array.from({ length: 17 }, (_, index) => index + 1),
        events: [
            ...control('before-offline-launch', 1),
            ...control('after-offline-quit', 10),
            ...control('after-offline-process-absence', 15),
        ],
        appEvents: [
            { sequence: 4, kind: 'fork', process: root, parent: driver, root: true },
            {
                sequence: 5,
                kind: 'exec',
                process: root,
                parentAudit: { pid: driver.pid, auditVersion: driver.auditVersion },
                image: { ...installedImage },
                root: true,
            },
            { sequence: 6, kind: 'fork', process: child, parent: root },
            { sequence: 8, kind: 'exit', process: child, waitStatus: 0 },
            { sequence: 9, kind: 'exit', process: root, waitStatus: 0 },
        ],
    };
    return {
        record,
        read: () => {
            const bytes = Buffer.from(JSON.stringify(record) + '\n');
            const ref = {
                path: MAC_OFFLINE_PROCESS_OBSERVATION,
                bytes: bytes.length,
                sha256: createHash('sha256').update(bytes).digest('hex'),
            };
            return readMacOfflineProcessObservation(
                value,
                { lifecycleEvidence: offlineCaseRecord, evidence: [ref] },
                expected,
                async () => bytes,
            );
        },
    };
}

test('Mac case readback binds the root exec to the observed installer driver and file identity', async () => {
    assert.deepEqual(await fixture().read(), { observedDescendants: 1, releaseAcceptance: false });
    for (const alter of [
        (row) => row.appEvents.splice(1, 1),
        (row) => (row.appEvents[0].parent = { ...row.app.driver, pid: 84 }),
        (row) => row.appEvents[1].parentAudit.auditVersion++,
        (row) => (row.appEvents[1].image.inode = '457'),
    ]) {
        const { record, read } = fixture();
        alter(record);
        await assert.rejects(read());
    }
});
