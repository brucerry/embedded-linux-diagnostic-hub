import assert from 'node:assert/strict';

export type NativeSaveFaultMode = 'cancel' | 'enospc';
export interface NativeSaveFaultWitness {
    entered: boolean;
    released: boolean;
    joined: boolean;
    calls: number;
}
export interface NativeSaveFaultPort {
    invoke(): Promise<void>;
    waitHeld(): Promise<NativeSaveFaultWitness>;
    cancel(): Promise<void>;
    verifyHeldFiles(): Promise<void>;
    release(): Promise<void>;
    expectResult(): Promise<void>;
    waitJoined(): Promise<{ state: NativeSaveFaultWitness; kernelError: unknown }>;
    verifyRetiredFiles(): Promise<void>;
    restore(): Promise<void>;
}

/** No coverage is returned before both the real writer and test hooks retire. */
export async function runNativeSaveFault(mode: NativeSaveFaultMode, port: NativeSaveFaultPort) {
    try {
        await port.invoke();
        const held = { entered: true, released: false, joined: false, calls: 1 };
        assert.deepEqual(await port.waitHeld(), held);
        await port.verifyHeldFiles();
        if (mode === 'cancel') await port.cancel();
        await port.release();
        await port.expectResult();
        assert.deepEqual(await port.waitJoined(), {
            state: { ...held, released: true, joined: true },
            kernelError: mode === 'enospc' ? 'ENOSPC' : null,
        });
        await port.verifyRetiredFiles();
    } catch (error) {
        try {
            await port.restore();
        } catch (cleanup) {
            throw new AggregateError([error, cleanup], 'Native Save fault and cleanup failed.');
        }
        throw error;
    }
    await port.restore();
    return { mode, writerJoined: true as const, temporaryAbsent: true as const };
}
