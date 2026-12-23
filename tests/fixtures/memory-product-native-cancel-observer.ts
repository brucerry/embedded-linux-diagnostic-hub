import assert from 'node:assert/strict';
import { parseNativeCaptureExportRequest } from '../../shared/native-capture-export-request';

type Verdict = 'saved' | 'dismissed' | 'cancelled';
type FrameEvent = { senderFrame?: unknown };
type Router<Event extends FrameEvent> = {
    dispatch(event: Event, request: unknown): Promise<Verdict>;
    state(): 'idle' | 'active' | 'unresolved';
};
export type NativeCancelTrace = Readonly<{
    start: boolean;
    sameCancel: boolean;
    invalid: boolean;
    outcome: 'pending' | Verdict | 'rejected';
}>;

export function observeNativeCancel<Event extends FrameEvent>(
    router: Router<Event>,
    captureId: string,
) {
    assert.equal(router.state(), 'idle');
    const original = router.dispatch;
    let pending: Promise<Verdict> | undefined;
    let id: number | undefined;
    let frame: unknown;
    let sameCancel = false;
    let invalid = false;
    let outcome: NativeCancelTrace['outcome'] = 'pending';
    const dispatch: typeof original = function (this: Router<Event>, event, request) {
        let returned: Promise<Verdict>;
        try {
            // Only the real trusted-frame router has authority to admit either request.
            returned = original.call(this, event, request);
        } catch (error) {
            invalid = true;
            throw error;
        }
        try {
            const parsed = parseNativeCaptureExportRequest(request);
            if (parsed.op === 'start') {
                if (
                    pending ||
                    !event.senderFrame ||
                    parsed.format !== 'json' ||
                    !Array.isArray(parsed.scope.ids) ||
                    parsed.scope.ids.length !== 1 ||
                    parsed.scope.ids[0] !== captureId
                ) {
                    invalid = true;
                } else {
                    pending = returned;
                    id = parsed.id;
                    frame = event.senderFrame;
                    void returned.then(
                        (value) => {
                            outcome = value;
                        },
                        () => {
                            outcome = 'rejected';
                        },
                    );
                }
            } else if (
                !pending ||
                sameCancel ||
                outcome !== 'pending' ||
                parsed.id !== id ||
                event.senderFrame !== frame ||
                pending !== returned
            ) {
                invalid = true;
            } else {
                sameCancel = true;
            }
        } catch {
            invalid = true;
        }
        return returned;
    };
    router.dispatch = dispatch;
    const status = () => ({
        start: pending !== undefined,
        sameCancel,
        invalid: invalid || router.dispatch !== dispatch,
        outcome,
    });
    return {
        status,
        finish() {
            const trace = status();
            assert.ok(trace.start && trace.sameCancel && !trace.invalid);
            assert.equal(trace.outcome, 'cancelled');
            assert.equal(router.state(), 'idle');
            router.dispatch = original;
        },
    };
}

export type NativeCancelState = {
    trace: NativeCancelTrace;
    read: { action: string; entered: boolean; released: boolean } | null;
    activeReads: number;
    saveInvoked: boolean;
    downloads: number;
    route: string;
    exportOwner: string;
    owners: Record<string, number> | undefined;
};
export function assertNativeCancelState(
    state: NativeCancelState,
    phase: 'held' | 'cancel-admitted' | 'read-released' | 'retired',
) {
    assert.ok(!state.trace.invalid && state.trace.start && state.saveInvoked);
    assert.equal(state.downloads, 0);
    assert.equal(state.read?.action, 'hold');
    assert.equal(state.read?.entered, true);
    assert.equal(state.trace.sameCancel, phase !== 'held');
    const owners = state.owners;
    assert.ok(owners);
    for (const key of ['writer', 'reader', 'pin', 'export', 'rpc', 'cleanup']) {
        const value: number = owners[key];
        assert.ok(Number.isSafeInteger(value) && value >= 0);
        if (phase === 'retired') assert.equal(value, 0);
    }
    if (phase === 'retired') {
        assert.equal(state.read?.released, true);
        assert.equal(state.activeReads, 0);
        assert.equal(state.trace.outcome, 'cancelled');
        assert.equal(state.route, 'idle');
        assert.equal(state.exportOwner, 'idle');
    } else {
        assert.equal(state.read?.released, phase === 'read-released');
        assert.equal(state.activeReads, 1);
        assert.equal(state.trace.outcome, 'pending');
        assert.equal(state.route, 'active');
        assert.equal(state.exportOwner, 'active');
        assert.equal(owners.export, 1);
        assert.ok(owners.reader > 0 && owners.pin > 0);
    }
}
