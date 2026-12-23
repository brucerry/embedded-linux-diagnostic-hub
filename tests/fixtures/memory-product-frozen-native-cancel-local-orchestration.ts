import assert from 'node:assert/strict';
import { types } from 'node:util';
import { captureRpcRequest, type CaptureRpcReply } from '../../shared/capture-rpc';
import { parseNativeCaptureExportRequest } from '../../shared/native-capture-export-request';
import {
    checkFrozenNativeCancelSource, expectFrozenSelectedSerialScope,
} from './memory-product-frozen-native-cancel-source';
import type { createFrozenNativeMainAttachment } from './memory-product-frozen-native-cancel-main-attach';

const profile = 'frozen-v060-25940ec-results-cancel' as const;
type Attachment = ReturnType<typeof createFrozenNativeMainAttachment>;
type Controls = ReturnType<Attachment['select']>;
type Base = Parameters<typeof checkFrozenNativeCancelSource>[0];
type Verdict = 'saved' | 'dismissed' | 'cancelled';
export type FrozenLocalCancelPlan = Readonly<{
    source: Base;
    captureId: string;
    exactProfile: string;
    exportRoot: string;
}>;
type Live = Readonly<{
    window: object;
    frame: object;
    router: object;
    hostInit: Promise<unknown>;
    epoch: number;
    exactProfile: string;
}>;
const same = (a: Live, b: Live | undefined) => Boolean(b &&
    a.window === b.window && a.frame === b.frame && a.router === b.router &&
    a.hostInit === b.hostInit && a.epoch === b.epoch && a.exactProfile === b.exactProfile);
const follow = <T>(p: Promise<T>, yes: (v: T) => void, no: () => void) => {
    assert.ok(types.isPromise(p));
    // Keep the original Promise and dispatch return value; no await, chain substitution or timer.
    void Reflect.apply(Promise.prototype.then, p, [yes, no]);
};

/**
 * Dormant trusted Main only. Its caller must supply a separately admitted
 * build-local plan and the original Main lexical readback closure. No renderer
 * IPC registration, command/selection transport, path creation or launch.
 */
export function prepareFrozenLocalCancelOrchestration(
    attachment: Attachment,
    admitted: FrozenLocalCancelPlan | undefined,
    readLive: () => Live | undefined,
) {
    let plan: FrozenLocalCancelPlan | undefined;
    let rejected = false;
    if (admitted !== undefined) {
        try {
            assert.equal(process.platform, 'linux');
            assert.ok(Object.isFrozen(admitted) && !types.isProxy(admitted));
            assert.equal(Object.getPrototypeOf(admitted), Object.prototype);
            const fields = Object.getOwnPropertyDescriptors(admitted);
            const keys = ['source','captureId','exactProfile','exportRoot'] as const;
            assert.equal(Reflect.ownKeys(fields).length, keys.length);
            for (const key of keys) assert.ok(Object.hasOwn(fields,key) && Object.hasOwn(fields[key],'value'));
            checkFrozenNativeCancelSource(admitted.source);
            expectFrozenSelectedSerialScope({ids:[admitted.captureId], title:'Selected Serial captures'},
                admitted.captureId);
            assert.ok(typeof admitted.exactProfile === 'string' && admitted.exactProfile &&
                typeof admitted.exportRoot === 'string' && admitted.exportRoot);
            plan = admitted;
        } catch { rejected = true; }
    }
    let phase: 'idle' | 'catalog' | 'prepared' | 'started' | 'held' | 'released' | 'retired' = 'idle';
    let selected: Live | undefined;
    let controls: Controls | undefined;
    let original: Promise<Verdict> | undefined;
    let startId: number | undefined;
    const fail = () => { rejected = true; };
    const step = (fn: () => void) => {
        if (!plan || rejected) return;
        try { fn(); } catch { fail(); }
    };
    function exactLive(anchor: Live) {
        assert.ok(same(anchor, readLive()) && attachment.phasedReadChannelActive());
    }
    const held = () => step(() => {
        assert.equal(phase, 'started');
        assert.ok(selected && controls);
        exactLive(selected);
        controls.observeHeld();
        phase = 'held';
    });
    return Object.freeze({
        /** Only immediately after dispatch of the original trusted hub:capture invocation. */
        afterCatalog(input: unknown, pending: Promise<CaptureRpcReply>) {
            step(() => {
                if (phase !== 'idle' || !attachment.phasedReadChannelActive()) return;
                const req = captureRpcRequest(input);
                if (req.op !== 'page' || req.after !== 0) return;
                const anchor = readLive();
                assert.ok(anchor && anchor.exactProfile === plan!.exactProfile);
                phase = 'catalog';
                follow(pending, (reply) => step(() => {
                    assert.equal(phase,'catalog');
                    exactLive(anchor);
                    assert.ok(reply.ok);
                    const page = reply.value as { records?: Array<{id?: string}>; next?: number | null };
                    assert.ok(page && Array.isArray(page.records) && page.records.length === 1 &&
                        page.records[0].id === plan!.captureId && page.next === null);
                    selected = anchor;
                    controls = attachment.select(profile, plan!.source, {
                        captureId:plan!.captureId, exactProfile:plan!.exactProfile, exportRoot:plan!.exportRoot,
                    }, held);
                    controls.armExistingReadGate();
                    phase = 'prepared';
                }), fail);
            });
        },
        /** Only after the same original authorized native router returned its exact Promise. */
        afterExport(frame: unknown, input: unknown, pending: Promise<Verdict>) {
            step(() => {
                if (!attachment.phasedReadChannelActive() && phase === 'idle') return;
                assert.ok(selected && controls && frame === selected.frame && types.isPromise(pending));
                exactLive(selected);
                const req = parseNativeCaptureExportRequest(input);
                if (req.op === 'start') {
                    assert.equal(phase,'prepared');
                    assert.equal(req.format,'json');
                    expectFrozenSelectedSerialScope(req.scope,plan!.captureId);
                    assert.equal(original,undefined);
                    original = pending;
                    startId = req.id;
                    phase = 'started';
                    // The existing A2 adapter has already seen this original router Promise.
                    follow(pending, (result) => step(() => {
                        assert.equal(phase,'released');
                        assert.equal(result,'cancelled');
                        assert.ok(selected && controls && original === pending);
                        exactLive(selected);
                        controls.observeRetired();
                        phase = 'retired';
                    }), fail);
                } else {
                    assert.equal(phase,'held');
                    assert.equal(req.id,startId);
                    assert.equal(pending,original);
                    controls.observeCancelAdmittedAndReleaseOriginalGate();
                    phase = 'released';
                }
            });
        },
    });
}
