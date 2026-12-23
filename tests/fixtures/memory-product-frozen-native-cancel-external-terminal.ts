import assert from 'node:assert/strict';
import { ChildProcess } from 'node:child_process';
import { EventEmitter, errorMonitor } from 'node:events';
import { types } from 'node:util';

const seen = new WeakSet<ChildProcess>();
type State = 'pending' | 'terminal-zero-observed' | 'refused';

/**
 * Dormant external-only terminal event observation. No spawning, signaling,
 * waiting wrapper or local readiness claims. A future independently admitted
 * controller must supply the exact process it directly owns from launch and
 * authenticate the separate original-main ready observation to that lifetime.
 */
export function observeFrozenDirectChildTerminal(child: ChildProcess) {
    assert.ok(child && !types.isProxy(child) && Object.getPrototypeOf(child) === ChildProcess.prototype &&
        !seen.has(child));
    const pid = child.pid;
    assert.ok(typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0);
    assert.equal(child.exitCode, null);
    assert.equal(child.signalCode, null);
    assert.equal(child.killed, false);
    seen.add(child);
    let state: State = 'pending';
    let sawExit = false;
    const refuse = () => { state = 'refused'; };
    // Passive monitor observes errors without handling/swallowing them.
    Reflect.apply(EventEmitter.prototype.on, child, [errorMonitor, refuse]);
    child.on('exit', (code, signal) => {
        if (state !== 'pending' || sawExit || child.pid !== pid ||
            code !== 0 || signal !== null || child.exitCode !== 0 ||
            child.signalCode !== null || child.killed) {
            refuse();
            return;
        }
        sawExit = true;
    });
    child.on('close', (code, signal) => {
        if (state !== 'pending' || !sawExit || child.pid !== pid ||
            code !== 0 || signal !== null || child.exitCode !== 0 ||
            child.signalCode !== null || child.killed) {
            refuse();
            return;
        }
        state = 'terminal-zero-observed';
    });
    return Object.freeze({
        state(): State {
            if (child.pid !== pid || child.killed || (state === 'terminal-zero-observed' &&
                (child.exitCode !== 0 || child.signalCode !== null))) refuse();
            return state;
        },
    });
}
