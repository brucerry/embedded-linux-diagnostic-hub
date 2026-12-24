import { createHash } from 'node:crypto';
import {
    encodeRegistrationIntent, decodeRegistrationIntentBytes,
} from './windows-registration-intent.mjs';

// Dormant schema only. No registry, filesystem, helper, or effect authority.
// Every returned byte array is an unqualified proposal, not a commit receipt.
const MAX_INTENT = 65536;
const RECEIPT_PREFIX = '{"schemaVersion":1,"assertion":"transactional-postimage","intent":';
const MAX_RECEIPT = MAX_INTENT + RECEIPT_PREFIX.length + 1;
const MAX_HEAD = 2048;
const DRAFT_HISTORY_LIMIT = 256; // prototype bound, not an approved retention policy.
const DIGEST = /^[0-9a-f]{64}$/;
const FIXED = Object.freeze([
    'DisplayIcon', 'DisplayName', 'DisplayVersion', 'InstallLocation',
    'NoModify', 'NoRepair', 'Publisher', 'UninstallString',
]);
const fail = () => { throw Error('Registration generation refused.'); };
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const equal = (a, b) => Buffer.isBuffer(a) && Buffer.isBuffer(b) && a.equals(b);
const snapshot = (bytes, bound) => {
    if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > bound) fail();
    return Buffer.from(bytes);
};
const raw = (bytes) => new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(bytes);
const keys = (v, names) => v !== null && typeof v === 'object' && !Array.isArray(v) &&
    Object.keys(v).length === names.length && names.every(k => Object.hasOwn(v, k));

function fixedImage(intent, image) {
    // Same narrower actual public worker projection as public-record-contract.h:
    // exact eight values, not any caller-selected valid REG_SZ rows.
    if (image === null) return;
    const v = image[2][2], r = intent.root, short = intent.installation.slice(0, 8);
    if (v.length > 128) fail();
    const parts = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(v);
    if (!parts || [parts[1],parts[2],parts[3]].some(s => !Number.isSafeInteger(Number(s))) ||
        (parts[4] ?? '').split('.').some(s => /^[0-9]+$/.test(s) && s.length > 1 && s[0] === '0')) fail();
    const values = [
        r + '\\Diagnostic Hub.exe', 'Diagnostic Hub ' + v + ' (' + short + ')',
        v, r, '1', '1', 'Diagnostic Hub contributors',
        '"' + r + '\\Uninstall Diagnostic Hub.exe" /ROOT="' + r + '"',
    ];
    for (let i = 0; i < FIXED.length; ++i)
        if (image[i][0] !== FIXED[i] || image[i][1] !== 'REG_SZ' || image[i][2] !== values[i]) fail();
}
function decodeIntent(bytes) {
    const copied = snapshot(bytes, MAX_INTENT);
    const intent = decodeRegistrationIntentBytes(copied);
    fixedImage(intent, intent.pre);
    fixedImage(intent, intent.post);
    return {intent, bytes:copied};
}
function receiptBytes(intentBytes) {
    return Buffer.from(RECEIPT_PREFIX + raw(intentBytes) + '}', 'utf8');
}
function decodeReceipt(bytes) {
    const copied = snapshot(bytes, MAX_RECEIPT);
    const t = raw(copied);
    if (!t.startsWith(RECEIPT_PREFIX) || !t.endsWith('}')) fail();
    const record = JSON.parse(t);
    if (!keys(record, ['schemaVersion','assertion','intent']) ||
        record.schemaVersion !== 1 || record.assertion !== 'transactional-postimage') fail();
    const parsed = decodeIntent(Buffer.from(encodeRegistrationIntent(record.intent), 'utf8'));
    if (!equal(receiptBytes(parsed.bytes), copied)) fail();
    return { ...parsed, receipt:copied, digest:sha(copied) };
}
const sameImage = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sameScope = (a,b) => a.account === b.account && a.installation === b.installation &&
    a.root === b.root && a.view === 64 && b.view === 64;
const stateBytes = intent => Buffer.from(JSON.stringify(intent.post), 'utf8');
function headBytes(record) {
    const { intent, digest } = record;
    const head = Buffer.from(JSON.stringify({
        schemaVersion:1, account:intent.account, installation:intent.installation,
        root:intent.root, view:64, generation:intent.nextGeneration, operation:intent.operation,
        receipt:digest, state:sha(stateBytes(intent)),
    }), 'utf8');
    if (head.length > MAX_HEAD) fail();
    return head;
}
function transition(record, previous, previousBefore, used) {
    const i = record.intent, p = previous?.intent;
    if (used.has(i.operation)) fail();
    if (!p) {
        if (i.action !== 'fresh' || i.prior !== null || i.nextGeneration !== 1 ||
            i.pre !== null || i.post === null) fail();
    } else {
        if (!sameScope(i,p) || i.action === 'fresh' || !i.prior ||
            i.prior.generation !== p.nextGeneration || i.prior.operation !== p.operation ||
            i.prior.receipt !== previous.digest || !sameImage(i.pre,p.post)) fail();
        if (i.action === 'inverse' && (!sameImage(i.post,p.pre) || i.inverseOf !== p.operation)) fail();
        // A tombstone retains the most recently active payload digest. An inverse
        // that restores an earlier present image is bound to that earlier payload;
        // it cannot invent a replacement digest while restoring the old typed rows.
        // These are logical continuity checks, NOT manifest or filesystem proof.
        if (i.post === null && i.payload !== p.payload) fail();
        if (i.action === 'inverse' && i.post !== null &&
            (!previousBefore || i.payload !== previousBefore.intent.payload)) fail();
    }
    used.add(i.operation);
}

/**
 * Strict current-head/complete immutable history correlation. The caller MUST
 * obtain intentBytes/digest and currentHead independently under a future
 * custody provider. Supplied bytes are not themselves such admission.
 * Returns proposal only, not a committed outcome. No current product caller.
 */
export function proposeRegistrationGeneration({intentBytes, intentDigest, currentHead, retainedReceipts}) {
    try {
        if (typeof intentDigest !== 'string' || !DIGEST.test(intentDigest) ||
            !Array.isArray(retainedReceipts) || retainedReceipts.length >= DRAFT_HISTORY_LIMIT) fail();
        const selected = decodeIntent(intentBytes);
        if (sha(selected.bytes) !== intentDigest) fail();
        const head = currentHead === null ? null : snapshot(currentHead, MAX_HEAD);
        if ((head === null) !== (retainedReceipts.length === 0)) fail();
        // Snapshot original caller buffers before correlation. No IO or await.
        const history = retainedReceipts.map(b => snapshot(b,MAX_RECEIPT));
        const used = new Set();
        let previous = null, previousBefore = null;
        for (const bytes of history) {
            const record = decodeReceipt(bytes);
            transition(record, previous, previousBefore, used);
            previousBefore = previous;
            previous = record;
        }
        if (previous && !equal(head,headBytes(previous))) fail();
        const receipt = receiptBytes(selected.bytes);
        const proposal = { ...selected, receipt, digest:sha(receipt) };
        transition(proposal,previous,previousBefore,used);
        return Object.freeze({
            qualification:'unqualified', intentDigest,
            receiptBytes:receipt, receiptDigest:proposal.digest, headBytes:headBytes(proposal),
            stateDigest:sha(stateBytes(selected.intent)),
        });
    } catch { fail(); }
}
