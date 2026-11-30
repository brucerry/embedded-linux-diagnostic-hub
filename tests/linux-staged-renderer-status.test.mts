import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sandboxedLinuxRendererStatus } from './linux-staged-renderer-status.mts';

const nested = 'Pid:\t108\nNStgid:\t108 21 2\nNoNewPrivs:\t1\nSeccomp:\t2\nCapEff:\t0000000000000000\n';
test('bind sandboxed renderer to the observing PID, not an inner PID', () => {
    assert.equal(sandboxedLinuxRendererStatus(nested, 108), true);
    assert.equal(sandboxedLinuxRendererStatus(nested.replace('108 21 2','108'), 108), true);
    assert.equal(sandboxedLinuxRendererStatus(nested, 2), false);
    assert.equal(sandboxedLinuxRendererStatus(nested.replace('108 21 2','9 108'), 108), false);
});
test('reject unsandboxed, ambiguous or malformed Linux proc status', () => {
    for (const input of [
        nested.replace('Seccomp:\t2','Seccomp:\t0'),
        nested.replace('NoNewPrivs:\t1','NoNewPrivs:\t0'),
        nested.replace('0000000000000000','0000000000000001'),
        nested.replace('108 21 2','108 0 2'),
        nested + 'Seccomp:\t2\n',
        nested.replace('Pid:\t108\n',''),
    ]) assert.equal(sandboxedLinuxRendererStatus(input, 108), false);
});
