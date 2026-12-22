import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { consumeInstallerLifecycleEvidence } from '../scripts/lib/installer-lifecycle-evidence.mjs';
import {
    updateCaseId,
    busyCaseId,
    ordinaryBusyKind,
    busyError,
    repairCaseId,
    repairMarker,
    repairMarkerText,
    repairProfileText,
} from '../scripts/lib/macos-install-payload-evidence.mjs';
import { macPayloadIdentity } from '../scripts/lib/macos-payload-identity.mjs';
import { installerMemoryFixture } from './fixtures/installer-lifecycle-memory.mjs';

const sha = (x) => createHash('sha256').update(x).digest('hex');
const id = 'macos-bundle:install';
function fixture() {
    const f = installerMemoryFixture(),
        { expected } = f;
    const selected = (name) => expected.artifacts.find((row) => row.name === name);
    const archive = selected('Diagnostic-Hub-macos-arm64.zip');
    const payloadIdentity = macPayloadIdentity([
        { path: 'Contents', kind: 'directory', mode: 0o755 },
        { path: 'Contents/MacOS', kind: 'directory', mode: 0o755 },
        { path: 'Contents/Resources', kind: 'directory', mode: 0o755 },
        ...[
            'Contents/Info.plist',
            'Contents/Resources/app.asar',
            'Contents/MacOS/Diagnostic Hub',
        ].map((path) => ({ path, kind: 'file', bytes: 1, mode: 0o755, sha256: sha(path) })),
    ]);
    const shippingBuildInfo = {
        platform: 'darwin',
        arch: 'arm64',
        version: expected.version,
        commit: expected.sourceCommit,
        asset: archive.name,
        sha256: archive.sha256,
        asarSHA256: payloadIdentity.asarSHA256,
        payloadIdentity,
        bundleIdentifier: 'dev.diagnostichub.desktop',
        minimumMacOSVersion: '13.0.0',
        signature: 'ad-hoc',
        adHocIntegrityVerified: true,
        notarized: false,
        gatekeeperDownloadedAppQualified: false,
    };
    const bytes = Buffer.from(JSON.stringify(shippingBuildInfo, null, 2) + '\n');
    Object.assign(selected('macos-build-info-arm64.json'), {
        bytes: bytes.length,
        sha256: sha(bytes),
    });
    f.change(id, (v) => {
        v.observation = {
            kind: 'macos-helper-install-payload/v1',
            initialBundleAbsent: true,
            installMode: 'fixture-mediated-no-launch',
            helper: structuredClone(selected('download-run-macos.sh')),
            archiveInput: structuredClone(archive),
            helperReturn: { exitCode: 0, signal: null, error: null },
            shippingBuildInfo: structuredClone(shippingBuildInfo),
            installedPayload: {
                schemaVersion: 1,
                kind: 'macos-installed-payload-sample',
                caseId: id,
                version: expected.version,
                sourceCommit: expected.sourceCommit,
                sourceTree: expected.sourceTree,
                archive: structuredClone(archive),
                payloadIdentity: structuredClone(payloadIdentity),
                qualification: false,
            },
        };
    });
    return f;
}
const read = ({ receipt, expected, read }) =>
    consumeInstallerLifecycleEvidence(receipt, expected, read);
test('Mac clean native fixture install projection is checked but never qualifies release', async () => {
    const result = await read(fixture());
    assert.equal(result.releaseAcceptance, false);
    assert.deepEqual(
        result.observations.find((row) => row.caseId === id),
        {
            caseId: id,
            status: 'shipping-payload-and-fixture-install-consistent-unqualified',
        },
    );
});
test('Mac initial install rejects transformed build info despite valid ZIP and payload digests', async () => {
    const f = fixture();
    f.change(id, (v) => {
        v.observation.shippingBuildInfo.changed = true;
    });
    await assert.rejects(read(f));
});
test('Mac initial install requires exact helper, clean target, ordinary exit and payload', async () => {
    for (const bad of [
        (o) => {
            o.helper.sha256 = 'd'.repeat(64);
        },
        (o) => {
            o.initialBundleAbsent = false;
        },
        (o) => {
            o.helperReturn.signal = 'SIGTERM';
        },
        (o) => {
            o.installedPayload.qualification = true;
        },
        (o) => {
            o.installedPayload.payloadIdentity.inventorySHA256 = 'e'.repeat(64);
        },
        (o) => {
            o.archiveInput.bytes++;
        },
    ]) {
        const f = fixture();
        f.change(id, (v) => bad(v.observation));
        await assert.rejects(read(f));
    }
});
test('Mac initial-install projection rejects run, artifact or content substitution', async () => {
    for (const bad of [
        (v) => {
            v.runId = '124';
        },
        (v) => {
            v.sourceTree = 'a'.repeat(40);
        },
        (v) => {
            v.package.bytes++;
        },
    ]) {
        const f = fixture();
        f.change(id, bad);
        await assert.rejects(read(f));
    }
    const f = fixture();
    f.files.set('cases/macos-bundle/install.json', Buffer.from('{}\n'));
    await assert.rejects(read(f), /changed after verification/);
});

const repairFixture = () => {
    const f = fixture();
    let original;
    f.change(id, (v) => {
        original = structuredClone(v.observation);
    });
    f.change(repairCaseId, (v) => {
        const { initialBundleAbsent, ...common } = original;
        const stock = common.shippingBuildInfo.payloadIdentity;
        const marker = {
            path: repairMarker,
            kind: 'file',
            mode: 0o600,
            bytes: Buffer.byteLength(repairMarkerText),
            sha256: sha(repairMarkerText),
            absentAfter: true,
        };
        const profile = {
            path: 'user-data/preserved.txt',
            token: '1:123',
            bytes: Buffer.byteLength(repairProfileText),
            sha256: sha(repairProfileText),
        };
        v.observation = {
            ...common,
            kind: 'macos-helper-repair-payload/v1',
            installedPayload: { ...common.installedPayload, caseId: repairCaseId },
            preRepair: {
                inventory: {
                    ...stock,
                    inventorySHA256: sha('synthetic dirty inventory'),
                    files: stock.files + 1,
                    entries: stock.entries + 1,
                    bytes: stock.bytes + marker.bytes,
                },
                withoutMarker: structuredClone(stock),
            },
            replacedBundle: { before: '1:12', after: '1:13' },
            marker,
            externalProfile: { before: profile, after: structuredClone(profile) },
            releaseAcceptance: false,
        };
    });
    return f;
};

test('Mac repair dispatcher validates focused witness without qualifying release', async () => {
    const result = await read(repairFixture());
    assert.equal(result.releaseAcceptance, false);
    assert.deepEqual(
        result.observations.find((row) => row.caseId === repairCaseId),
        {
            caseId: repairCaseId,
            status: 'shipping-payload-and-fixture-repair-consistent-unqualified',
        },
    );
});

test('Mac repair rejects suspect inputs, no replacement, and corrupted scope', async () => {
    for (const mutate of [
        (o) => {
            o.helper.sha256 = sha('wrong helper');
        },
        (o) => {
            o.archiveInput.sha256 = sha('wrong ZIP');
        },
        (o) => {
            o.shippingBuildInfo.commit = 'f'.repeat(40);
        },
        (o) => {
            o.helperReturn.signal = 'SIGTERM';
        },
        (o) => {
            o.installMode = 'launch';
        },
        (o) => {
            o.replacedBundle.after = o.replacedBundle.before;
        },
        (o) => {
            o.replacedBundle.after = '2:13';
        },
        (o) => {
            o.marker.absentAfter = false;
        },
        (o) => {
            o.marker.sha256 = sha('wrong marker');
        },
        (o) => {
            o.preRepair.inventory.files++;
        },
        (o) => {
            o.preRepair.withoutMarker.inventorySHA256 = sha('wrong projection');
        },
        (o) => {
            o.installedPayload.payloadIdentity.inventorySHA256 = sha('wrong installed');
        },
        (o) => {
            o.externalProfile.after.token = '1:124';
        },
        (o) => {
            o.externalProfile.after.sha256 = sha('changed profile');
        },
        (o) => {
            o.releaseAcceptance = true;
        },
    ]) {
        const f = repairFixture();
        f.change(repairCaseId, (v) => mutate(v.observation));
        await assert.rejects(read(f));
    }
});

const fixtureUpdate = () => {
    const f = fixture();
    let init;
    f.change(id, (v) => {
        init = structuredClone(v.observation);
    });
    const futureVersion = '0.6.1';
    const archive = { ...init.archiveInput, sha256: sha('independently selected future ZIP') };
    const payloadIdentity = {
        ...init.installedPayload.payloadIdentity,
        inventorySHA256: sha('future app tree'),
        asarSHA256: sha('future ASAR'),
    };
    const futureInfo = {
        ...init.shippingBuildInfo,
        version: futureVersion,
        sha256: archive.sha256,
        asarSHA256: payloadIdentity.asarSHA256,
        payloadIdentity,
    };
    const manifestBytes = JSON.stringify(futureInfo, null, 2) + '\n';
    f.expected.futureMacSelection = {
        sourceCommit: f.expected.sourceCommit,
        sourceTree: f.expected.sourceTree,
        baseVersion: f.expected.version,
        futureVersion,
        sourceMode: 'same-source-version-only-diagnostic',
        archive: structuredClone(archive),
        manifest: {
            name: 'macos-build-info-arm64.json',
            bytes: Buffer.byteLength(manifestBytes),
            sha256: sha(manifestBytes),
        },
    };
    f.change(updateCaseId, (v) => {
        const { initialBundleAbsent, ...base } = init;
        const sentinel = {
            token: '1:42',
            bytes: Buffer.byteLength(repairProfileText),
            sha256: sha(repairProfileText),
        };
        v.observation = {
            ...base,
            kind: 'macos-helper-update-distinct-version/v1',
            installedPayload: { ...base.installedPayload, caseId: updateCaseId },
            future: {
                installMode: base.installMode,
                helper: structuredClone(base.helper),
                archiveInput: archive,
                helperReturn: structuredClone(base.helperReturn),
                shippingBuildInfo: futureInfo,
                installedPayload: {
                    ...base.installedPayload,
                    caseId: updateCaseId,
                    version: futureVersion,
                    archive: structuredClone(archive),
                    payloadIdentity: structuredClone(payloadIdentity),
                },
            },
            bundle: {
                before: {
                    token: '1:10',
                    asarVersion: f.expected.version,
                    plistVersion: f.expected.version,
                },
                after: { token: '1:11', asarVersion: futureVersion, plistVersion: futureVersion },
                localRetainedStages: [],
            },
            externalProfile: { before: sentinel, after: structuredClone(sentinel) },
            releaseAcceptance: false,
        };
    });
    return f;
};
test('Mac distinct-version dispatcher joins independently selected diagnostic stock and future packages', async () => {
    const out = await read(fixtureUpdate());
    assert.equal(out.releaseAcceptance, false);
    assert.deepEqual(
        out.observations.find((x) => x.caseId === updateCaseId),
        {
            caseId: updateCaseId,
            status: 'shipping-baseline-and-diagnostic-distinct-version-update-consistent-unqualified',
        },
    );
});
test('Mac distinct-version rejects source drift, wrong archives, stale bundle and profile changes', async () => {
    for (const mutation of [
        (o) => {
            o.future.archiveInput.sha256 = o.archiveInput.sha256;
        },
        (o) => {
            o.future.shippingBuildInfo.commit = 'c'.repeat(40);
        },
        (o) => {
            o.future.helper.sha256 = sha('different helper');
        },
        (o) => {
            o.future.helperReturn.exitCode = 1;
        },
        (o) => {
            o.bundle.after.token = o.bundle.before.token;
        },
        (o) => {
            o.bundle.after.asarVersion = o.bundle.before.asarVersion;
        },
        (o) => {
            o.bundle.localRetainedStages.push('.DiagnosticHub-stage.foreign');
        },
        (o) => {
            o.externalProfile.after.sha256 = sha('modified');
        },
        (o) => {
            o.releaseAcceptance = true;
        },
    ]) {
        const f = fixtureUpdate();
        f.change(updateCaseId, (v) => mutation(v.observation));
        await assert.rejects(read(f));
    }
    for (const mutation of [
        (f) => {
            delete f.expected.futureMacSelection;
        },
        (f) => {
            f.expected.futureMacSelection.sourceTree = 'c'.repeat(40);
        },
        (f) => {
            f.expected.futureMacSelection.futureVersion = f.expected.version;
        },
    ]) {
        const f = fixtureUpdate();
        mutation(f);
        await assert.rejects(read(f));
    }
});

const busyFixture = () => {
    const f = fixture();
    let original;
    f.change(id, (v) => {
        original = structuredClone(v.observation);
    });
    f.change(busyCaseId, (v) => {
        const { initialBundleAbsent, ...common } = original;
        const payloadIdentity = common.shippingBuildInfo.payloadIdentity;
        const file = {
            path: 'user-data/preserved.txt',
            token: '1:42',
            bytes: Buffer.byteLength(repairProfileText),
            sha256: sha(repairProfileText),
        };
        const held = {
            pid: 71,
            kernelHandlePids: [71],
            exitObserved: false,
            closeObserved: false,
            quitIntent: false,
            packagedAppIdentity: true,
            profileBound: true,
        };
        v.observation = {
            ...common,
            kind: 'macos-helper-busy-owned-payload/v1',
            installedPayload: { ...common.installedPayload, caseId: busyCaseId },
            busyReturn: { exitCode: 1, signal: null, error: null, stderr: busyError, stdout: '' },
            held,
            afterRefusal: structuredClone(held),
            closed: {
                pid: 71,
                exitObserved: true,
                closeObserved: true,
                exitCode: 0,
                signal: null,
                quitIntent: true,
                quitScheduledAck: true,
                quitComplete: true,
                stdoutComplete: true,
                stderrComplete: true,
                mainTransportClosed: true,
                rendererTransportClosed: true,
                remainingRelatedPids: [],
            },
            bundle: Object.fromEntries(
                ['before', 'refused', 'closed'].map((k) => [
                    k,
                    { token: '1:31', payloadIdentity: structuredClone(payloadIdentity) },
                ]),
            ),
            externalProfile: Object.fromEntries(
                ['before', 'refused', 'closed'].map((k) => [k, structuredClone(file)]),
            ),
            releaseAcceptance: false,
        };
    });
    return f;
};
test('Mac busy witness confirms unchanged stock install and clean owned quit', async () => {
    const result = await read(busyFixture());
    assert.equal(result.releaseAcceptance, false);
    assert.deepEqual(
        result.observations.find((o) => o.caseId === busyCaseId),
        {
            caseId: busyCaseId,
            status: 'shipping-payload-and-owned-busy-refusal-consistent-unqualified',
        },
    );
});
test('ordinary Mac busy observation cannot claim offline evidence or skip ownership', async () => {
    for (const values of [
        null,
        {},
        { offlineQualified: true, rendererClosedBeforeQuit: true },
        { offlineQualified: false },
        { offlineQualified: false, rendererClosedBeforeQuit: false },
        { offlineQualified: false, rendererClosedBeforeQuit: true, held: null },
    ]) {
        const f = busyFixture();
        f.change(busyCaseId, (v) => {
            v.observation.kind = ordinaryBusyKind;
            if (values === null) {
                v.observation.offlineQualified = false;
                v.observation.rendererClosedBeforeQuit = true;
            } else Object.assign(v.observation, values);
        });
        if (values !== null) {
            await assert.rejects(read(f));
            continue;
        }
        const overview = await read(f);
        assert.equal(overview.releaseAcceptance, false);
        assert.equal(
            overview.observations.find((o) => o.caseId === busyCaseId).status,
            'shipping-payload-and-ordinary-owned-busy-refusal-consistent-no-offline-proof',
        );
    }
});
test('Mac busy witness refuses unrelated or premature exit, forced retirement and input drift', async () => {
    for (const mutate of [
        (o) => {
            o.helper.sha256 = sha('different helper');
        },
        (o) => {
            o.archiveInput.sha256 = sha('different ZIP');
        },
        (o) => {
            o.busyReturn.exitCode = 0;
        },
        (o) => {
            o.busyReturn.stderr = 'some failing installer';
        },
        (o) => {
            o.afterRefusal.kernelHandlePids.push(72);
        },
        (o) => {
            o.afterRefusal.pid = 72;
        },
        (o) => {
            o.afterRefusal.exitObserved = true;
        },
        (o) => {
            o.held.profileBound = false;
        },
        (o) => {
            o.closed.signal = 'SIGTERM';
        },
        (o) => {
            o.closed.exitCode = 1;
        },
        (o) => {
            o.closed.quitScheduledAck = false;
        },
        (o) => {
            o.closed.rendererTransportClosed = false;
        },
        (o) => {
            o.closed.remainingRelatedPids.push(72);
        },
        (o) => {
            o.bundle.refused.token = '1:99';
        },
        (o) => {
            o.bundle.closed.payloadIdentity.inventorySHA256 = sha('mutated payload');
        },
        (o) => {
            o.externalProfile.refused.sha256 = sha('mutated profile sentinel');
        },
        (o) => {
            o.releaseAcceptance = true;
        },
    ]) {
        const f = busyFixture();
        f.change(busyCaseId, (v) => mutate(v.observation));
        await assert.rejects(read(f));
    }
});
