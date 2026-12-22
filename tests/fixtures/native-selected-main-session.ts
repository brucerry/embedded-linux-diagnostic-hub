import assert from 'node:assert/strict';
import type { NativeCaptureHost } from '../../electron/capture-host';
import type { CaptureRepository } from '../../shared/capture-store';
import type { CaptureReportFormat, CaptureReportScope } from '../../shared/capture-report';
import { observeNativeCapture } from './memory-product-native-main-state';
import { witnessNativeCatalog } from './native-aggregate-catalog-witness';
import { createNativeExportHold } from './native-aggregate-export-hold';
import { createPrivateFaultDestination } from './native-selected-route';

type Live = Readonly<{
    owner: object; profile: object; frame: object; host: NativeCaptureHost;
    router: 'idle' | 'active' | 'unresolved';
}>;
type NativeInternals = {
    store: CaptureRepository;
    destination(format: CaptureReportFormat): Promise<string | null>;
    ownedResultsExport: {status(): string};
};
type Mode = 'cancelled' | 'read-failure';

/** Only called by an isolated test main. No renderer IPC or release authority. */
export async function createNativeSelectedMainSession(root: string, readLive: () => Live) {
    const first = readLive();
    const native = first.host as unknown as NativeInternals;
    const initialDestination = native.destination;
    const initialCancel = first.host.cancelOwnedExport;
    let acceptedCancel = 0;
    let request: number | undefined;
    let hold: ReturnType<ReturnType<typeof createNativeExportHold>['arm']> | undefined;
    let mode: Mode | undefined;
    let everArmed = false;
    let completed: Readonly<{requestId: number; mode: Mode}> | undefined;
    function current() {
        const live = readLive();
        assert.equal(live.host, first.host);
        assert.equal(live.owner, first.owner);
        assert.equal(live.profile, first.profile);
        assert.equal(live.frame, first.frame);
        return live;
    }
    function retirement() {
        const live = current();
        const state = observeNativeCapture(live.host);
        assert.ok(state?.services.storeOpen);
        return {owner: live.owner, profile: live.profile, frame: live.frame, id: request ?? 0,
            router: live.router, registry: native.ownedResultsExport.status(),
            ownedReaders: state.owners.reader, ownedWriters: state.owners.export,
            pins: state.owners.pin};
    }
    function idle() {
        const r = retirement();
        const nativeState=observeNativeCapture(current().host);
        assert.ok(nativeState?.services.storeOpen && Object.values(nativeState.owners).every(n=>n===0));
        assert.deepEqual([r.router,r.registry,r.ownedReaders,r.ownedWriters,r.pins],
            ['idle','idle',0,0,0]);
        return r;
    }
    idle();
    const catalogBefore=await witnessNativeCatalog(native.store);
    assert.deepEqual(await witnessNativeCatalog(native.store),catalogBefore);
    const route = await createPrivateFaultDestination(root,first,current,idle);
    idle();
    const destination = async (format: CaptureReportFormat) => {
        const live=current();
        assert.equal(live.router,'active');
        assert.ok(hold && request !== undefined && format === 'json');
        const result = await route.destination(live,request);
        assert.equal(current().router,'active');
        return result;
    };
    const cancel: typeof first.host.cancelOwnedExport = function(this: NativeCaptureHost,owner,id) {
        const live = current();
        assert.equal(this,live.host);
        assert.equal(live.router,'active');
        assert.equal(owner,live.owner);
        assert.equal(id,request);
        assert.equal(mode,'cancelled');
        assert.ok(hold?.held());
        assert.equal(acceptedCancel,0);
        const result=initialCancel.call(this,owner,id);
        acceptedCancel++;
        return result;
    };
    return Object.freeze({
        arm(ids: readonly string[], heldId: string, wanted: Mode) {
            assert.ok(!everArmed && !hold && ids.includes(heldId));
            assert.ok(wanted === 'cancelled' || wanted === 'read-failure');
            assert.equal(native.destination,initialDestination);
            assert.equal(first.host.cancelOwnedExport,initialCancel);
            idle();
            route.arm(ids);
            hold = createNativeExportHold(native.store,heldId).arm(wanted,() => { idle(); });
            everArmed = true;
            mode = wanted;
            native.destination = destination;
            first.host.cancelOwnedExport = cancel;
        },
        observeAdmittedStart(frame: object, owner: object, host: object,
            admitted: {id: number; format: CaptureReportFormat; scope: CaptureReportScope}): undefined {
            const live = current();
            assert.equal(host,live.host);
            assert.equal(live.router,'active');
            assert.ok(hold && mode && request === undefined);
            route.observeRequest({...admitted,frame,owner,profile:live.profile});
            request = admitted.id;
            return undefined;
        },
        readReached() { return hold?.held() ?? false; },
        cancelReached() { return acceptedCancel === 1; },
        release() {
            assert.ok(hold && hold.held() && request !== undefined);
            assert.equal(current().router,'active');
            assert.equal(acceptedCancel,Number(mode === 'cancelled'));
            hold.release();
        },
        async readRetired() {
            assert.ok(completed && !hold && !mode);
            const requireRestored = () => {
                idle();
                assert.equal(native.destination, initialDestination);
                assert.equal(first.host.cancelOwnedExport, initialCancel);
            };
            requireRestored();
            await route.verifyRetiredSentinel();
            assert.deepEqual(await witnessNativeCatalog(native.store),catalogBefore);
            requireRestored();
            return completed;
        },
        async removeRetiredOutput() {
            assert.ok(completed && !hold && !mode);
            idle();
            assert.equal(native.destination,initialDestination);
            assert.equal(first.host.cancelOwnedExport,initialCancel);
            const result=await route.removeRetiredSentinel();
            idle();
            return result;
        },
        async finish() {
            assert.ok(hold && request !== undefined && mode && !completed);
            idle();
            await route.retire();
            assert.deepEqual(await witnessNativeCatalog(native.store),catalogBefore);
            idle();
            hold.finish();
            assert.equal(native.destination,destination);
            assert.equal(first.host.cancelOwnedExport,cancel);
            native.destination = initialDestination;
            first.host.cancelOwnedExport = initialCancel;
            completed = Object.freeze({requestId: request, mode});
            hold = undefined;
            mode = undefined;
        },
    });
}
