import assert from 'node:assert/strict';
import { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { EventEmitter, errorMonitor } from 'node:events';
import { types } from 'node:util';
import { observeFrozenDirectChildTerminal } from './memory-product-frozen-native-cancel-external-terminal';
import {
    challengeKind, exactFrozenReadyNonce, phaseChallengeKind, phaseKinds, phaseNames, readyKind,
    type CancelCasePhase,
} from './memory-product-frozen-native-cancel-ready-protocol';

const seen = new WeakSet<ChildProcess>();
type State = 'pending' | 'local-ready-and-terminal-zero-observed' | 'refused';

/**
 * Exact future launcher must call this synchronously on the direct child it
 * just created with dedicated stdio IPC, JSON serialization, and retained
 * original lifetime handlers. No move from arbitrary children/booleans.
 * This only samples local ready plus terminal; it does not admit native proof.
 */
export function bindFrozenDirectChildLocalReady(
    child: ChildProcess, mode: 'terminal-only' | 'stock-cancel-phases' = 'terminal-only',
) {
    assert.ok(mode === 'terminal-only' || mode === 'stock-cancel-phases');
    const phased = mode === 'stock-cancel-phases';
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
    let phaseCount = 0;
    const fail = () => { refused = true; };
    const same = () => child.pid === pid && !child.killed;
    const liveChannel = () => child.channel === channel && child.connected === true;
    const physicallyDisconnected = () => child.channel === null && child.connected === false;
    const consistentPhaseChannel = () => disconnected || closed
        ? physicallyDisconnected() : liveChannel() || ready && physicallyDisconnected();
    Reflect.apply(EventEmitter.prototype.on, child, [errorMonitor, fail]);
    child.on('spawn', () => {
        if (refused || spawned || !same() || child.channel !== channel || child.connected !== true) {
            fail();
            return;
        }
        spawned = sent = true;
        try {
            if (child.send({ kind: phased ? phaseChallengeKind : challengeKind, nonce }, (error) => {
                if (error || committed || closed || !same()) fail();
                else committed = true;
            }) !== true) fail();
        } catch { fail(); }
    });
    child.on('message', (input, handle) => {
        if (refused || !sent || ready || exited || disconnected ||
            handle !== undefined || !same() || child.connected !== true || child.channel !== channel) {
            fail();
            return;
        }
        if (phased && phaseCount < phaseKinds.length) {
            if (exactFrozenReadyNonce(input, phaseKinds[phaseCount]) !== nonce) fail();
            else phaseCount++;
            return;
        }
        if (exactFrozenReadyNonce(input, readyKind) !== nonce) fail();
        else ready = true;
    });
    child.on('disconnect', () => {
        if (!same() || !ready || disconnected || child.channel !== null || child.connected !== false) fail();
        disconnected = true;
    });
    child.on('exit', () => {
        if (!same() || !ready || exited || closed || phased && !consistentPhaseChannel()) fail();
        exited = true;
    });
    child.on('close', () => {
        if (!same() || !spawned || !committed || !ready || !exited ||
            child.channel !== null || child.connected !== false || closed || terminal.state() !== 'terminal-zero-observed') fail();
        closed = true;
    });
    return Object.freeze({
        casePhase(): CancelCasePhase | 'pending' | 'refused' {
            if (refused || terminal.state() === 'refused' || !same() ||
                !consistentPhaseChannel()) {
                fail();
                return 'refused';
            }
            if (!phased || !committed || !phaseCount || ready || exited || closed ||
                child.channel !== channel || child.connected !== true) return 'pending';
            return phaseNames[phaseCount - 1];
        },
        state(): State {
            const result = terminal.state();
            if (!same() || result === 'refused' || phased && !consistentPhaseChannel() ||
                ((disconnected || closed) && (child.channel !== null || child.connected !== false))) fail();
            if (refused) return 'refused';
            return closed && disconnected && result === 'terminal-zero-observed'
                ? 'local-ready-and-terminal-zero-observed' : 'pending';
        },
    });
}
