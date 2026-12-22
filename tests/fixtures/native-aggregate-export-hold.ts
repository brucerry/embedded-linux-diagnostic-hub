/** Private fault controller bound to a single synthetic capture and repository. */
import assert from 'node:assert/strict';
import type { CaptureRepository } from '../../shared/capture-store';
type Mode = 'cancelled' | 'read-failure';

export function createNativeExportHold(repo: CaptureRepository, captureID: string) {
    let active: object | undefined;
    const original = repo.read;
    return {
        arm(mode: Mode, assertIdle: () => void) {
            assert.equal(active, undefined, 'Prior read hold was not retired.');
            assertIdle();
            assert.equal(repo.read, original);
            const lease = {};
            active = lease;
            let state: 'armed' | 'held' | 'released' | 'terminal' = 'armed';
            let wake: (() => void) | undefined;
            let timer: NodeJS.Timeout | undefined;
            let failure: Error | undefined;
            let observed = false;
            const wrapped: CaptureRepository['read'] = async function* (id) {
                if (id !== captureID) {
                    yield* original.call(repo, id);
                    return;
                }
                assert.equal(active, lease);
                assert.equal(state, 'armed', 'Expected exactly one synthetic held reader.');
                try {
                    for await (const row of original.call(repo,id)) {
                        if (!observed) {
                            observed = true;
                            state = 'held';
                            try {
                                await new Promise<void>(resolve => {
                                    wake = resolve;
                                    timer = setTimeout(() => {
                                        failure = Error('Private fixture hold expired.');
                                        resolve();
                                    }, 12000);
                                });
                            } finally {
                                if (timer) clearTimeout(timer);
                                wake = undefined;
                            }
                            if (failure) throw failure;
                            assert.equal(state, 'released');
                            if (mode === 'read-failure') throw Error('Controlled diagnostic read failure.');
                        }
                        yield row;
                    }
                    assert.ok(observed);
                } finally { state = 'terminal'; }
            };
            repo.read = wrapped;
            function release() {
                assert.equal(active, lease, 'Stale read-hold lease.');
                assert.equal(state,'held');
                assert.ok(wake && !failure);
                state = 'released';
                wake();
            }
            return Object.freeze({
                held: () => active === lease && state === 'held' && !failure,
                release,
                finish() {
                    assert.equal(active,lease,'Stale read-hold lease.');
                    assert.ok(state === 'armed' || state === 'terminal', 'Live held read must join before cleanup.');
                    assertIdle();
                    assert.equal(repo.read, wrapped);
                    repo.read = original;
                    active = undefined;
                },
            });
        },
    };
}
