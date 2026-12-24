// Dormant original Setup source projection only. No filesystem, process, native
// issuer, registry, publication or activation. Native must independently hold
// and verify actual physical source + active roots and actual journal bytes.
import { createHash } from 'node:crypto';
import type { FreshAccepted } from './windows-registration-fresh-review-dormant';

const sha = (v: string | Uint8Array) => createHash('sha256').update(v).digest('hex');
const COMMIT = /^[a-f0-9]{40}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const PRODUCT = 'dev.diagnostichub.desktop';
const PAYLOAD = 'diagnostic-hub-setup-payload.json';
const MAX_DESCRIPTOR_BYTES = 4 * 1024 * 1024;
function refuse(): never { throw Error('SETUP_GUARDIAN_ACTIVE_SOURCE_HELD'); }

interface Candidate {
    readonly version: string;
    readonly sourceCommit: string;
}
interface JournalSource {
    readonly schemaVersion: 1;
    readonly product: string;
    readonly transactionId: string;
    readonly installationId: string;
    readonly root: string;
    readonly candidateDigest: string;
    readonly candidateVersion: string;
    readonly oldDigest: string | null;
    readonly phase: string;
    readonly candidateActivatedAt?: number;
}
interface OriginalDescriptor {
    readonly sourceCommit: string;
    readonly version: string;
    readonly sourceDescriptorSHA256: string;
    readonly sourceDescriptorBytes: number;
    readonly sourceCandidateSHA256: string;
}
export interface FreshActiveExpected {
    readonly originalAccepted: FreshAccepted;
    readonly root: string;
    readonly transactionId: string;
    readonly installationId: string;
    readonly version: string;
    readonly sourceCommit: string;
    readonly sourceCandidateSHA256: string;
    readonly sourceDescriptorSHA256: string;
    readonly sourceDescriptorBytes: number;
    readonly candidateDigest: string;
    readonly activatedAt: number;
    readonly journalRaw: string;
    readonly journalSHA256: string;
}
// Only the actual engine can supply its original validated descriptor object
// and validation of the exact raw sourceBytes. A caller cannot do this to mint
// native authority. Do not retain the potentially mutable Buffer.
export function projectOriginalDescriptor(
    accepted: FreshAccepted,
    actualCandidate: Candidate,
    rawValidatedCandidate: Candidate,
    rawDescriptor: Buffer,
): OriginalDescriptor {
    if (!Buffer.isBuffer(rawDescriptor) || rawDescriptor.byteLength < 1 ||
        rawDescriptor.byteLength > MAX_DESCRIPTOR_BYTES ||
        !COMMIT.test(actualCandidate.sourceCommit) ||
        typeof actualCandidate.version !== 'string' || !actualCandidate.version ||
        sha(JSON.stringify(actualCandidate)) !== accepted.candidateDigest ||
        sha(JSON.stringify(rawValidatedCandidate)) !== accepted.candidateDigest ||
        rawValidatedCandidate.sourceCommit !== actualCandidate.sourceCommit ||
        rawValidatedCandidate.version !== actualCandidate.version) refuse();
    return Object.freeze({
        sourceCommit: actualCandidate.sourceCommit,
        version: actualCandidate.version,
        sourceDescriptorSHA256: sha(rawDescriptor),
        sourceDescriptorBytes: rawDescriptor.byteLength,
        sourceCandidateSHA256: accepted.candidateDigest,
    });
}
export function projectOriginalActive(
    accepted: FreshAccepted,
    descriptor: OriginalDescriptor,
    actualJournal: JournalSource,
    activeManifestRaw: string,
    actualTransactionId: string,
    actualInstallationId: string,
): FreshActiveExpected {
    if (accepted.action !== 'install' || accepted.consent !== true ||
        descriptor.sourceCandidateSHA256 !== accepted.candidateDigest ||
        !DIGEST.test(descriptor.sourceDescriptorSHA256) ||
        !Number.isSafeInteger(descriptor.sourceDescriptorBytes) ||
        descriptor.sourceDescriptorBytes < 1 ||
        descriptor.sourceDescriptorBytes > MAX_DESCRIPTOR_BYTES ||
        !COMMIT.test(descriptor.sourceCommit) ||
        !UUID.test(actualTransactionId) || !UUID.test(actualInstallationId) ||
        actualTransactionId === actualInstallationId ||
        actualJournal.schemaVersion !== 1 || actualJournal.product !== PRODUCT ||
        actualJournal.root !== accepted.root ||
        actualJournal.transactionId !== actualTransactionId ||
        actualJournal.installationId !== actualInstallationId ||
        actualJournal.oldDigest !== null || actualJournal.phase !== 'candidate-active' ||
        actualJournal.candidateVersion !== descriptor.version ||
        !DIGEST.test(actualJournal.candidateDigest) ||
        typeof activeManifestRaw !== 'string' ||
        Buffer.byteLength(activeManifestRaw, 'utf8') > 4 * 1024 * 1024 ||
        sha(activeManifestRaw) !== actualJournal.candidateDigest ||
        typeof actualJournal.candidateActivatedAt !== 'number' ||
        !Number.isSafeInteger(actualJournal.candidateActivatedAt) ||
        actualJournal.candidateActivatedAt <= 0) refuse();
    // Independently match the one actual reserved descriptor row in the
    // original validated compact active manifest (not an authority claim).
    let manifest: unknown;
    try { manifest = JSON.parse(activeManifestRaw); } catch { return refuse(); }
    if (!manifest || typeof manifest !== 'object' || !('files' in manifest) ||
        !Array.isArray(manifest.files)) refuse();
    const rows = manifest.files.filter((row: unknown) =>
        row && typeof row === 'object' && 'path' in row && row.path === PAYLOAD,
    );
    if (rows.length !== 1) refuse();
    const row = rows[0];
    if (row.kind !== 'file' || row.bytes !== descriptor.sourceDescriptorBytes ||
        row.sha256 !== descriptor.sourceDescriptorSHA256) refuse();
    // Match the actual atomicSetupJSON serialization and the exact fresh
    // original journal shape/order, including Date.now() at savePhase.
    const expectedRaw = JSON.stringify({
        schemaVersion: 1, product: PRODUCT, transactionId: actualTransactionId,
        installationId: actualInstallationId, root: accepted.root,
        candidateDigest: actualJournal.candidateDigest, candidateVersion: descriptor.version,
        oldDigest: null, phase: 'candidate-active',
        candidateActivatedAt: actualJournal.candidateActivatedAt,
    }, null, 2);
    if (JSON.stringify(actualJournal, null, 2) !== expectedRaw ||
        Buffer.byteLength(expectedRaw, 'utf8') > 16384) refuse();
    return Object.freeze({
        originalAccepted: accepted, root: accepted.root,
        transactionId: actualTransactionId, installationId: actualInstallationId,
        version: descriptor.version, sourceCommit: descriptor.sourceCommit,
        sourceCandidateSHA256: descriptor.sourceCandidateSHA256,
        sourceDescriptorSHA256: descriptor.sourceDescriptorSHA256,
        sourceDescriptorBytes: descriptor.sourceDescriptorBytes,
        candidateDigest: actualJournal.candidateDigest,
        activatedAt: actualJournal.candidateActivatedAt,
        journalRaw: expectedRaw, journalSHA256: sha(expectedRaw),
    });
}
