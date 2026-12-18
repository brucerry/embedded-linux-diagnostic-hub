import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { isUnmanagedPortableUpdate } from '../electron/linux-portable-update-refusal.ts';

test('only a plain portable update without metadata may exit early', async () => {
    const home = await mkdtemp(path.join(os.tmpdir(), 'hub-portable-refusal-'));
    try {
        const root = path.join(home, 'apps', 'Legacy');
        const maintenance = path.join(home, 'apps', '.DiagnosticHub-maintenance-test');
        const names = [
            '.diagnostic-hub-installation.json',
            '.diagnostic-hub-release.json',
            '.diagnostic-hub-ownership.json',
        ];
        const uid = process.getuid?.();
        const run = (action = 'update', target = root, owner = uid) =>
            isUnmanagedPortableUpdate(action, home, target, owner, names, maintenance);
        assert.equal(await run(), false);
        await mkdir(path.join(root, 'resources'), { recursive: true, mode: 0o700 });
        for (const file of ['AppRun', 'diagnostic-hub', 'resources/app.asar'])
            await writeFile(path.join(root, file), 'fixture');
        if (uid > 0) assert.equal(await run(), true);
        assert.equal(await run('install'), false);
        assert.equal(await run('update', root, 0), false);
        for (const sidecar of [
            ...names.map((name) => path.join(root, name)),
            maintenance,
            maintenance + '-uninstall',
        ]) {
            await writeFile(sidecar, 'fixture');
            assert.equal(await run(), false);
            await rm(sidecar);
        }
        const alias = path.join(home, 'apps', 'Alias');
        await symlink(root, alias);
        assert.equal(await run('update', alias), false);
    } finally {
        await rm(home, { recursive: true, force: true });
    }
});
