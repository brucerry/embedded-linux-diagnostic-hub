import assert from 'node:assert/strict';
import * as filesystem from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { userInfo } from 'node:os';
import path from 'node:path';
import { createNativeGatewayPtyOwner } from './gateway-native-pty-channel.mjs';
import { prepareNativeShippingGatewayTarget } from './shipping-gateway-ssh-native.mts';
import { observeGatewayStockPublicSession } from './gateway-stock-public-session-rss.mts';
import { createOwnedWebFiles } from '../../scripts/lib/owned-web-files.mjs';
import { readStableArtifactFile } from '../../scripts/lib/stable-artifact-file.mjs';
import { cachedSshInitialization } from '../../scripts/lib/instrumented-gateway-ssh-readiness.mjs';

let used = false;
export async function runCanonicalGatewaySessionRss(options: any) {
    assert.equal(used, false);
    used = true;
    const { installRoot, nodePath, sourceCommit, archiveSHA256, origin, observer, commandPorts } =
        options;
    assert.equal(process.execPath, nodePath);
    assert.equal(process.platform, 'linux');
    assert.equal(process.version, 'v24.22.0');
    assert.equal(origin.kind, 'locked-archive-to-observed-file-comparison');
    assert.equal(origin.selectedSource.sourceCommit, sourceCommit);
    assert.equal(origin.gatewayArchiveSHA256, archiveSHA256);
    const io = createOwnedWebFiles(filesystem);
    assert.equal(await io.filesystem.realpath(installRoot), installRoot);
    const installed = createRequire(installRoot + '/dist-gateway/main.cjs');
    const depRoot = installRoot + '/node_modules';
    const search = installed.resolve.paths('ssh2');
    assert.ok(Array.isArray(search) && search.length <= 64 && search.includes(depRoot));
    for (const directory of new Set([
        ...search,
        path.posix.join(userInfo().homedir, '.node_modules'),
        path.posix.join(userInfo().homedir, '.node_libraries'),
    ])) {
        if (directory !== depRoot)
            await assert.rejects(filesystem.lstat(directory), { code: 'ENOENT' });
    }
    const entry = depRoot + '/ssh2/lib/index.js';
    const crypto = depRoot + '/ssh2/lib/protocol/crypto.js';
    const paths = ['node_modules/ssh2/lib/index.js', 'node_modules/ssh2/lib/protocol/crypto.js'];
    assert.equal(installed.resolve('ssh2'), entry);
    for (const [parent, specifier] of [
        ['lib/protocol/constants.js', 'cpu-features'],
        ['lib/protocol/crypto.js', './crypto/build/Release/sshcrypto.node'],
    ]) {
        assert.throws(() => createRequire(depRoot + '/ssh2/' + parent).resolve(specifier), {
            code: 'MODULE_NOT_FOUND',
        });
    }
    for (const relative of paths) {
        const file = installRoot + '/' + relative;
        const original = origin.files.find((row: any) => row.path === relative);
        assert.equal(Object.getOwnPropertyDescriptor(installed.cache, file), undefined);
        assert.ok(original);
        const { bytes } = await readStableArtifactFile(
            installRoot,
            relative,
            1024 ** 2,
            io.filesystem,
        );
        assert.equal(original.bytes, bytes.length);
        assert.equal(original.sha256, createHash('sha256').update(bytes).digest('hex'));
    }
    io.owner.assertSettled();
    const loaded = installed('ssh2');
    assert.equal(installed.cache[entry]?.exports, loaded);
    assert.equal(installed.cache[crypto]?.exports?.bindingAvailable, false);
    await cachedSshInitialization(installed.cache, { path: crypto });
    const terminal = createNativeGatewayPtyOwner(
        path.join(
            await filesystem.realpath(process.cwd()),
            'tests/fixtures/gateway-linux-pty-owner.py',
        ),
        options.mark,
    );
    const fixture = prepareNativeShippingGatewayTarget(
        loaded,
        true,
        'stock-browser-with-clock',
        terminal,
    );
    return await observeGatewayStockPublicSession(
        { installRoot, nodePath, sourceCommit, archiveSHA256 },
        { ...commandPorts, request, observer },
        fixture,
        options.mark,
    );
}
