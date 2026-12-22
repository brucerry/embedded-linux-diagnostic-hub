import { createHash } from 'node:crypto';
type Slot = 'owned' | 'absent' | 'foreign' | 'unknown';
type Phase = 'prepared' | 'move-issued' | 'staged' | 'restore-issued' | 'restored' |
    'unlink-issued' | 'removed';
type State = Readonly<{ phase: Phase; evidence: string }>;
type Port = {
    // The installer must check the live reservation and exact reviewed owner/journal
    // independently on each invocation. No effect is authorized by a receipt alone.
    authority(evidence: string): boolean;
    read(): State | null;
    persist(previous: State | null, next: State): void;
    observe(): Readonly<{ live: Slot; stage: Slot }>;
    move(): void;
    restore(): void;
    unlinkStage(): void;
    sync(): void;
};
const matches = (a: State|null,b: State|null) =>
    a === null || b === null ? a === b : a.phase === b.phase && a.evidence === b.evidence;
export const bindMenuEffect = (reviewedOwner: Buffer, reviewedJournal: Buffer,
    reviewedIntent: Buffer) => {
    const digest = createHash('sha256');
    for (const data of [reviewedOwner, reviewedJournal, reviewedIntent]) {
        if (data.length < 1 || data.length > 8192) throw Error('MENU_EFFECT_EVIDENCE');
        digest.update(String(data.length) + ':').update(data);
    }
    return digest.digest('hex');
};
/** Private transaction prototype: persist issuer before any effect. An issued
 * effect with ambiguous slots is retained, never automatically repeated. */
export function advanceMenuEffect(port: Port, evidence: string,
    request: 'stage' | 'restore' | 'remove'): Phase | 'retain' {
    if (!/^[a-f0-9]{64}$/.test(evidence)) return 'retain';
    try {
        const auth = () => {
            if (!port.authority(evidence)) throw Error('MENU_EFFECT_AUTHORITY');
        };
        auth();
        let current = port.read();
        let removedHere = false;
        if (current && current.evidence !== evidence) return 'retain';
        const stable = (live: Slot, stage: Slot) => {
            auth();
            const a = port.observe(), b = port.observe();
            auth();
            return a.live === live && a.stage === stage && b.live === live && b.stage === stage;
        };
        const save = (phase: Phase) => {
            auth();
            if (!matches(port.read(), current)) throw Error('MENU_EFFECT_CHANGED');
            const next = {phase, evidence};
            port.persist(current, next);
            if (!matches(port.read(), next)) throw Error('MENU_EFFECT_NOT_DURABLE');
            current = next;
        };
        if (!current) {
            if (request !== 'stage' || !stable('owned','absent')) return 'retain';
            save('prepared');
        }
        if (current?.phase === 'prepared' && request === 'stage') {
            if (!stable('owned','absent')) return 'retain';
            save('move-issued');
            if (!stable('owned','absent')) return 'retain';
            port.move(); port.sync();
        }
        if (current?.phase === 'move-issued' && request === 'stage') {
            if (!stable('absent','owned')) return 'retain';
            port.sync(); save('staged'); return 'staged';
        }
        if (current?.phase === 'staged' && request === 'restore') {
            if (!stable('absent','owned')) return 'retain';
            save('restore-issued');
            if (!stable('absent','owned')) return 'retain';
            port.restore(); port.sync();
        }
        if (current?.phase === 'restore-issued' && request === 'restore') {
            if (!stable('owned','absent')) return 'retain';
            port.sync(); save('restored'); return 'restored';
        }
        if (current?.phase === 'staged' && request === 'remove') {
            if (!stable('absent','owned')) return 'retain';
            save('unlink-issued');
            if (!stable('absent','owned')) return 'retain';
            port.unlinkStage(); port.sync(); removedHere = true;
        }
        if (current?.phase === 'unlink-issued' && request === 'remove') {
            // Absence alone after restart is not evidence of an authorized unlink.
            if (!removedHere || !stable('absent','absent')) return 'retain';
            port.sync(); save('removed'); return 'removed';
        }
        return 'retain';
    } catch {
        return 'retain';
    }
}
