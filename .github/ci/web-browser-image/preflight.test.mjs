import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { entries, verifyLayout, verifyProc } from './preflight.mjs';

const status = 'CapEff:\t0\nCapPrm:\t0\nCapAmb:\t0\nNoNewPrivs:\t1\nSeccomp:\t2\n';
const base = '11 10 0:9 / / ro,relatime - overlay overlay rw';
const mount = String.raw`12 11 0:10 / /ms-playwright/with\040space rw - tmpfs tmpfs rw`;
test('real mount field ordering, read-only overlay, and strict privilege controls', () => {
    verifyProc(1000, 1000, status, base);
    for (const args of [
        [0, 0, status, base],
        [1000, 0, status, base],
        [1000, 1000, status + 'NoNewPrivs:\t1\n', base],
        [1000, 1000, status.replace('Seccomp:\t2','Seccomp:\t0'), base],
        [1000, 1000, status.replace('CapPrm:\t0','CapPrm:\t1'), base],
        [1000, 1000, status, base.replace('ro,relatime','rw')],
        [1000, 1000, status, base.replace('ro,relatime','ro,rw')],
        [1000, 1000, status, base + '\n' + mount],
        [1000, 1000, status, base + '\n' + base],
    ]) assert.throws(() => verifyProc(...args));
});
test('real fixture layout accepts only selected executable paths and revisions', () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hub-preflight-')));
    try {
        for (const [name, entry] of entries) {
            const p = path.join(root, name, entry);
            fs.mkdirSync(path.dirname(p), { recursive: true });
            fs.writeFileSync(p, 'inert test fixture', { mode: 0o500 });
        }
        verifyLayout(root);
        fs.mkdirSync(path.join(root, 'firefox-1542'));
        assert.throws(() => verifyLayout(root), /mixed browser revisions/);
        fs.rmdirSync(path.join(root, 'firefox-1542'));
        const webkit = path.join(root, 'webkit-2359', 'pw_run.sh');
        fs.chmodSync(webkit, 0o400);
        assert.throws(() => verifyLayout(root));
        fs.unlinkSync(webkit);
        fs.symlinkSync(path.join(root, 'chromium-1243/chrome-linux64/chrome'), webkit);
        assert.throws(() => verifyLayout(root), /not a regular file/);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
