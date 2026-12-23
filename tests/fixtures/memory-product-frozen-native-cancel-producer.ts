import assert from 'node:assert/strict';
import { types } from 'node:util';
import { expectFrozenSelectedSerialScope } from './memory-product-frozen-native-cancel-source';

type ReadPhase = 'idle' | 'held' | 'released' | 'retired' | 'refused';
type Witness = {
    host: object;
    store: object;
    captureId: string;
    read: ReadPhase;
    writer?: Promise<unknown>;
    token?: object;
    iterator?: object;
    fault?: object;
    afterRelease?: () => void;
    afterHeld?: () => void;
};
const inertToken = (): object => Object.freeze(Object.create(null) as object);

/**
 * Private test diagnostic only. No method opens, closes, starts or cancels an
 * operation; tapped identities stay in this main-realm module.
 */
export function createFrozenCancelProducer() {
    let selected: Witness | undefined;
    // Never allow an observation failure to change the existing product call.
    const observe = (call: (value: Witness) => void): void => {
        const s = selected;
        if (!s || s.read === 'refused') return;
        try {
            call(s);
        } catch {
            s.read = 'refused';
        }
    };
    return {
        bind(input: { host: object; store: object; captureId: string; afterRelease?: () => void; afterHeld?: () => void }) {
            assert.equal(selected, undefined, 'Private producer already bound.');
            const { host, store, captureId, afterRelease, afterHeld } = input;
            assert.ok(
                host &&
                    typeof host === 'object' &&
                    store &&
                    typeof store === 'object' &&
                    host !== store,
            );
            expectFrozenSelectedSerialScope(
                { ids: [captureId], title: 'Selected Serial captures' },
                captureId,
            );
            assert.ok(afterRelease === undefined || typeof afterRelease === 'function');
            assert.ok(afterHeld === undefined || typeof afterHeld === 'function');
            const s: Witness = { host, store, captureId, read: 'idle', afterRelease, afterHeld };
            selected = s;
            return Object.freeze({
                writerMatches(value: unknown): boolean {
                    return s.read !== 'refused' && s.writer !== undefined && s.writer === value;
                },
                readWitness(): { state: ReadPhase; token: object | null } {
                    return {
                        state: s.read,
                        token: s.read === 'refused' ? null : (s.token ?? null),
                    };
                },
            });
        },
        rawWriter(host: object, scope: unknown, writer: unknown): void {
            observe((s) => {
                assert.ok(
                    host === s.host && !s.writer && s.read === 'idle' && types.isPromise(writer),
                );
                expectFrozenSelectedSerialScope(scope, s.captureId);
                s.writer = writer;
            });
        },
        heldRead(store: unknown, captureId: unknown, iterator: unknown, fault: unknown): void {
            observe((s) => {
                assert.ok(
                    store === s.store && captureId === s.captureId && s.writer && s.read === 'idle',
                );
                assert.ok(
                    iterator && typeof iterator === 'object' && fault && typeof fault === 'object',
                );
                assert.ok(iterator !== fault && iterator !== s.store && fault !== s.store);
                s.iterator = iterator;
                s.fault = fault;
                s.token = inertToken();
                s.read = 'held';
                s.afterHeld?.();
            });
        },
        releasedRead(fault: unknown): void {
            observe((s) => {
                assert.ok(s.read === 'held' && s.fault === fault);
                s.read = 'released';
                s.afterRelease?.();
            });
        },
        retiredRead(store: unknown, iterator: unknown): void {
            observe((s) => {
                // Uninstrumented reads outside the designated held lease are
                // not a terminal observation. A6 independently owns exclusivity.
                if (s.iterator === undefined || s.iterator !== iterator) return;
                assert.ok(store === s.store && s.read === 'released');
                s.iterator = undefined;
                s.fault = undefined;
                s.read = 'retired';
            });
        },
    };
}

// Imported only in private in-memory compile output of the two fixed targets.
export const frozenCancelProducer = createFrozenCancelProducer();
