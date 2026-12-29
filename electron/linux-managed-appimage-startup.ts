import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { physicalFS as fs } from './physical-fs.ts';
import { verifyLinuxAppImageRuntimeSync } from '../scripts/lib/linux-appimage-runtime.mjs';
import {
    acquireLinuxManagedAppImageReservation,
    type LinuxManagedAppImageReservation,
} from './linux-managed-appimage-reservation.ts';
import { readSetupMetadataBytesSync, SETUP_OWNER } from './installation-maintenance.ts';
import { LINUX_MANAGED_APPIMAGE_LAUNCHER } from './linux-setup-ui.ts';
import { validateLinuxPayloadManifest } from './linux-transaction-model.ts';
import { INSTALLATION_PRODUCT, type InstallationManifest } from '../shared/installation.ts';

export function verifyLinuxManagedAppImageLauncher(
    outer: string,
    executable: string,
    environment: NodeJS.ProcessEnv,
    reservation?: LinuxManagedAppImageReservation,
) {
    const { APPDIR: appDir, DIAGNOSTIC_HUB_MANAGED_APPIMAGE_SCRATCH: scratch } = environment;
    if (
        process.platform !== 'linux' ||
        !scratch ||
        !appDir ||
        !/^\/tmp\/dh-ai\.[A-Za-z0-9]{8}$/.test(scratch) ||
        path.posix.dirname(appDir) !== scratch ||
        !/^appimage_extracted_[a-f0-9]{32}$/.test(path.posix.basename(appDir)) ||
        process.argv.includes('--no-sandbox')
    )
        throw Error('Managed AppImage startup is not qualified without its installed launcher.');
    for (const directory of [scratch, appDir]) {
        const stat = fs.lstatSync(directory);
        assert.ok(
            stat.isDirectory() && stat.uid === process.getuid?.() && (stat.mode & 0o077) === 0,
        );
        assert.equal(fs.realpathSync(directory), directory);
    }
    const root = path.posix.dirname(outer);
    const lease = reservation ?? acquireLinuxManagedAppImageReservation(root);
    if (!lease) throw Error('Managed AppImage installation is busy.');
    try {
        lease.assertHeld(root);
        // Check the running inodes while maintenance is excluded, including a same-version repair.
        const guardian = verifyLinuxAppImageRuntimeSync(outer, {
            launcher: process.ppid,
            main: process.pid,
            executable,
            appDir,
            appImage: environment.APPIMAGE,
        });
        const launcher = path.posix.join(root, LINUX_MANAGED_APPIMAGE_LAUNCHER);
        const active = fs.lstatSync(launcher, { bigint: true });
        assert.ok(
            active.isFile() && active.nlink === 1n && active.uid === BigInt(process.getuid!()),
        );
        const directory = `/proc/${guardian}/fd`;
        const descriptors = fs.readdirSync(directory);
        assert.ok(descriptors.length <= 1024, 'Managed AppImage launcher has too many open files.');
        assert.ok(
            descriptors.some((fd) => {
                const entry = directory + '/' + fd;
                try {
                    if (fs.readlinkSync(entry) !== launcher) return false;
                    const stat = fs.statSync(entry, { bigint: true });
                    return stat.ino === active.ino && stat.dev === active.dev;
                } catch (error) {
                    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
                    throw error;
                }
            }),
            'Managed AppImage was not started by its installed launcher.',
        );
        lease.assertHeld();
        return lease;
    } catch (error) {
        if (reservation) throw error;
        try {
            lease.release();
        } catch (releaseError) {
            throw new AggregateError([error, releaseError], 'Managed AppImage startup refused.');
        }
        throw error;
    }
}

/** Hash the selected physical installed files before creating the dedicated profile. */
export function verifyLinuxManagedAppImageFiles(
    root: string,
    input: InstallationManifest,
    installationId: string,
) {
    const manifest = validateLinuxPayloadManifest(input);
    assert.equal(manifest.layout, 'linux-appimage');
    const metadata = path.join(root, SETUP_OWNER);
    const owner = JSON.parse(
        readSetupMetadataBytesSync(
            metadata,
            16384,
            fs,
            fs.lstatSync(metadata, { bigint: true }),
        ).toString('utf8'),
    );
    if (
        owner?.schemaVersion !== 1 ||
        owner.product !== INSTALLATION_PRODUCT ||
        owner.root !== root ||
        owner.installationId !== installationId
    )
        throw Error('Managed AppImage is outside its active installation.');
    for (const file of manifest.files) {
        assert.equal(file.kind, 'file');
        const filename = path.posix.join(root, file.path);
        const fd = fs.openSync(
            filename,
            fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
        );
        try {
            const before = fs.fstatSync(fd, { bigint: true });
            assert.ok(
                before.isFile() &&
                    before.nlink === 1n &&
                    before.size === BigInt(file.bytes) &&
                    before.uid === BigInt(process.getuid!()) &&
                    (before.mode & 0o7022n) === 0n,
            );
            assert.equal(fs.realpathSync(`/proc/self/fd/${fd}`), filename);
            const digest = createHash('sha256');
            const buffer = Buffer.alloc(65536);
            let offset = 0;
            while (offset < file.bytes) {
                const read = fs.readSync(
                    fd,
                    buffer,
                    0,
                    Math.min(buffer.length, file.bytes - offset),
                    offset,
                );
                assert.ok(read > 0, 'Managed AppImage file was truncated.');
                digest.update(buffer.subarray(0, read));
                offset += read;
            }
            assert.equal(
                digest.digest('hex'),
                file.sha256,
                'Managed AppImage integrity check failed.',
            );
            const after = fs.fstatSync(fd, { bigint: true });
            const current = fs.lstatSync(filename, { bigint: true });
            for (const stat of [after, current]) {
                for (const field of [
                    'dev',
                    'ino',
                    'uid',
                    'mode',
                    'nlink',
                    'size',
                    'mtimeNs',
                    'ctimeNs',
                ] as const)
                    assert.equal(
                        stat[field],
                        before[field],
                        'Managed AppImage file identity changed.',
                    );
            }
        } finally {
            fs.closeSync(fd);
        }
    }
}
