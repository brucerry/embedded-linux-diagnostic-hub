import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import {
    INSTALLATION_PRODUCT,
    MAX_INSTALLATION_PAYLOAD_BYTES,
    validateInstallationManifest,
} from '../../shared/installation.ts';
import { LINUX_ASSET } from './release-assets.mjs';

function sameFile(before, after) {
    return (
        before.dev === after.dev &&
        before.ino === after.ino &&
        before.mode === after.mode &&
        before.uid === after.uid &&
        before.nlink === after.nlink &&
        before.size === after.size &&
        before.mtimeNs === after.mtimeNs &&
        before.ctimeNs === after.ctimeNs
    );
}

/** Read the exact outer executable. The expected release selection is supplied by the caller. */
export async function observeLinuxAppImagePayload(filename, expected) {
    assert.ok(Number.isSafeInteger(expected.bytes) && expected.bytes >= 64);
    assert.match(expected.sha256, /^[a-f0-9]{64}$/);
    assert.equal(path.basename(filename), LINUX_ASSET);
    assert.equal(await realpath(filename), filename, 'AppImage path is aliased.');
    const before = await lstat(filename, { bigint: true });
    assert.ok(before.isFile() && before.nlink === 1n, 'AppImage is not a single-link file.');
    assert.ok(before.size >= 64n && before.size <= BigInt(MAX_INSTALLATION_PAYLOAD_BYTES));
    assert.equal(before.size, BigInt(expected.bytes), 'AppImage length differs from its release.');

    const file = await open(
        filename,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
        assert.ok(
            sameFile(before, await file.stat({ bigint: true })),
            'AppImage changed while opening.',
        );
        assert.equal(
            await realpath(`/proc/self/fd/${file.fd}`),
            filename,
            'AppImage moved after opening.',
        );
        const header = Buffer.alloc(64);
        const { bytesRead } = await file.read(header, 0, header.length, 0);
        assert.equal(bytesRead, header.length, 'AppImage header is incomplete.');
        assert.ok(
            header.subarray(0, 7).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1])) &&
                header.subarray(8, 11).equals(Buffer.from([0x41, 0x49, 2])) &&
                header.readUInt16LE(18) === 62,
            'Expected a type 2 x86-64 AppImage.',
        );
        const digest = createHash('sha256');
        let bytes = 0;
        for await (const chunk of file.createReadStream({ autoClose: false, start: 0 })) {
            bytes += chunk.length;
            assert.ok(bytes <= expected.bytes, 'AppImage grew while reading.');
            digest.update(chunk);
        }
        const sha256 = digest.digest('hex');
        assert.equal(bytes, expected.bytes, 'AppImage was truncated while reading.');
        assert.equal(sha256, expected.sha256, 'AppImage checksum differs from its release.');
        assert.ok(
            sameFile(before, await file.stat({ bigint: true })),
            'AppImage changed while reading.',
        );
        assert.ok(
            sameFile(before, await lstat(filename, { bigint: true })),
            'AppImage path was replaced.',
        );
        assert.equal(await realpath(filename), filename, 'AppImage path became aliased.');
        return validateInstallationManifest({
            schemaVersion: 1,
            product: INSTALLATION_PRODUCT,
            layout: 'linux-appimage',
            platform: 'linux',
            arch: 'x64',
            version: expected.version,
            sourceCommit: expected.sourceCommit,
            entryPoint: LINUX_ASSET,
            files: [{ kind: 'file', path: LINUX_ASSET, bytes, sha256 }],
        });
    } finally {
        await file.close();
    }
}
