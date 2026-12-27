import assert from 'node:assert/strict';
import path from 'node:path';
import { promises as nativeFS } from 'node:fs';
import { createHash } from 'node:crypto';

export const WINDOWS_SETUP_INPUT_LIMITS = Object.freeze({
    files: 20000,
    entries: 40000,
    depth: 64,
    pathBytes: 4096,
});
// Windows filesystem identifiers can exceed Number.MAX_SAFE_INTEGER. Use the
// exact BigIntStats values throughout identity comparison, not rounded numbers.
function exactSnapshot(stat) {
    const result = {};
    for (const key of ['dev', 'ino', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs']) {
        assert.equal(typeof stat[key], 'bigint', 'Setup identity is unavailable or inexact.');
        result[key] = stat[key];
    }
    assert.ok(result.ino > 0n && result.dev >= 0n && result.size >= 0n);
    return result;
}

function directorySnapshot(stat) {
    assert.ok(
        stat.isDirectory() && !stat.isSymbolicLink(),
        'Setup directory must not be an alias.',
    );
    return exactSnapshot(stat);
}

export function assertWindowsSetupOutput(root, output) {
    assert.ok(path.win32.isAbsolute(root) && path.win32.isAbsolute(output));
    const relative = path.win32.relative(root, output);
    assert.ok(
        relative &&
            (relative === '..' || relative.startsWith('..\\') || path.win32.isAbsolute(relative)),
        'Choose a setup output outside the payload root.',
    );
    assert.ok(!/["\r\n$]/.test(root + output), 'Choose an ordinary setup output path.');
}
const snapshot = (stat) => {
    assert.ok(
        stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1n,
        'Setup input must be a single-link regular file.',
    );
    return exactSnapshot(stat);
};
async function stableFile(file, limit, fs) {
    const before = snapshot(await fs.lstat(file, { bigint: true }));
    assert.ok(
        Number.isSafeInteger(limit) && limit >= 0 && before.size <= BigInt(limit),
        'Setup input exceeds its bounds.',
    );
    // Only the bounded byte size is converted, never the identity.
    const size = Number(before.size);
    const handle = await fs.open(file, 'r');
    try {
        assert.deepEqual(
            snapshot(await handle.stat({ bigint: true })),
            before,
            'Setup input identity changed before reading.',
        );
        const digest = createHash('sha256'),
            chunk = Buffer.alloc(65536);
        let bytes = 0;
        for (;;) {
            const { bytesRead } = await handle.read(
                chunk,
                0,
                Math.min(chunk.length, size - bytes + 1),
                null,
            );
            assert.ok(
                Number.isSafeInteger(bytesRead) && bytesRead >= 0 && bytesRead <= chunk.length,
            );
            if (!bytesRead) break;
            bytes += bytesRead;
            assert.ok(bytes <= size && bytes <= limit, 'Setup input grew while reading.');
            digest.update(chunk.subarray(0, bytesRead));
        }
        assert.equal(bytes, size, 'Setup input was truncated while reading.');
        assert.deepEqual(
            snapshot(await handle.stat({ bigint: true })),
            before,
            'Setup input changed while reading.',
        );
        assert.deepEqual(
            snapshot(await fs.lstat(file, { bigint: true })),
            before,
            'Setup input path changed while reading.',
        );
        return { bytes, sha256: digest.digest('hex'), identity: before };
    } finally {
        await handle.close(); // Only this producer-owned read handle; no deletion/process action.
    }
}

/** Existing bounded inventory, with injected filesystem for memory tests. @param {any} options */
export async function inventoryWindowsSetupInput(root, options) {
    const { fs = nativeFS, reservedNames, ownDescriptor = null } = options;
    const reserved = new Set(reservedNames.map((name) => name.toLowerCase()));
    const owned = ownDescriptor ? structuredClone(ownDescriptor) : null;
    const files = [],
        identities = [],
        directoryIdentities = [],
        sampledDirectories = [];
    let bytes = 0,
        entries = 0;
    let ownDescriptorSeen = false;
    assert.ok(
        path.isAbsolute(root) && path.resolve(root) === root,
        'Absolute ordinary setup input required.',
    );
    async function sampleDirectory(directory) {
        assert.equal(await fs.realpath(directory), directory, 'Setup directory was redirected.');
        return directorySnapshot(await fs.lstat(directory, { bigint: true }));
    }
    async function walk(directory, depth = 0) {
        assert.ok(
            depth <= WINDOWS_SETUP_INPUT_LIMITS.depth,
            'Setup directory depth exceeds its bounds.',
        );
        assert.ok(
            Buffer.byteLength(directory) <= WINDOWS_SETUP_INPUT_LIMITS.pathBytes,
            'Setup directory path exceeds its bounds.',
        );
        const before = await sampleDirectory(directory),
            names = await fs.readdir(directory);
        assert.ok(
            Array.isArray(names) && names.length <= WINDOWS_SETUP_INPUT_LIMITS.entries - entries,
            'Setup input exceeds its entry count.',
        );
        const seen = new Set();
        for (const name of names.sort()) {
            assert.ok(
                typeof name === 'string' &&
                    name &&
                    name !== '.' &&
                    name !== '..' &&
                    !/[\\/\x00-\x1f\x7f]/.test(name) &&
                    !seen.has(name.toLowerCase()),
                'Invalid or aliased setup entry.',
            );
            seen.add(name.toLowerCase());
            assert.ok(
                ++entries <= WINDOWS_SETUP_INPUT_LIMITS.entries,
                'Setup input exceeds its entry count.',
            );
            const file = path.join(directory, name);
            assert.ok(
                Buffer.byteLength(file) <= WINDOWS_SETUP_INPUT_LIMITS.pathBytes,
                'Setup input path exceeds its bounds.',
            );
            if (directory === root && reserved.has(name.toLowerCase())) {
                assert.ok(
                    owned && name === owned.name,
                    'Reserved setup metadata already exists; preserve it and use fresh input.',
                );
                assert.deepEqual(
                    await stableFile(file, owned.bytes, fs),
                    owned.facts,
                    'New payload descriptor changed.',
                );
                ownDescriptorSeen = true;
                continue;
            }
            const stat = await fs.lstat(file, { bigint: true });
            assert.ok(!stat.isSymbolicLink(), 'Windows setup input must not contain aliases.');
            if (stat.isDirectory()) await walk(file, depth + 1);
            else {
                assert.ok(
                    files.length < WINDOWS_SETUP_INPUT_LIMITS.files,
                    'Setup input exceeds its file count.',
                );
                const facts = await stableFile(file, 2 * 1024 ** 3 - bytes, fs);
                bytes += facts.bytes;
                files.push({
                    kind: 'file',
                    path: path.relative(root, file).split(path.sep).join('/'),
                    bytes: facts.bytes,
                    sha256: facts.sha256,
                });
                identities.push({ path: files.at(-1).path, identity: facts.identity });
            }
        }
        assert.deepEqual(
            await sampleDirectory(directory),
            before,
            'Setup directory changed during enumeration.',
        );
        assert.deepEqual(
            (await fs.readdir(directory)).sort(),
            names,
            'Setup directory entries changed during enumeration.',
        );
        sampledDirectories.push({ directory, before });
        // Descriptor creation may legitimately change root mtime/size between passes.
        // Retain stable identity across passes; all metadata is rechecked within each pass.
        directoryIdentities.push({
            path: path.relative(root, directory).split(path.sep).join('/'),
            identity: Object.fromEntries(
                ['dev', 'ino', 'mode', 'nlink'].map((key) => [key, before[key]]),
            ),
        });
    }
    await walk(root);
    for (const { directory, before } of sampledDirectories)
        assert.deepEqual(
            await sampleDirectory(directory),
            before,
            'Setup directory changed before inventory completion.',
        );
    assert.ok(!owned || ownDescriptorSeen, 'New payload descriptor disappeared.');
    return { files, bytes, identities, directoryIdentities };
}

/** Exclusive creation preserves every existing file/link, including a raced-in collision. */
export async function writeSetupPayloadDescriptor(root, name, text, fs = nativeFS) {
    const bytes = Buffer.from(text);
    assert.equal(
        name,
        'diagnostic-hub-setup-payload.json',
        'Only the fixed setup payload descriptor may be created.',
    );
    assert.equal(path.basename(name), name);
    const file = path.join(root, name);
    await fs.writeFile(file, bytes, { flag: 'wx' });
    const facts = await stableFile(file, bytes.length, fs);
    assert.equal(facts.sha256, createHash('sha256').update(bytes).digest('hex'));
    return { name, bytes: bytes.length, facts };
}

/** Recheck the same snapshot immediately before compiler submission; not an atomic lock. @param {any} options */
export async function revalidateWindowsSetupInput(root, initial, options) {
    const expected = structuredClone(initial);
    const current = await inventoryWindowsSetupInput(root, options);
    assert.deepEqual(current, expected, 'Setup payload changed before compiler submission.');
}
