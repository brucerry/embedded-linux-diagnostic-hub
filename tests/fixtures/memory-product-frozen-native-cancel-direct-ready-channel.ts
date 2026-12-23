import assert from 'node:assert/strict';
import { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { EventEmitter, errorMonitor } from 'node:events';
import { types } from 'node:util';
import { observeFrozenDirectChildTerminal } from './memory-product-frozen-native-cancel-external-terminal';
import { challengeKind, exactFrozenReadyNonce, readyKind } from './memory-product-frozen-native-cancel-ready-protocol';

const seen = new WeakSet<ChildProcess>();
type State = 'pending' | 'local-ready-and-terminal-zero-observed' | 'refused';

/**
 * Exact future launcher must call this synchronously on the direct child it
 * just created with dedicated stdio IPC, JSON serialization, and retained
 * original lifetime handlers. No move from arbitrary children/booleans.
 * This only samples local ready plus terminal; it does not admit native proof.
 */
export function bindFrozenDirectChildLocalReady(child: ChildProcess) {
    assert.ok(child && !types.isProxy(child) &&
        Object.getPrototypeOf(child) === ChildProcess.prototype && !seen.has(child));
    const channel = child.channel, pid = child.pid;
    assert.ok(channel && child.connected === true && Number.isSafeInteger(pid) && pid! > 0);
    const terminal = observeFrozenDirectChildTerminal(child);
    seen.add(child);
    const nonce = randomBytes(32).toString('hex');
    let spawned = false, sent = false, committed = false;
    let ready = false, exited = false, disconnected = false, closed = false;
    let refused = false;
    const fail = () => { refused = true; };
    const same = () => child.pid === pid && !child.killed;
    Reflect.apply(EventEmitter.prototype.on, child, [errorMonitor, fail]);
    child.on('spawn', () => {
        if (refused || spawned || !same() || child.channel !== channel || child.connected !== true) {
            fail();
            return;
        }
        spawned = sent = true;
        try {
            if (child.send({ kind: challengeKind, nonce }, (error) => {
                if (error || committed || closed || !same()) fail();
                else committed = true;
            }) !== true) fail();
        } catch { fail(); }
    });
    child.on('message', (input, handle) => {
        if (refused || !sent || ready || exited || disconnected ||
            handle !== undefined || !same() || child.connected !== true || child.channel !== channel ||
            exactFrozenReadyNonce(input, readyKind) !== nonce) {
            fail();
            return;
        }
        ready = true;
    });
    child.on('disconnect', () => {
        if (!same() || !ready || disconnected || child.channel !== null || child.connected !== false) fail();
        disconnected = true;
    });
    child.on('exit', () => {
        if (!same() || !ready || exited || closed) fail();
        exited = true;
    });
    child.on('close', () => {
        if (!same() || !spawned || !committed || !ready || !exited ||
            child.channel !== null || child.connected !== false || closed || terminal.state() !== 'terminal-zero-observed') fail();
        closed = true;
    });
    return Object.freeze({
        state(): State {
            const result = terminal.state();
            if (!same() || result === 'refused' ||
                ((disconnected || closed) && (child.channel !== null || child.connected !== false))) fail();
            if (refused) return 'refused';
            return closed && disconnected && result === 'terminal-zero-observed'
                ? 'local-ready-and-terminal-zero-observed' : 'pending';
        },
    });
}
