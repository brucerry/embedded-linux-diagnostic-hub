import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { bindAggregateScope } from './fixtures/memory-product-aggregate-scope';
import { labelOwnedDescendants, ProcessSampler } from './fixtures/memory-resource-processes';

test(
    'distinct owned executables cannot share a memory role; root-namespaced rows retain identity',
    {
        skip: process.platform !== 'linux',
    },
    async () => {
        const a = spawn(process.execPath, ['-e', 'setTimeout(()=>{},10000)']);
        const b = spawn('/bin/sleep', ['10']);
        const aExit = once(a, 'exit'),
            bExit = once(b, 'exit');
        try {
            assert.ok(a.pid && b.pid);
            const sampler = new ProcessSampler([a.pid, b.pid]);
            const rows = (await sampler.sample())
                .filter((row) => row.pid === a.pid || row.pid === b.pid)
                .map((row) => ({ ...row, role: 'owned-descendant' }));
            assert.equal(rows.length, 2);
            assert.ok(rows.every((row) => row.state === 'running'));
            await assert.rejects(bindAggregateScope(rows, {}), /heterogeneous executables/);
            const electron = labelOwnedDescendants([rows[0]], 'desktop-electron');
            const gateway = labelOwnedDescendants([rows[1]], 'gateway-node');
            assert.deepEqual(electron[0], {
                ...rows[0],
                role: 'desktop-electron-owned-descendant',
            });
            assert.deepEqual(gateway[0], { ...rows[1], role: 'gateway-node-owned-descendant' });
            const bound = await bindAggregateScope([...electron, ...gateway], {});
            assert.deepEqual(bound.roles, [
                'desktop-electron-owned-descendant',
                'gateway-node-owned-descendant',
            ]);
            assert.notEqual(
                bound.runtimeIdentity[bound.roles[0]].executableSHA256,
                bound.runtimeIdentity[bound.roles[1]].executableSHA256,
            );
            // Accuracy stays strict within each root role.
            await assert.rejects(
                bindAggregateScope(labelOwnedDescendants(rows, 'desktop-electron'), {}),
                /heterogeneous executables/,
            );
        } finally {
            a.kill();
            b.kill();
            await Promise.all([aExit, bExit]);
        }
    },
);
