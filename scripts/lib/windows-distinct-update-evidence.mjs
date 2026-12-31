import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lt, valid } from 'semver';
import { parseGitHubMetadataJSON } from './github-metadata-json.mjs';
import {
    MAX_WINDOWS_SETUP_INFO_BYTES,
    validateWindowsSetupInfo,
    WINDOWS_SETUP_ASSET,
    windowsSetupInfoName,
} from './windows-setup-release.mjs';

export const WINDOWS_DISTINCT_UPDATE_CASE = 'windows-nsis:update-distinct-version';
export const WINDOWS_DISTINCT_UPDATE_KIND = 'windows-native-distinct-update-readback/v1';
const directory = 'cases/windows-nsis/update-distinct-version/';
const limits = Object.freeze({
    protectedPair: 4096,
    nativeUpdate: 32 * 1024,
    setupInfo: MAX_WINDOWS_SETUP_INFO_BYTES,
});
const sha256 = /^[a-f0-9]{64}$/;
const commit = /^[a-f0-9]{40}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function keys(value, names) {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    assert.deepEqual(Object.keys(value).sort(), [...names].sort());
}

export function windowsDistinctUpdateReference(role, bytes) {
    assert.ok(Object.hasOwn(limits, role));
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= limits[role]);
    return {
        path: directory + role + '.json',
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
    };
}

/** Validates the references before the retained records are read. */
export function inspectWindowsDistinctUpdate(observation, item, expected) {
    assert.equal(expected.lane, 'win32-x64');
    assert.equal(item.id, WINDOWS_DISTINCT_UPDATE_CASE);
    keys(observation, ['kind', 'records']);
    assert.equal(observation.kind, WINDOWS_DISTINCT_UPDATE_KIND);
    keys(observation.records, Object.keys(limits));
    for (const [role, maximum] of Object.entries(limits)) {
        const ref = observation.records[role];
        keys(ref, ['path', 'bytes', 'sha256']);
        assert.equal(ref.path, directory + role + '.json');
        assert.ok(Number.isSafeInteger(ref.bytes) && ref.bytes > 0 && ref.bytes <= maximum);
        assert.match(ref.sha256, sha256);
        assert.equal(
            item.evidence.filter(
                (entry) =>
                    entry.path === ref.path &&
                    entry.bytes === ref.bytes &&
                    entry.sha256 === ref.sha256,
            ).length,
            1,
            'Require the retained raw Windows update record.',
        );
    }
    return 'windows-distinct-update-raw-records-required';
}

function inspectPair(pair, setup) {
    keys(pair, ['scope', 'baseline', 'successor', 'nativeUpdateVerified']);
    assert.equal(pair.scope, 'same-hosted-job-measurement');
    assert.equal(pair.nativeUpdateVerified, false);
    for (const side of [pair.baseline, pair.successor]) {
        const hashes = ['setupSHA256', 'payloadSHA256', 'exeSHA256', 'asarSHA256'];
        keys(side, ['commit', 'version', 'payloadMembers', ...hashes]);
        assert.match(side.commit, commit);
        assert.equal(valid(side.version), side.version);
        assert.ok(Number.isSafeInteger(side.payloadMembers) && side.payloadMembers > 0);
        for (const field of hashes) assert.match(side[field], sha256);
    }
    assert.ok(lt(pair.baseline.version, pair.successor.version));
    for (const field of ['setupSHA256', 'payloadSHA256', 'asarSHA256'])
        assert.notEqual(pair.baseline[field], pair.successor[field]);
    assert.equal(pair.successor.version, setup.version);
    assert.equal(pair.successor.commit, setup.commit);
    assert.equal(pair.successor.setupSHA256, setup.sha256);
    assert.equal(pair.successor.payloadSHA256, setup.payloadManifestSHA256);
}

function inspectInstalled(value, packageIdentity) {
    keys(value, [
        'version',
        'sourceCommit',
        'exeSHA256',
        'asarSHA256',
        'payloadSHA256',
        'installedMembers',
        'id',
        'tx',
        'digest',
    ]);
    assert.equal(value.version, packageIdentity.version);
    assert.equal(value.sourceCommit, packageIdentity.commit);
    for (const name of ['exeSHA256', 'asarSHA256', 'payloadSHA256'])
        assert.equal(value[name], packageIdentity[name]);
    assert.equal(value.installedMembers, packageIdentity.payloadMembers + 2);
    assert.match(value.id, uuid);
    assert.match(value.tx, uuid);
    assert.match(value.digest, sha256);
}

function inspectNativeUpdate(record, pair, packageSHA256, pairSHA256, expected) {
    keys(record, [
        'kind',
        'case',
        'sourceCommit',
        'sourceTree',
        'runId',
        'runAttempt',
        'observerCommit',
        'stagedBuildRun',
        'stagedCarrier',
        'stagedSetupSHA256',
        'childExitCode',
        'disposableAccountRemoved',
        'status',
        'releaseAcceptance',
        'measurements',
    ]);
    assert.equal(record.kind, 'windows-nsis-distinct-version-native-readback');
    assert.equal(record.case, 'distinct-version-update');
    for (const key of ['sourceCommit', 'sourceTree', 'runId', 'runAttempt'])
        assert.equal(record[key], expected[key]);
    assert.equal(record.stagedSetupSHA256, packageSHA256);
    assert.match(record.observerCommit, commit);
    for (const value of [record.stagedBuildRun, record.stagedCarrier])
        assert.match(value, /^[1-9][0-9]{0,31}$/);
    assert.equal(record.status, 'observed');
    assert.equal(record.releaseAcceptance, false);
    assert.equal(record.childExitCode, 0);
    assert.equal(record.disposableAccountRemoved, true);
    const measured = record.measurements;
    keys(measured, [
        'schemaVersion',
        'mode',
        'protectedPairSHA256',
        'baseline',
        'pending',
        'candidate',
        'predecessor',
        'final',
        'profileCanaryBeforeSHA256',
        'profileCanaryAfterSHA256',
        'liveSuccessor',
    ]);
    assert.equal(measured.schemaVersion, 1);
    assert.equal(measured.mode, 'confirm');
    assert.equal(measured.protectedPairSHA256, pairSHA256);
    assert.match(measured.profileCanaryBeforeSHA256, sha256);
    assert.equal(measured.profileCanaryAfterSHA256, measured.profileCanaryBeforeSHA256);
    const { baseline, pending, candidate, predecessor, final, liveSuccessor } = measured;
    inspectInstalled(baseline, pair.baseline);
    inspectInstalled(candidate, pair.successor);
    assert.deepEqual(predecessor, baseline, 'The retained predecessor differs from the baseline.');
    assert.deepEqual(
        final,
        candidate,
        'The final installation differs from the observed candidate.',
    );
    assert.equal(candidate.id, baseline.id);
    assert.notEqual(candidate.tx, baseline.tx);
    assert.notEqual(candidate.digest, baseline.digest);
    keys(pending, [
        'journalSHA256',
        'phase',
        'transactionId',
        'installationId',
        'oldDigest',
        'candidateDigest',
        'candidateVersion',
        'candidateActivatedAt',
    ]);
    assert.match(pending.journalSHA256, sha256);
    assert.equal(pending.phase, 'candidate-active');
    assert.equal(pending.oldDigest, predecessor.digest);
    assert.equal(pending.candidateDigest, candidate.digest);
    assert.equal(pending.candidateVersion, candidate.version);
    assert.equal(pending.installationId, candidate.id);
    assert.equal(pending.transactionId, candidate.tx);
    assert.ok(
        Number.isSafeInteger(pending.candidateActivatedAt) && pending.candidateActivatedAt > 0,
    );
    keys(liveSuccessor, [
        'pid',
        'processCreationMs',
        'productVersion',
        'visible',
        'standardUser',
        'installationId',
        'transactionId',
        'manifestSHA256',
        'acknowledgementSource',
        'exitCode',
        'remainingApplicationProcesses',
    ]);
    assert.ok(Number.isSafeInteger(liveSuccessor.pid) && liveSuccessor.pid > 0);
    assert.ok(
        Number.isSafeInteger(liveSuccessor.processCreationMs) &&
            liveSuccessor.processCreationMs >= pending.candidateActivatedAt - 1,
        'The acknowledged process predates activation.',
    );
    const peVersion = candidate.version.split(/[-+]/)[0];
    assert.ok(
        [candidate.version, peVersion, peVersion + '.0'].includes(liveSuccessor.productVersion),
    );
    assert.equal(liveSuccessor.installationId, final.id);
    assert.equal(liveSuccessor.transactionId, final.tx);
    assert.equal(liveSuccessor.manifestSHA256, final.digest);
    assert.equal(
        liveSuccessor.acknowledgementSource,
        'trusted main-frame readUpdateInfo after native window visibility',
    );
    assert.equal(liveSuccessor.visible, true);
    assert.equal(liveSuccessor.standardUser, true);
    assert.equal(liveSuccessor.exitCode, 0);
    assert.equal(liveSuccessor.remainingApplicationProcesses, 0);
}

/** Replays the recorded NSIS confirmation, preserving its diagnostic authority. */
export async function readWindowsDistinctUpdateEvidence(observation, item, expected, readBytes) {
    inspectWindowsDistinctUpdate(observation, item, expected);
    const { records } = observation;
    async function read(role) {
        const ref = records[role];
        const bytes = await readBytes(ref.path, limits[role]);
        assert.deepEqual(
            windowsDistinctUpdateReference(role, bytes),
            ref,
            'Windows update evidence changed after retained verification.',
        );
        return parseGitHubMetadataJSON(bytes);
    }
    const setupPackage = expected.artifacts.filter(({ name }) => name === WINDOWS_SETUP_ASSET);
    const infoName = windowsSetupInfoName(WINDOWS_SETUP_ASSET);
    const matchingInfo = expected.artifacts.filter(({ name }) => name === infoName);
    assert.equal(setupPackage.length, 1, 'Require the independently selected Windows Setup.');
    assert.equal(
        matchingInfo.length,
        1,
        'Require the independently selected Windows Setup descriptor.',
    );
    assert.deepEqual(
        { bytes: records.setupInfo.bytes, sha256: records.setupInfo.sha256 },
        { bytes: matchingInfo[0].bytes, sha256: matchingInfo[0].sha256 },
        'The Windows update used a different Setup descriptor.',
    );
    const setup = validateWindowsSetupInfo(await read('setupInfo'), {
        asset: WINDOWS_SETUP_ASSET,
        version: expected.version,
        commit: expected.sourceCommit,
        bytes: setupPackage[0].bytes,
        sha256: setupPackage[0].sha256,
    });
    const pair = await read('protectedPair');
    inspectPair(pair, setup);
    inspectNativeUpdate(
        await read('nativeUpdate'),
        pair,
        setup.sha256,
        records.protectedPair.sha256,
        expected,
    );
    return 'windows-distinct-update-and-owned-successor-consistent-unqualified';
}
