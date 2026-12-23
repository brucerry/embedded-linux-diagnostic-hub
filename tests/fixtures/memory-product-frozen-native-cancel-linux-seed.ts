import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NativeCaptureStore } from '../../electron/capture-store';
import { CaptureWriter } from '../../shared/capture-writer';
import { validId } from '../../shared/capture-store';
import { checkFrozenNativeCancelSource } from './memory-product-frozen-native-cancel-source';

type Source = Parameters<typeof checkFrozenNativeCancelSource>[0];
declare const seedIdentity: unique symbol;
type Lease = Readonly<{ [seedIdentity]: true }>;
type Directory = { named: string; fd: number; dev: bigint; ino: bigint };
type Record = {
    owner: Directory; profile: Directory; exports: Directory;
    source: Source; captureId: string; spent: boolean;
};
const pending = new Map<string, Directory[]>();
const seeds = new WeakMap<Lease, Record>();

export const frozenLinuxSeedCaption = 'Private Linux Cancel fixture';
const fixture = Buffer.from('Private synthetic serial observation only.\n', 'utf8');
const stamp = '2026-12-23T00:00:00.000Z';

function privateIdentity(named: string) {
    assert.ok(process.platform === 'linux' && process.getuid && process.geteuid &&
        process.getuid() > 0 && process.getuid() === process.geteuid() &&
        path.isAbsolute(named) && path.normalize(named) === named &&
        fs.realpathSync.native(named) === named);
    const row = fs.lstatSync(named, { bigint: true });
    assert.ok(row.isDirectory() && !row.isSymbolicLink() &&
        row.ino > 0n && row.uid === BigInt(process.getuid()) &&
        (row.mode & 0o7777n) === 0o700n);
    return row;
}
function sameDirectory(root: Directory) {
    const before = privateIdentity(root.named);
    const held = fs.fstatSync(root.fd, { bigint: true });
    const fdPath = '/proc/self/fd/' + root.fd;
    const after = fs.statSync(fdPath, { bigint: true });
    assert.ok(root.fd > 2 && fs.realpathSync.native(fdPath) === root.named &&
        before.dev === root.dev && before.ino === root.ino && held.isDirectory() &&
        held.uid === before.uid && held.mode === before.mode &&
        held.dev === root.dev && held.ino === root.ino && after.dev === root.dev && after.ino === root.ino);
}
function borrowDirectory(named: string, retained: Directory[]) {
    const row = privateIdentity(named);
    assert.ok(fs.constants.O_NOFOLLOW > 0 && fs.constants.O_DIRECTORY > 0);
    const fd = fs.openSync(named, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW |
        fs.constants.O_DIRECTORY | fs.constants.O_NONBLOCK);
    const accepted = { named, fd, dev: row.dev, ino: row.ino };
    retained.push(accepted);
    sameDirectory(accepted);
    return accepted;
}
function empty(root: Directory) {
    sameDirectory(root);
    // Read only a single bounded entry; never enumerate a pre-existing working profile.
    const listing = fs.opendirSync('/proc/self/fd/' + root.fd);
    try { assert.equal(listing.readSync(), null); } finally { listing.closeSync(); }
    sameDirectory(root);
}
function sourceCopy(source: Source): Source {
    checkFrozenNativeCancelSource(source);
    const copy: Source = {
        sourceCommit:source.sourceCommit, sourceTree:source.sourceTree, realm:'source-only',
        inventory:Buffer.from(source.inventory), anchors:Buffer.from(source.anchors),
        files:source.files.map((r) => ({path:r.path,mode:r.mode,bytes:Buffer.from(r.bytes)})),
    };
    checkFrozenNativeCancelSource(copy);
    return copy;
}

/** Explicit future fixture only. Never called on normal product or compile-only path. */
export async function prepareFrozenLinuxCancelSeed(root: string, rawSource: Source): Promise<Lease> {
    const source = sourceCopy(rawSource);
    assert.match(path.basename(root), /^hub-a9-cancel-[A-Za-z0-9]{6}$/);
    assert.ok(!pending.has(root));
    const retained: Directory[] = [];
    pending.set(root, retained);
    const owner = borrowDirectory(root, retained);
    empty(owner);
    const mode = { mode:0o700 };
    fs.mkdirSync(path.join('/proc/self/fd/' + owner.fd, 'profile'), mode);
    fs.mkdirSync(path.join('/proc/self/fd/' + owner.fd, 'exports'), mode);
    sameDirectory(owner);
    const profile = borrowDirectory(path.join(root,'profile'), retained);
    const exports = borrowDirectory(path.join(root,'exports'), retained);
    assert.ok(owner.dev === profile.dev && owner.dev === exports.dev &&
        new Set([owner.ino,profile.ino,exports.ino]).size === 3);
    empty(profile);
    empty(exports);
    const store = await NativeCaptureStore.open(profile.named, { profileOwned:true });
    let captureId: string;
    try {
        assert.equal((await store.page(0,2)).records.length,0);
        const writer = await CaptureWriter.begin(store, {
            transport:'serial', receiveTimeSource:'local-client', runId:'frozen-linux-cancel-fixture',
            stepId:'synthetic', name:frozenLinuxSeedCaption, command:'fixture only not executed',
            startedAt:stamp,
        });
        await writer.append(new Uint8Array(fixture),stamp,'serial');
        const committed = await writer.finish('prompt-observed');
        captureId = committed.id;
        validId(captureId);
        const page = await store.page(0,2);
        assert.equal(page.next, null);
        assert.equal(page.records.length,1);
        assert.equal(page.records[0].id,captureId);
        assert.equal(page.records[0].header.name,frozenLinuxSeedCaption);
        assert.equal(page.records[0].header.transport,'serial');
        assert.equal(page.records[0].committedBytes,fixture.length);
    } finally {
        // No retry, cleanup, close substitute or launch if actual store close rejects.
        await store.close();
    }
    for (const dir of retained) sameDirectory(dir);
    empty(exports);
    const lease = Object.freeze(Object.create(null) as Lease);
    seeds.set(lease,{owner,profile,exports,source,captureId,spent:false});
    return lease;
}

/** Build-local Main source text only; returned source is not a plan receipt or artifact proof. */
export function renderFrozenLinuxCancelLocalPlan(lease: Lease) {
    const s = seeds.get(lease);
    assert.ok(s && !s.spent);
    sameDirectory(s.owner); sameDirectory(s.profile); empty(s.exports);
    const b64 = (v: Uint8Array) => Buffer.from(v).toString('base64');
    const quote = (v: string) => JSON.stringify(v);
    const b = (v: Uint8Array) => 'Buffer.from(' + quote(b64(v)) + `,'base64')`;
    const {sourceCommit,sourceTree,inventory,anchors,files} = s.source;
    const text = [
        "import type { FrozenLocalCancelPlan } from './memory-product-frozen-native-cancel-local-orchestration';",
        'export const frozenLocalCancelBuildPlan: FrozenLocalCancelPlan = Object.freeze({',
        '  captureId:' + quote(s.captureId) + ',exactProfile:' + quote(s.profile.named) +
            ',exportRoot:' + quote(s.exports.named) + ',',
        "  source:{sourceCommit:" + quote(sourceCommit) + ",sourceTree:" + quote(sourceTree) +
            ",realm:'source-only',",
        '    inventory:' + b(inventory) + ',anchors:' + b(anchors) + ',',
        '    files:[' + files.map((r) => '{path:' + quote(r.path) + ",mode:'100644',bytes:" + b(r.bytes) + '}').join(',') + '],',
        '  },',
        '});',
        '',
    ].join('\n');
    return Object.freeze({ text, sha256:createHash('sha256').update(text).digest('hex') });
}

/** One use, only after an independently admitted launch profile. No path/owner from wire. */
export function consumeFrozenLinuxCancelSeed(lease: Lease, exactPlanSHA256: string) {
    const s = seeds.get(lease);
    assert.ok(s && !s.spent);
    assert.equal(renderFrozenLinuxCancelLocalPlan(lease).sha256,exactPlanSHA256);
    s.spent = true;
    return Object.freeze({
        root:s.owner.named, profile:s.profile.named, exports:s.exports.named,
        caption:frozenLinuxSeedCaption,
        recheck(): void { sameDirectory(s.owner); sameDirectory(s.profile); sameDirectory(s.exports); },
    });
}

export type FrozenLinuxCancelSeed = Lease;

/** Compiler-only borrow; does not spend or grant the later direct launch. */
export function borrowFrozenLinuxCancelSeedBuild(lease: Lease) {
    const record = seeds.get(lease);
    assert.ok(record && !record.spent);
    const plan = renderFrozenLinuxCancelLocalPlan(lease);
    return Object.freeze({
        root:record.owner.named, plan,
        recheck(): void {
            assert.ok(seeds.get(lease) === record && !record.spent);
            sameDirectory(record.owner);
            sameDirectory(record.profile);
            empty(record.exports);
            assert.equal(renderFrozenLinuxCancelLocalPlan(lease).sha256,plan.sha256);
        },
    });
}
