import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { link, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { observeLinuxAppImagePayload } from '../scripts/lib/linux-appimage-payload.mjs';
import { verifyLinuxAppImageRuntime } from '../scripts/lib/linux-appimage-runtime.mjs';
import { LINUX_ASSET } from '../scripts/lib/release-assets.mjs';

test(
    'AppImage admission binds the single executable to its selected byte identity',
    { skip: process.platform !== 'linux' },
    async (t) => {
        const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'hub-appimage-test-')));
        t.after(() => rm(root, { recursive: true, force: true }));
        const image = path.join(root, LINUX_ASSET);
        const bytes = Buffer.alloc(72);
        bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
        bytes.set([0x41, 0x49, 2], 8);
        bytes.writeUInt16LE(62, 18);
        const selected = {
            version: '0.6.0',
            sourceCommit: 'a'.repeat(40),
            bytes: bytes.length,
            sha256: createHash('sha256').update(bytes).digest('hex'),
        };
        await writeFile(image, bytes, { flag: 'wx' });
        await assert.rejects(
            verifyLinuxAppImageRuntime(image, {
                launcher: process.ppid,
                main: process.pid,
                executable: path.join(root, 'diagnostic-hub'),
                appDir: root,
                appImage: image,
            }),
            /AppImage launcher (device|inode)/,
        );
        const manifest = await observeLinuxAppImagePayload(image, selected);
        assert.equal(manifest.layout, 'linux-appimage');
        assert.equal(manifest.entryPoint, LINUX_ASSET);
        assert.equal(manifest.sourceCommit, selected.sourceCommit);
        assert.deepEqual(manifest.files, [
            { kind: 'file', path: LINUX_ASSET, bytes: selected.bytes, sha256: selected.sha256 },
        ]);
        await assert.rejects(
            observeLinuxAppImagePayload(image, { ...selected, bytes: 73 }),
            /length differs/,
        );
        await assert.rejects(
            observeLinuxAppImagePayload(image, { ...selected, sha256: '0'.repeat(64) }),
            /checksum differs/,
        );
        bytes.writeUInt16LE(183, 18);
        await writeFile(image, bytes);
        await assert.rejects(observeLinuxAppImagePayload(image, selected), /type 2 x86-64/);
        const duplicate = path.join(root, 'other-image');
        await link(image, duplicate);
        await assert.rejects(observeLinuxAppImagePayload(image, selected), /single-link/);
        await rm(image);
        await symlink(duplicate, image);
        await assert.rejects(observeLinuxAppImagePayload(image, selected), /path is aliased/);
    },
);
