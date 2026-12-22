import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { createOwnedWebFiles } from '../../scripts/lib/owned-web-files.mjs';
import { createFinalGatewayObserver } from '../../scripts/lib/final-gateway-runtime.mjs';
import { parseGatewayArchiveBuildRecord } from '../../scripts/lib/gateway-build-record.mjs';
import { readCurrentGatewayBuildFile } from '../../scripts/lib/current-gateway-build.mjs';
import { openGatewayArchiveBytes } from '../../scripts/lib/inner-archive-inspection.mjs';
import { readStableArtifactFile } from '../../scripts/lib/stable-artifact-file.mjs';
import { cachedSshInitialization } from '../../scripts/lib/instrumented-gateway-ssh-readiness.mjs';
import { openWebPairTlsBoundary } from '../../scripts/lib/web-pair-tls-boundary.mjs';
import { createNativeGatewayPtyOwner } from './gateway-native-pty-channel.mjs';
import { prepareNativeShippingGatewayTarget } from './shipping-gateway-ssh-native.mts';
import { observeStockBrowserGatewaySession } from './web-stock-gateway-browser.mts';

const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const bytesOf = (value: any) => Buffer.from(JSON.stringify(value) + '\n');
let started = false;

/** Re-admit the exact online-installed archive and locked dependency bytes anew
 * inside the private network namespace; do not trust outer install reports alone. */
type PairTrace = ReturnType<
    typeof import('../../scripts/lib/web-gateway-pair-phase.mjs').createWebGatewayPairTrace
>;
export async function runCanonicalWebGatewayPair(
    input: any,
    page: Page,
    trace: PairTrace,
    tlsProfile: { tlsFiles(): { key: Buffer; cert: Buffer } },
) {
    trace.mark('install-context');
    assert.equal(started, false);
    started = true;
    const env = process.env;
    assert.equal(process.platform + ':' + process.arch, 'linux:x64');
    assert.equal(process.version, 'v24.22.0');
    assert.equal(await fs.readlink('/proc/self/ns/net'), env.CONFIGURED_NET_NS);
    assert.notEqual(env.CONFIGURED_NET_NS, env.HOST_NET_NS);
    assert.equal(process.getuid?.(), Number(env.RUNNER_UID));
    const uid = process.getuid!();
    assert.ok(uid > 0);
    const tool = createOwnedWebFiles(fs);
    const workspace = await tool.filesystem.realpath(process.cwd());
    assert.equal(workspace, env.GITHUB_WORKSPACE);
    const temp = await tool.filesystem.realpath(env.RUNNER_TEMP!);
    assert.equal(temp, env.RUNNER_TEMP);
    assert.match(input.context.runId, /^[1-9][0-9]{0,31}$/);
    assert.equal(input.context.runAttempt, '1');
    assert.equal(input.context.jobKey, 'archive');
    const location =
        temp +
        '/diagnostic-hub-gateway-' +
        input.context.runId +
        '-attempt-1/validation/gateway-runtime';
    assert.equal(await tool.filesystem.realpath(location), location);
    const installRoot = location + '/install';
    const { open, ...rest } = tool.filesystem;
    const census = {
        ...rest,
        open(file: string, flags: number) {
            assert.equal(flags, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
            return open(file, 'r');
        },
    };
    const read = (leaf: string, maximum: number) =>
        readCurrentGatewayBuildFile(location + '/' + leaf, maximum, uid, tool.filesystem);
    trace.mark('canonical-archive-inputs');
    const expected = { ...input.context, scope: 'gateway' };
    const recordBytes = await read('inputs/gateway-build.json', 16 * 1024 ** 2);
    const record = parseGatewayArchiveBuildRecord(recordBytes, expected);
    assert.equal(record.build.cwd, workspace);
    assert.equal(record.builder.runtime.executablePath, process.execPath);
    const archive = await read('inputs/' + record.archive.name, 128 * 1024 ** 2);
    const checksum = await read('inputs/' + record.checksum.name, 1024);
    assert.equal(
        checksum.toString('ascii'),
        record.archive.sha256 + '  ' + record.archive.name + '\n',
    );
    const sourceLock = await read('inputs/source-package-lock.json', 16 * 1024 ** 2);
    const observer = createFinalGatewayObserver(
        archive,
        recordBytes,
        expected,
        sourceLock,
        {
            root: installRoot,
            node: { path: process.execPath, sha256: record.builder.runtime.executableSHA256 },
            uid,
        },
        census,
    );
    trace.mark('inner-installation-census');
    const installation = await observer.observeInstallation();
    assert.ok(
        bytesOf(installation).equals(await read('observations/installation.json', 16 * 1024 ** 2)),
    );
    trace.mark('inner-dependency-origin');
    const contents = openGatewayArchiveBytes(archive, record);
    let packageNames: string[];
    try {
        const lock = JSON.parse(contents.read('package-lock.json').toString('utf8'));
        packageNames = Object.keys(lock.packages)
            .filter((name) => name && !lock.packages[name].optional)
            .sort();
    } finally {
        contents.releaseBytes();
    }
    assert.equal(packageNames.length, 5);
    const archives = [];
    for (const [index, name] of packageNames.entries())
        archives.push({
            path: name,
            bytes: await read(
                'inputs/dependency-' + String(index + 1).padStart(2, '0') + '.tgz',
                16 * 1024 ** 2,
            ),
        });
    const origin = observer.observeDependencyOrigin(archives);
    assert.ok(
        bytesOf(origin).equals(await read('observations/dependency-origin.json', 16 * 1024 ** 2)),
    );
    trace.mark('locked-ssh-loader');
    const installed = createRequire(installRoot + '/dist-gateway/main.cjs');
    const depRoot = installRoot + '/node_modules';
    const resolution = installed.resolve.paths('ssh2');
    assert.ok(resolution && resolution.length <= 64 && resolution.includes(depRoot));
    for (const directory of resolution)
        if (directory !== depRoot) await assert.rejects(fs.lstat(directory), { code: 'ENOENT' });
    const entry = depRoot + '/ssh2/lib/index.js';
    const crypto = depRoot + '/ssh2/lib/protocol/crypto.js';
    assert.equal(installed.resolve('ssh2'), entry);
    for (const [parent, specifier] of [
        ['lib/protocol/constants.js', 'cpu-features'],
        ['lib/protocol/crypto.js', './crypto/build/Release/sshcrypto.node'],
    ])
        assert.throws(() => createRequire(depRoot + '/ssh2/' + parent).resolve(specifier), {
            code: 'MODULE_NOT_FOUND',
        });
    for (const file of [entry, crypto]) {
        const relative = path.relative(installRoot, file);
        const found = origin.files.find((row: any) => row.path === relative);
        assert.ok(found);
        assert.equal(Object.getOwnPropertyDescriptor(installed.cache, file), undefined);
        const { bytes } = await readStableArtifactFile(
            installRoot,
            relative,
            1024 ** 2,
            tool.filesystem,
        );
        assert.equal(found.bytes, bytes.length);
        assert.equal(found.sha256, hash(bytes));
    }
    tool.owner.assertSettled();
    const ssh2 = installed('ssh2');
    assert.equal(installed.cache[entry]?.exports, ssh2);
    assert.equal(installed.cache[crypto]?.exports?.bindingAvailable, false);
    await cachedSshInitialization(installed.cache, { path: crypto });
    // Match the canonical native Gateway fixture: only the already-reviewed,
    // exact first-connection refused host-key read reset can settle normally.
    const terminalOwner = createNativeGatewayPtyOwner(
        path.join(await fs.realpath(process.cwd()), 'tests/fixtures/gateway-linux-pty-owner.py'),
        (phase: string) => trace.nativeTerminal(phase),
    );
    const fixture = prepareNativeShippingGatewayTarget(
        ssh2,
        true,
        'stock-browser-with-clock',
        terminalOwner,
    );
    const boundary = await openWebPairTlsBoundary({
        ...tlsProfile.tlsFiles(),
        origin: new URL(page.url()).origin,
        enableExactTerminal: true,
        observeClose: (kind, value) => trace.tlsObservation(kind, value),
    });
    let runtime, tlsClosure;
    try {
        trace.setGateway(boundary.url);
        runtime = await observeStockBrowserGatewaySession(
            page,
            { installRoot, nodePath: process.execPath },
            {
                observer,
                request,
                launch: spawn,
                setTimer: setTimeout,
                clearTimer: clearTimeout,
                now: () => performance.now(),
            },
            fixture,
            trace,
            boundary.url,
            boundary.terminalReady,
        );
    } catch (error) {
        trace.noteWorkFailure();
        throw error;
    } finally {
        trace.mark('tls-boundary-close');
        tlsClosure = await boundary.close();
    }
    trace.mark('tls-literal-checks');
    if (tlsClosure.rejected !== 0)
        console.error('WEB_PAIR_REFUSED=' + JSON.stringify(boundary.refusalSummary()));
    assert.equal(tlsClosure.rejected, 0);
    assert.ok(tlsClosure.requests > 0);
    trace.mark('pair-output-custody');
    tool.owner.assertSettled();
    trace.mark('pair-result-bound');
    // Do not include either local origin, credentials, user, session ID or filesystem locations.
    return {
        kind: 'canonical-web-gateway-stock-local-ssh-single-browser-diagnostic/v1',
        source: input.context,
        observer: input.observer,
        webArchiveSHA256: hash(input.archiveBytes),
        gatewayArchiveSHA256: record.archive.sha256,
        gatewayRecordSHA256: hash(recordBytes),
        peerDependencyOriginSHA256: hash(bytesOf(origin)),
        export: runtime.exported,
        observedPeerCounts: runtime.peer.counts,
        observedClockUnsupported: true,
        terminalStockHiddenUiReady: true,
        terminalMarkerForwardedBeforeOrdinarySessionDelete: true,
        nativePtyRetired: runtime.peer.terminalRetired,
        gatewayPtyPrerequisite: {
            runId: '51185064500',
            jobId: '158089300407',
            sourceCommit: '7f0958d0a7e5952df255b0c32ee0c66659c74ec4',
        },
        isolatedHttpsBoundary: tlsClosure,
        prerequisite: {
            runId: '51162054403',
            jobId: '158009643155',
            sourceCommit: '42a897ce13ad3a3f373e7ed3e5729eacc87356e3',
        },
        closurePrerequisites: [
            {
                runId: '51168972432',
                jobId: '158033557565',
                sourceCommit: '85c481bdde2cabaded523f826a4a40092d66d16e',
            },
            {
                runId: '51171953794',
                jobId: '158043842689',
                sourceCommit: '6bc9d98750e30133e9ac9ad1964ff7a0b5603959',
            },
        ],
        gatewayNormalDirectClose: runtime.gateway.directChildClosed,
        gatewayObservedStatus: runtime.gateway.checks.map((row: any) => row.status),
        releaseAcceptance: false,
    };
}
