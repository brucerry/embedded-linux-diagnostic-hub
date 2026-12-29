import assert from 'node:assert/strict';
import { lstat, readFile, readlink, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

async function processSnapshot(pid) {
    assert.ok(Number.isSafeInteger(pid) && pid > 0);
    const directory = `/proc/${pid}`;
    const value = await readFile(directory + '/stat', 'utf8');
    const end = value.lastIndexOf(') ');
    assert.ok(value.length <= 8192 && value.startsWith(`${pid} (`) && end > 0);
    const fields = value
        .slice(end + 2)
        .trim()
        .split(/\s+/);
    assert.match(fields[0], /^[A-Za-z]$/);
    assert.ok(!['Z', 'X', 'x'].includes(fields[0]), 'Process has exited.');
    assert.match(fields[1], /^[0-9]+$/);
    assert.match(fields[19], /^[1-9][0-9]{0,19}$/);
    return { directory, parent: Number(fields[1]), start: fields[19] };
}

/** Bind the no-FUSE Electron child to the observed, still-live outer executable. */
export async function verifyLinuxAppImageRuntime(
    filename,
    { launcher, main, executable, appDir, appImage },
) {
    assert.equal(await realpath(filename), filename, 'AppImage launch path is aliased.');
    assert.equal(appImage, filename, 'Electron reported a different outer AppImage.');
    assert.equal(executable, path.join(appDir, 'diagnostic-hub'));
    const inner = await processSnapshot(main);
    const outer = await processSnapshot(launcher);
    assert.equal(inner.parent, launcher, 'AppImage runtime has a different kernel parent.');
    const outerFile = await lstat(filename, { bigint: true });
    assert.ok(outerFile.isFile() && outerFile.nlink === 1n);
    const checkExecutables = async () => {
        const launched = await stat(outer.directory + '/exe', { bigint: true });
        const current = await lstat(filename, { bigint: true });
        assert.equal(launched.dev, outerFile.dev, 'AppImage launcher device changed.');
        assert.equal(launched.ino, outerFile.ino, 'AppImage launcher inode differs.');
        assert.equal(current.dev, outerFile.dev, 'Outer AppImage device changed.');
        assert.equal(current.ino, outerFile.ino, 'Outer AppImage inode was replaced.');
        assert.equal(current.ctimeNs, outerFile.ctimeNs, 'Outer AppImage was changed.');
        assert.equal(await readlink(inner.directory + '/exe'), executable);
    };
    await checkExecutables();
    assert.deepEqual(await processSnapshot(main), inner, 'AppImage Electron process changed.');
    assert.deepEqual(await processSnapshot(launcher), outer, 'AppImage launcher identity changed.');
    await checkExecutables();
}
