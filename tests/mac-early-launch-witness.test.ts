import a from 'node:assert/strict';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { macEarlyLaunchWitness as start } from '../electron/mac-early-launch-witness';

test('bounded markers require owned canonical path and preserve launch order', () => {
    a.notEqual(process.getuid?.(), 0);
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'hub-mac-witness-test-')));
    const nonces = [1, 2, 3, 4, 5].map((n) => String(n).repeat(32));
    const dirs = nonces.map((n) => join(root, 'hub-mac-startup-' + n));
    const [ok, existing, loose, symlink, outOfOrder] = dirs;
    const arg = (dir: string) => '--hub-mac-startup-witness=' + dir;
    const file = (dir: string) => join(dir, 'startup.ndjson');
    try {
        for (const dir of [ok, existing, loose, outOfOrder]) mkdirSync(dir, { mode: 0o700 });
        chmodSync(loose, 0o755);
        symlinkSync(ok, symlink);
        for (const [os, pkg, args] of [
            ['linux', true, [arg(ok)]], ['darwin', false, [arg(ok)]], ['darwin', true, []],
            ['darwin', true, [arg(ok), arg(ok)]], ['darwin', true, [arg(ok), '--type=renderer']],
            ['darwin', true, [arg(ok), '--diagnostic-hub-setup-worker']],
            ['darwin', true, [arg(symlink)]], ['darwin', true, [arg(loose)]],
        ] as const) a.equal(start(os, pkg, args), undefined);
        a.equal(existsSync(file(ok)), false);
        a.equal(existsSync(file(loose)), false);
        writeFileSync(file(existing), 'foreign\n', {mode:0o600});
        a.equal(start('darwin', true, [arg(existing)]), undefined);
        a.equal(readFileSync(file(existing), 'utf8'), 'foreign\n');
        const on = start('darwin', true, [arg(ok)]);
        a.ok(on);
        const names = [
            'module-body', 'selection-entry', 'selection-returned', 'profile-lock-owned',
            'ready-handler-registered', 'ready-callback', 'window-construction-entry',
            'window-constructed', 'load-url-entry', 'load-url-resolved',
        ] as const;
        for (const stage of names) on(stage);
        on('module-body');
        const rows = readFileSync(file(ok), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line));
        a.deepEqual(rows, names.map((stage, seq) => ({schema:1,run:nonces[0],pid:process.pid,seq,stage})));
        a.equal(lstatSync(file(ok)).mode & 0o777, 0o600);
        const bad = start('darwin', true, [arg(outOfOrder)]);
        a.ok(bad);
        bad('module-body');
        bad('ready-callback');
        bad('selection-entry');
        a.equal(readFileSync(file(outOfOrder), 'utf8').split('\n').filter(Boolean).length, 1);
    } finally {
        rmSync(root, {recursive:true, force:true});
    }
});
