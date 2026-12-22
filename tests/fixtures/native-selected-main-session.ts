import assert from 'node:assert/strict';
import type { NativeCaptureHost } from '../../electron/capture-host';
import type { CaptureRepository } from '../../shared/capture-store';
import type { CaptureReportFormat, CaptureReportScope } from '../../shared/capture-report';
import { observeNativeCapture } from './memory-product-native-main-state';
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
    let request: number | undefined;
    let hold: ReturnType<ReturnType<typeof createNativeExportHold>['arm']> | undefined;
    let mode: Mode | undefined;
    let everArmed = false;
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
        assert.deepEqual([r.router,r.registry,r.ownedReaders,r.ownedWriters,r.pins],
            ['idle','idle',0,0,0]);
        return r;
    }
    idle();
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
    return Object.freeze({
        arm(ids: readonly string[], heldId: string, wanted: Mode) {
            assert.ok(!everArmed && !hold && ids.includes(heldId));
            assert.ok(wanted === 'cancelled' || wanted === 'read-failure');
            assert.equal(native.destination,initialDestination);
            idle();
            route.arm(ids);
            hold = createNativeExportHold(native.store,heldId).arm(wanted,() => { idle(); });
            everArmed = true;
            mode = wanted;
            native.destination = destination;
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
        release() {
            assert.ok(hold && hold.held() && request !== undefined);
            assert.equal(current().router,'active');
            hold.release();
        },
        async finish() {
            assert.ok(hold && request !== undefined);
            idle();
            await route.retire();
            idle();
            hold.finish();
            assert.equal(native.destination,destination);
            native.destination = initialDestination;
            hold = undefined;
            mode = undefined;
        },
    });
}
