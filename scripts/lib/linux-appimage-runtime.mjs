import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

function processSnapshot(pid) {
    assert.ok(Number.isSafeInteger(pid) && pid > 0);
    const directory = `/proc/${pid}`;
    const value = readFileSync(directory + '/stat', 'utf8');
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
export function verifyLinuxAppImageRuntimeSync(
    filename,
    { launcher, main, executable, appDir, appImage },
) {
    assert.equal(realpathSync(filename), filename, 'AppImage launch path is aliased.');
    assert.equal(appImage, filename, 'Electron reported a different outer AppImage.');
    assert.equal(executable, path.join(appDir, 'diagnostic-hub'));
    const inner = processSnapshot(main);
    const outer = processSnapshot(launcher);
    assert.equal(inner.parent, launcher, 'AppImage runtime has a different kernel parent.');
    const outerFile = lstatSync(filename, { bigint: true });
    assert.ok(outerFile.isFile() && outerFile.nlink === 1n);
    const checkExecutables = () => {
        const launched = statSync(outer.directory + '/exe', { bigint: true });
        const current = lstatSync(filename, { bigint: true });
        assert.equal(launched.dev, outerFile.dev, 'AppImage launcher device changed.');
        assert.equal(launched.ino, outerFile.ino, 'AppImage launcher inode differs.');
        assert.equal(current.dev, outerFile.dev, 'Outer AppImage device changed.');
        assert.equal(current.ino, outerFile.ino, 'Outer AppImage inode was replaced.');
        assert.equal(current.ctimeNs, outerFile.ctimeNs, 'Outer AppImage was changed.');
        assert.equal(readlinkSync(inner.directory + '/exe'), executable);
    };
    checkExecutables();
    assert.deepEqual(processSnapshot(main), inner, 'AppImage Electron process changed.');
    assert.deepEqual(processSnapshot(launcher), outer, 'AppImage launcher identity changed.');
    checkExecutables();
    return outer.parent;
}

export async function verifyLinuxAppImageRuntime(filename, runtime) {
    verifyLinuxAppImageRuntimeSync(filename, runtime);
}
