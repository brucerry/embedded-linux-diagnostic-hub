import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
    link,
    mkdir,
    mkdtemp,
    readFile,
    realpath,
    readdir,
    rm,
    stat,
    symlink,
    writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SETUP_OWNER, SETUP_PAYLOAD } from '../electron/installation-maintenance.ts';
import { verifyLinuxManagedAppImageFiles } from '../electron/linux-managed-appimage-startup.ts';
import { LINUX_MANAGED_APPIMAGE_LAUNCHER } from '../electron/linux-setup-ui.ts';
import { prepareLinuxManagedAppImagePayload } from '../scripts/lib/linux-managed-appimage-envelope.ts';
import { observeLinuxAppImagePayload } from '../scripts/lib/linux-appimage-payload.mjs';
import { verifyLinuxAppImageRuntime } from '../scripts/lib/linux-appimage-runtime.mjs';
import { LINUX_ASSET } from '../scripts/lib/release-assets.mjs';
import { INSTALLATION_PRODUCT, type InstallationManifest } from '../shared/installation.ts';

function type2AppImageHeader() {
    const bytes = Buffer.alloc(72);
    bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
    bytes.set([0x41, 0x49, 2], 8);
    bytes.writeUInt16LE(62, 18);
    return bytes;
}

test(
    'AppImage admission binds the single executable to its selected byte identity',
    { skip: process.platform !== 'linux' },
    async (t) => {
        const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'hub-appimage-test-')));
        t.after(() => rm(root, { recursive: true, force: true }));
        const image = path.join(root, LINUX_ASSET);
        const bytes = type2AppImageHeader();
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

test(
    'managed AppImage envelope copies only the verified executable and its donor launcher',
    { skip: process.platform !== 'linux' },
    async (t) => {
        const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'hub-appimage-donor-')));
        t.after(() => rm(root, { recursive: true, force: true }));
        const source = path.join(root, LINUX_ASSET);
        const donor = path.join(root, 'donor');
        const launcherMember = 'app/resources/linux-managed-appimage-launcher.sh';
        const donorLauncher = path.join(donor, launcherMember);
        const destination = path.join(donor, 'managed-appimage');
        const image = type2AppImageHeader();
        const launcher = Buffer.from('#!/bin/bash -p\nexit 0\n');
        const selected = {
            version: '0.6.0',
            sourceCommit: 'a'.repeat(40),
            bytes: image.length,
            sha256: createHash('sha256').update(image).digest('hex'),
        };
        const manifest: InstallationManifest = {
            schemaVersion: 1,
            product: INSTALLATION_PRODUCT,
            platform: 'linux',
            arch: 'x64',
            layout: 'linux-folder',
            version: selected.version,
            sourceCommit: selected.sourceCommit,
            entryPoint: 'app/diagnostic-hub',
            files: [
                {
                    kind: 'file',
                    path: launcherMember,
                    bytes: launcher.length,
                    sha256: createHash('sha256').update(launcher).digest('hex'),
                },
            ],
        };
        await mkdir(path.dirname(donorLauncher), { recursive: true });
        await writeFile(source, image, { flag: 'wx' });
        await writeFile(donorLauncher, Buffer.alloc(launcher.length), { flag: 'wx' });
        await assert.rejects(prepareLinuxManagedAppImagePayload(source, selected, donor, manifest));
        await assert.rejects(stat(destination), { code: 'ENOENT' });

        await writeFile(donorLauncher, launcher);
        await assert.rejects(
            prepareLinuxManagedAppImagePayload(
                source,
                { ...selected, sha256: '0'.repeat(64) },
                donor,
                manifest,
            ),
            /checksum differs/,
        );
        await assert.rejects(stat(destination), { code: 'ENOENT' });

        await prepareLinuxManagedAppImagePayload(source, selected, donor, manifest);
        assert.deepEqual(
            (await readdir(destination)).sort(),
            [LINUX_ASSET, LINUX_MANAGED_APPIMAGE_LAUNCHER, SETUP_PAYLOAD].sort(),
        );
        for (const [name, expected] of [
            [LINUX_ASSET, image],
            [LINUX_MANAGED_APPIMAGE_LAUNCHER, launcher],
        ] as const) {
            const file = path.join(destination, name);
            assert.equal((await stat(file)).mode & 0o777, 0o700);
            assert.deepEqual(await readFile(file), expected);
        }
        const payload = JSON.parse(await readFile(path.join(destination, SETUP_PAYLOAD), 'utf8'));
        assert.equal(payload.layout, 'linux-appimage');
        assert.equal(payload.sourceCommit, selected.sourceCommit);
        assert.deepEqual(payload.files, [
            { kind: 'file', path: LINUX_ASSET, bytes: selected.bytes, sha256: selected.sha256 },
            { ...manifest.files[0], path: LINUX_MANAGED_APPIMAGE_LAUNCHER },
        ]);
        const ownership = path.join(destination, SETUP_OWNER);
        const owner = {
            schemaVersion: 1,
            product: INSTALLATION_PRODUCT,
            root: path.join(root, 'active-installation'),
            installationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        };
        await writeFile(ownership, JSON.stringify(owner), { mode: 0o600 });
        assert.throws(
            () => verifyLinuxManagedAppImageFiles(destination, payload, owner.installationId),
            /outside its active installation/,
        );
        await writeFile(ownership, JSON.stringify({ ...owner, root: destination }));
        verifyLinuxManagedAppImageFiles(destination, payload, owner.installationId);
    },
);
