import {
    challengeKind, exactFrozenReadyNonce, phaseChallengeKind, phaseKinds, phaseNames, readyKind,
    type CancelCasePhase,
} from './memory-product-frozen-native-cancel-ready-protocol';

const inactive = Object.freeze({ phase(_name: CancelCasePhase) {}, ready() {}, phaseChallengeActive: () => false });

/** Dormant original-main-only IPC. No inbound operations, external callbacks or quit barrier. */
export function bindFrozenOriginalMainReadyPublisher() {
    const channel = process.channel;
    const send = process.send;
    if (process.type !== 'browser' || process.versions.electron !== '44.5.1' ||
        process.connected !== true || !channel || typeof channel.unref !== 'function' ||
        typeof send !== 'function') return inactive;
    let challenge: string | undefined;
    let blocked = false, published = false, phased = false;
    let next = 0;
    let phaseBeforeChallenge = false;
    process.on('message', (input, handle) => {
        if (blocked || published || challenge || handle !== undefined ||
            process.channel !== channel || process.connected !== true) {
            blocked = true;
            return;
        }
        const phaseChallenge = exactFrozenReadyNonce(input, phaseChallengeKind);
        phased = phaseChallenge !== undefined;
        challenge = phaseChallenge ?? exactFrozenReadyNonce(input, challengeKind);
        if (challenge === undefined || phased && phaseBeforeChallenge) blocked = true;
    });
    // Registration can auto-ref Node's channel; fixture observations must never hold quit.
    channel.unref();
    const live = () => !blocked && !published && challenge !== undefined &&
        process.channel === channel && process.connected === true;
    const emit = (kind: typeof readyKind | typeof phaseKinds[number]) => {
        try {
            // False can be high-water backpressure, not evidence of message loss.
            send.call(process, { kind, nonce: challenge }, (error) => {
                if (error) blocked = true;
            });
        } catch {
            blocked = true;
        }
    };
    return Object.freeze({
        phaseChallengeActive: () => phased && live(),
        phase(name: CancelCasePhase) {
            if (challenge === undefined) { phaseBeforeChallenge = true; return; }
            if (!phased) return;
            if (!live() || phaseNames[next] !== name || next >= phaseKinds.length) {
                blocked = true;
                return;
            }
            emit(phaseKinds[next++]);
        },
        ready() {
            if (!live() || phased && next !== phaseKinds.length) {
                blocked = true;
                return;
            }
            published = true;
            emit(readyKind);
        },
    });
}
