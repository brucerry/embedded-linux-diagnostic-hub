/** Diagnostic-only fault injection; never include this module in a distributable. */
import assert from 'node:assert/strict';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { NativeCaptureCatalog } from '../../electron/capture-catalog';
import { NativeCaptureHost } from '../../electron/capture-host';

export async function createNativeCatalogQuitFixture(profile: string) {
    assert.equal(process.platform, 'darwin');
    assert.equal(process.arch, 'arm64');
    const runnerTmp = process.env.RUNNER_TEMP;
    assert.ok(runnerTmp && path.isAbsolute(runnerTmp));
    const runner = await realpath(runnerTmp);
    const root = path.dirname(profile);
    assert.equal(path.dirname(root), runner);
    assert.match(path.basename(root), /^\.hub-catalog-quit-[a-zA-Z0-9]+$/);
    assert.equal(path.basename(profile), 'profile');
    for (const dir of [root, profile]) {
        const stat = await lstat(dir);
        assert.ok(stat.isDirectory() && !stat.isSymbolicLink());
        assert.equal(stat.mode & 0o777, 0o700);
        assert.equal(stat.uid, process.getuid?.());
        assert.equal(await realpath(dir), dir);
    }

    type Subject = { catalog?: NativeCaptureCatalog };
    let target: NativeCaptureCatalog | undefined;
    let original: NativeCaptureCatalog['close'] | undefined;
    let closeCalls = 0;
    return Object.freeze({
        arm(host: NativeCaptureHost) {
            assert.equal(target, undefined);
            target = (host as unknown as { store: Subject }).store.catalog;
            assert.ok(target, 'Expected a real SQLite catalog for the synthetic run.');
            original = target.close;
            target.close = () => {
                closeCalls++;
                throw Error('Fixture-only catalog close refusal.');
            };
        },
        state() {
            assert.ok(target);
            return { closeCalls, catalogRows: target.page(0, 1, 10).length };
        },
        async verifyOwnerRetained() {
            await assert.rejects(
                NativeCaptureHost.open(profile, { profileOwned: true }, async () => null),
                /already open/,
            );
        },
        releaseFixtureHandle() {
            assert.ok(target && original);
            assert.equal(closeCalls, 1);
            original.call(target); // Diagnostic-only teardown after the blocked quit was witnessed.
        },
    });
}
