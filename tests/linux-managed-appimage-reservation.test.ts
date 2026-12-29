import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
    chmodSync,
    existsSync,
    linkSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    realpathSync,
    renameSync,
    rmSync,
    statSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { acquireLinuxManagedAppImageReservation } from '../electron/linux-managed-appimage-reservation.ts';

const supported = process.platform === 'linux' && (process.getuid?.() ?? 0) > 0;
const options = { skip: !supported, timeout: 15000 };

function workspace(t: { after(callback: () => void): void }) {
    const parent = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'hub-appimage-reservation-')));
    t.after(() => rmSync(parent, { recursive: true, force: true }));
    return { parent, root: path.join(parent, 'Diagnostic Hub') };
}

function lockPath(parent: string) {
    const files = readdirSync(parent).filter((name) => name.endsWith('.lock'));
    assert.equal(files.length, 1);
    return path.join(parent, files[0]);
}

function startOwner(root: string) {
    const moduleUrl = new URL('../electron/linux-managed-appimage-reservation.ts', import.meta.url);
    const code = `
        import { acquireLinuxManagedAppImageReservation } from ${JSON.stringify(moduleUrl.href)};
        const lease = acquireLinuxManagedAppImageReservation(process.argv[1]);
        if (lease === null) {
            process.send('busy', () => process.disconnect());
        } else {
            lease.assertHeld();
            process.on('message', (value) => {
                if (value !== 'release') throw Error('unexpected command');
                lease.release();
                process.disconnect();
            });
            process.send('held');
        }
    `;
    const child = spawn(
        process.execPath,
        ['--import', 'tsx', '--input-type=module', '--eval', code, root],
        { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] },
    );
    const closed = once(child, 'close');
    const ready = Promise.race([
        once(child, 'message').then(([message]) => message),
        closed.then(() => {
            throw Error('reservation owner closed before reporting its result');
        }),
    ]);
    return { child, closed, ready };
}

async function stopOwner(owner: ReturnType<typeof startOwner>) {
    if (owner.child.exitCode === null && owner.child.signalCode === null) owner.child.kill();
    await owner.closed;
}

test(
    'one kernel lock excludes independent launch and maintenance processes in either order',
    options,
    async (t) => {
        const { parent, root } = workspace(t);
        // Installation may reserve the canonical destination while it is still absent.
        const maintenance = acquireLinuxManagedAppImageReservation(root);
        assert.ok(maintenance);
        const lock = lockPath(parent);
        try {
            maintenance.assertHeld(root);
            assert.throws(
                () => maintenance.assertHeld(path.join(parent, 'Other root')),
                /RESERVATION_ROOT_CHANGED/,
            );
            const launch = startOwner(root);
            try {
                assert.equal(await launch.ready, 'busy');
                assert.deepEqual(await launch.closed, [0, null]);
            } finally {
                await stopOwner(launch);
            }

            mkdirSync(root, { mode: 0o700 });
            maintenance.assertHeld();
            const other = acquireLinuxManagedAppImageReservation(path.join(parent, 'Other root'));
            assert.ok(other);
            other.release();
        } finally {
            maintenance.release();
        }
        assert.throws(() => maintenance.assertHeld(), /RESERVATION_LOST/);
        assert.throws(() => maintenance.release(), /RESERVATION_RETIRED/);

        const inode = statSync(lock).ino;
        const launch = startOwner(root);
        try {
            assert.equal(await launch.ready, 'held');
            assert.equal(acquireLinuxManagedAppImageReservation(root), null);
            launch.child.send('release');
            assert.deepEqual(await launch.closed, [0, null]);
        } finally {
            await stopOwner(launch);
        }
        const next = acquireLinuxManagedAppImageReservation(root);
        assert.ok(next);
        next.release();
        assert.equal(statSync(lock).ino, inode);
    },
);

test('simultaneous first opens elect one owner of one newly created inode', options, async (t) => {
    const { parent, root } = workspace(t);
    const owners = [startOwner(root), startOwner(root)];
    try {
        const outcomes = await Promise.all(owners.map((owner) => owner.ready));
        assert.deepEqual([...outcomes].sort(), ['busy', 'held']);
        assert.equal(acquireLinuxManagedAppImageReservation(root), null);
        assert.equal(statSync(lockPath(parent)).size, 0);
        assert.equal(existsSync(root), false);
        owners[outcomes.indexOf('held')].child.send('release');
        for (const owner of owners) assert.deepEqual(await owner.closed, [0, null]);
    } finally {
        await Promise.all(owners.map(stopOwner));
    }
});

test(
    'unexpected owner death releases exclusion and preserves the empty lock inode',
    options,
    async (t) => {
        const { parent, root } = workspace(t);
        const owner = startOwner(root);
        try {
            assert.equal(await owner.ready, 'held');
            assert.equal(acquireLinuxManagedAppImageReservation(root), null);
            const lock = lockPath(parent);
            const inode = statSync(lock).ino;
            assert.equal(owner.child.kill('SIGKILL'), true);
            assert.deepEqual(await owner.closed, [null, 'SIGKILL']);
            const next = acquireLinuxManagedAppImageReservation(root);
            assert.ok(next);
            next.release();
            assert.equal(statSync(lock).ino, inode);
            assert.equal(statSync(lock).size, 0);
        } finally {
            await stopOwner(owner);
        }
    },
);

test(
    'aliases and modified lock files fail closed without removing the selected inode',
    options,
    (t) => {
        const { parent, root } = workspace(t);
        const alias = path.join(parent, 'alias');
        symlinkSync(parent, alias);
        assert.throws(() =>
            acquireLinuxManagedAppImageReservation(path.join(alias, 'installation')),
        );
        symlinkSync(parent, root);
        assert.throws(() => acquireLinuxManagedAppImageReservation(root), /RESERVATION_ROOT/);
        rmSync(root);
        const first = acquireLinuxManagedAppImageReservation(root);
        assert.ok(first);
        first.release();

        const selected = lockPath(parent);
        const inode = statSync(selected).ino;
        chmodSync(selected, 0o644);
        assert.throws(
            () => acquireLinuxManagedAppImageReservation(root),
            /RESERVATION_FILE_CHANGED/,
        );
        chmodSync(selected, 0o600);
        const aliasFile = path.join(parent, 'hardlink');
        linkSync(selected, aliasFile);
        assert.throws(
            () => acquireLinuxManagedAppImageReservation(root),
            /RESERVATION_FILE_CHANGED/,
        );
        assert.equal(statSync(selected).ino, inode);
        rmSync(aliasFile);

        const held = acquireLinuxManagedAppImageReservation(root);
        assert.ok(held);
        const moved = path.join(parent, 'moved');
        try {
            renameSync(selected, moved);
            writeFileSync(selected, '', { mode: 0o600 });
            assert.throws(() => held.assertHeld(), /RESERVATION_FILE_CHANGED/);
            assert.throws(() => held.assertHeld(), /RESERVATION_LOST/);
        } finally {
            held.release();
        }
        assert.ok(existsSync(selected));
        assert.equal(statSync(moved).ino, inode);
    },
);
