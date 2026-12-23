import { types } from 'node:util';

export const challengeKind = 'hub:frozen-cancel:challenge:v1' as const;
export const readyKind = 'hub:frozen-cancel:local-ready:v1' as const;
export const phaseChallengeKind = 'hub:frozen-cancel:phase-challenge:v1' as const;
export const phaseNames = Object.freeze(['prepared', 'save-dialog-pending', 'held', 'retired'] as const);
export const phaseKinds = Object.freeze([
    'hub:frozen-cancel:prepared:v1', 'hub:frozen-cancel:save-dialog-pending:v1',
    'hub:frozen-cancel:held:v1', 'hub:frozen-cancel:retired:v1',
] as const);
export type CancelCasePhase = typeof phaseNames[number];
type Kind = typeof challengeKind | typeof readyKind | typeof phaseChallengeKind | typeof phaseKinds[number];

export function exactFrozenReadyNonce(input: unknown, kind: Kind): string | undefined {
    if (!input || typeof input !== 'object' || types.isProxy(input) ||
        Object.getPrototypeOf(input) !== Object.prototype) return;
    const fields = Object.getOwnPropertyDescriptors(input);
    if (Reflect.ownKeys(fields).length !== 2 ||
        !Object.hasOwn(fields, 'kind') || !Object.hasOwn(fields, 'nonce') ||
        !Object.hasOwn(fields.kind, 'value') || !Object.hasOwn(fields.nonce, 'value') ||
        fields.kind.value !== kind) return;
    const nonce = fields.nonce.value;
    return typeof nonce === 'string' && /^[a-f0-9]{64}$/.test(nonce) ? nonce : undefined;
}
