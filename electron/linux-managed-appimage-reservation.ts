import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import type { BigIntStats } from 'node:fs';
import path from 'node:path';
import { physicalFS as fs } from './physical-fs';

const FLOCK = '/usr/bin/flock';
const BUSY = 75;
const FLOCK_TIMEOUT_MS = 5000;

export interface LinuxManagedAppImageReservation {
    /** Recheck the original directory and lock inode before any guarded operation. */
    assertHeld(expectedRoot?: string): void;
    /** Close only this owner's descriptors. The permanent lock inode remains in place. */
    release(): void;
}

function sameInode(left: BigIntStats, right: BigIntStats) {
    return (
        left.dev === right.dev &&
        left.ino === right.ino &&
        left.uid === right.uid &&
        left.mode === right.mode
    );
}

function ownedDirectory(info: BigIntStats, uid: bigint) {
    return info.isDirectory() && info.ino > 0n && info.uid === uid && (info.mode & 0o7022n) === 0n;
}

function privateLockFile(info: BigIntStats, uid: bigint) {
    return (
        info.isFile() &&
        info.ino > 0n &&
        info.uid === uid &&
        info.nlink === 1n &&
        (info.mode & 0o7777n) === 0o600n &&
        info.size === 0n
    );
}

/** A managed launch or a writer uses the same exclusive inode, outside the replaceable root.
 * util-linux flock locks the shared open file description on inherited fd 3. Its exit leaves
 * our descriptor locked across network namespaces. Every participant must keep the inode in place.
 */
export function acquireLinuxManagedAppImageReservation(
    root: string,
): LinuxManagedAppImageReservation | null {
    const uidNumber = process.getuid?.();
    if (
        process.platform !== 'linux' ||
        uidNumber === undefined ||
        uidNumber <= 0 ||
        process.geteuid?.() !== uidNumber
    )
        throw Error('LINUX_APPIMAGE_RESERVATION_HOST');
    if (
        typeof root !== 'string' ||
        !root.startsWith('/') ||
        root === '/' ||
        root.endsWith('/') ||
        root.length > 4096 ||
        path.posix.normalize(root) !== root ||
        /[\\\x00-\x1f\x7f]/.test(root)
    )
        throw Error('LINUX_APPIMAGE_RESERVATION_PATH');

    const uid = BigInt(uidNumber);
    const parent = path.posix.dirname(root);
    const name =
        '.DiagnosticHub-appimage-' +
        createHash('sha256').update(`${uidNumber}\0${root}`).digest('hex') +
        '.lock';
    const { O_CREAT, O_DIRECTORY, O_EXCL, O_NOFOLLOW, O_NONBLOCK, O_RDONLY, O_RDWR } = fs.constants;
    let directoryFd: number | undefined;
    let lockFd: number | undefined;
    let retired = false;
    let lost = false;

    function closeOwned() {
        const descriptors = [lockFd, directoryFd];
        lockFd = undefined;
        directoryFd = undefined;
        const failures: unknown[] = [];
        for (const fd of descriptors) {
            if (fd === undefined) continue;
            try {
                fs.closeSync(fd);
            } catch (error) {
                failures.push(error);
            }
        }
        // A failed close is not a reason to retry a possibly recycled descriptor.
        if (failures.length) throw new AggregateError(failures, 'LINUX_APPIMAGE_RESERVATION_CLOSE');
    }

    try {
        const before = fs.lstatSync(parent, { bigint: true });
        if (!ownedDirectory(before, uid) || fs.realpathSync(parent) !== parent)
            throw Error('LINUX_APPIMAGE_RESERVATION_PARENT');
        const openedParent = (directoryFd = fs.openSync(
            parent,
            O_RDONLY | O_DIRECTORY | O_NOFOLLOW,
        ));
        const anchored = `/proc/self/fd/${openedParent}`;
        const checkParent = () => {
            if (
                !sameInode(before, fs.fstatSync(openedParent, { bigint: true })) ||
                !sameInode(before, fs.lstatSync(parent, { bigint: true })) ||
                fs.realpathSync(parent) !== parent ||
                fs.realpathSync(anchored) !== parent
            )
                throw Error('LINUX_APPIMAGE_RESERVATION_PARENT_CHANGED');
        };
        checkParent();
        const existingRoot = fs.lstatSync(`${anchored}/${path.posix.basename(root)}`, {
            bigint: true,
            throwIfNoEntry: false,
        });
        if (existingRoot && !ownedDirectory(existingRoot, uid))
            throw Error('LINUX_APPIMAGE_RESERVATION_ROOT');

        const file = `${anchored}/${name}`;
        const lockFlags = O_RDWR | O_NONBLOCK | O_NOFOLLOW;
        let existing = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
        if (!existing) {
            try {
                lockFd = fs.openSync(file, lockFlags | O_CREAT | O_EXCL, 0o600);
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
                // Another participant created the shared inode. Open exactly what it left in place.
                existing = fs.lstatSync(file, { bigint: true });
            }
        }
        if (existing) {
            if (!privateLockFile(existing, uid))
                throw Error('LINUX_APPIMAGE_RESERVATION_FILE_CHANGED');
            lockFd = fs.openSync(file, lockFlags);
        }
        const openedLock = lockFd;
        if (openedLock === undefined) throw Error('LINUX_APPIMAGE_RESERVATION_FILE');
        const lock = fs.fstatSync(openedLock, { bigint: true });
        if (existing && (!sameInode(existing, lock) || existing.ctimeNs !== lock.ctimeNs))
            throw Error('LINUX_APPIMAGE_RESERVATION_FILE_CHANGED');
        const checkBinding = () => {
            checkParent();
            const held = fs.fstatSync(openedLock, { bigint: true });
            const selected = fs.lstatSync(file, { bigint: true });
            if (
                !privateLockFile(held, uid) ||
                !privateLockFile(selected, uid) ||
                !sameInode(lock, held) ||
                !sameInode(lock, selected) ||
                lock.ctimeNs !== held.ctimeNs ||
                lock.ctimeNs !== selected.ctimeNs
            )
                throw Error('LINUX_APPIMAGE_RESERVATION_FILE_CHANGED');
        };
        checkBinding();
        const result = spawnSync(
            FLOCK,
            ['--exclusive', '--nonblock', '--conflict-exit-code', `${BUSY}`, '3'],
            {
                shell: false,
                stdio: ['ignore', 'ignore', 'ignore', openedLock],
                env: { LANG: 'C', LC_ALL: 'C' },
                timeout: FLOCK_TIMEOUT_MS,
            },
        );
        if (result.error || result.signal || (result.status !== 0 && result.status !== BUSY))
            throw Error('LINUX_APPIMAGE_RESERVATION_FLOCK', { cause: result.error });
        checkBinding();
        if (result.status === BUSY) {
            closeOwned();
            return null;
        }
        return Object.freeze({
            assertHeld(expectedRoot = root) {
                if (retired || lost) throw Error('LINUX_APPIMAGE_RESERVATION_LOST');
                if (expectedRoot !== root) throw Error('LINUX_APPIMAGE_RESERVATION_ROOT_CHANGED');
                try {
                    checkBinding();
                } catch (error) {
                    lost = true;
                    throw error;
                }
            },
            release() {
                if (retired) throw Error('LINUX_APPIMAGE_RESERVATION_RETIRED');
                retired = true;
                closeOwned();
            },
        });
    } catch (error) {
        try {
            closeOwned();
        } catch (closeError) {
            throw new AggregateError([error, closeError], 'LINUX_APPIMAGE_RESERVATION_FAILED');
        }
        throw error;
    }
}
