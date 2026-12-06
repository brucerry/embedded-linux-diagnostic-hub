import assert from 'node:assert/strict';
import test from 'node:test';
import {
    runNativeSaveFault,
    type NativeSaveFaultMode,
    type NativeSaveFaultPort,
} from './fixtures/memory-product-native-save-fault';

function fixture(mode: NativeSaveFaultMode, overrides: Partial<NativeSaveFaultPort> = {}) {
    const seen: string[] = [];
    const mark = async (name: string) => {
        seen.push(name);
    };
    const port: NativeSaveFaultPort = {
        invoke: () => mark('invoke'),
        async waitHeld() {
            await mark('held');
            return { entered: true, released: false, joined: false, calls: 1 };
        },
        cancel: () => mark('cancel'),
        verifyHeldFiles: () => mark('held-files'),
        release: () => mark('release'),
        expectResult: () => mark('result'),
        async waitJoined() {
            await mark('joined');
            return {
                state: { entered: true, released: true, joined: true, calls: 1 },
                kernelError: mode === 'enospc' ? 'ENOSPC' : null,
            };
        },
        verifyRetiredFiles: () => mark('retired-files'),
        restore: () => mark('restore'),
        ...overrides,
    };
    return { port, seen };
}
for (const mode of ['cancel', 'enospc'] as const)
    test(
        'native fault lifecycle requires hold, result, retirement and cleanup: ' + mode,
        async () => {
            const { port, seen } = fixture(mode);
            assert.deepEqual(await runNativeSaveFault(mode, port), {
                mode,
                writerJoined: true,
                temporaryAbsent: true,
            });
            assert.deepEqual(seen, [
                'invoke',
                'held',
                'held-files',
                ...(mode === 'cancel' ? ['cancel'] : []),
                'release',
                'result',
                'joined',
                'retired-files',
                'restore',
            ]);
        },
    );
test('a displayed failure cannot establish disk-full without a joined kernel ENOSPC', async () => {
    const { port, seen } = fixture('enospc', {
        async waitJoined() {
            return {
                state: { entered: true, released: true, joined: true, calls: 1 },
                kernelError: null,
            };
        },
    });
    await assert.rejects(runNativeSaveFault('enospc', port));
    assert.equal(seen.at(-1), 'restore');
    assert.ok(!seen.includes('retired-files'));
});
test('unexpected output blocks evidence even when the renderer and writer report cancellation', async () => {
    const { port, seen } = fixture('cancel', {
        async verifyRetiredFiles() {
            throw Error('unexpected file');
        },
    });
    await assert.rejects(runNativeSaveFault('cancel', port), /unexpected file/);
    assert.equal(seen.at(-1), 'restore');
});
test('retains both primary and cleanup errors and never emits a receipt', async () => {
    const { port } = fixture('cancel', {
        async invoke() {
            throw Error('primary');
        },
        async restore() {
            throw Error('cleanup');
        },
    });
    await assert.rejects(
        runNativeSaveFault('cancel', port),
        (e: AggregateError) =>
            e instanceof AggregateError &&
            e.errors.map((x) => x.message).join(',') === 'primary,cleanup',
    );
});
