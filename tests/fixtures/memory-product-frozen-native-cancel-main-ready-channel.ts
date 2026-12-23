import { challengeKind, exactFrozenReadyNonce, readyKind } from './memory-product-frozen-native-cancel-ready-protocol';

/** Dormant private main-only IPC seam; exact compiled launch admission remains separate. */
export function bindFrozenOriginalMainReadyPublisher() {
    const channel = process.channel;
    const send = process.send;
    if (process.type !== 'browser' || process.versions.electron !== '44.5.1' ||
        process.connected !== true || !channel || typeof channel.unref !== 'function' ||
        typeof send !== 'function') return () => {};
    let challenge: string | undefined;
    let blocked = false;
    let published = false;
    process.on('message', (input, handle) => {
        if (blocked || published || challenge || handle !== undefined ||
            process.channel !== channel || process.connected !== true) {
            blocked = true;
            return;
        }
        challenge = exactFrozenReadyNonce(input, challengeKind);
        if (challenge === undefined) blocked = true;
    });
    // Node's listener registration auto-refs its channel. Explicitly unref
    // after registration, so waiting for a challenge cannot hold app quit.
    channel.unref();
    return () => {
        if (blocked || published || challenge === undefined ||
            process.channel !== channel || process.connected !== true) {
            blocked = true;
            return;
        }
        published = true;
        // No retry, wait, acknowledgement, disconnect, close, or quit.
        // Only actual receipt by the parent can supply this observation.
        try {
            send.call(process, { kind: readyKind, nonce: challenge }, (error) => {
                if (error) blocked = true;
            });
        } catch {
            blocked = true;
        }
    };
}
