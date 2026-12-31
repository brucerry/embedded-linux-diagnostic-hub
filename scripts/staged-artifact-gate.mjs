import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile, copyFile, mkdtemp, readdir, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { includesWindowsSetup, LINUX_ARCHIVE, LINUX_ASSET } from './lib/release-assets.mjs';
import { observeLinuxAppImagePayload } from './lib/linux-appimage-payload.mjs';
import { assertPublishedLinuxMetadataMode } from './lib/linux-build-record.mjs';
import { WINDOWS_SETUP_ASSET } from './lib/windows-setup-release.mjs';
import { liveJobs } from './ci/shipping-service.mjs';
import { createCaseLogLifecycle } from './lib/case-log-lifecycle.mjs';
import { readBoundedReceiptBytes } from './lib/bounded-receipt-json.mjs';
import {
    readStagedMacRuntimeBinding,
    recordStagedMacInstallMarker,
    requiresStagedMacRuntimeBinding,
    validateStagedMacRuntimeBinding,
} from './lib/staged-mac-runtime.mjs';
import {
    PLATFORM_LANES,
    laneDefinition,
    laneFiles,
    digest,
    hashFile,
    readBoundedJSON,
    validateArtifactRecords,
    verifyInstallerEvidence,
    validatePlatformReceipt,
    validateRetainedRuntimeIdentity,
    verifyEvidence,
    producerFiles,
    verifyProducerEvidence,
} from './lib/staged-artifact-gate.mjs';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(repository);
const [mode, laneId] = process.argv.slice(2);
const release = path.resolve('release');
const output = path.resolve(process.env.HUB_PLATFORM_EVIDENCE ?? 'validation/platform');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
function git(...args) {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
}
function context() {
    const sourceCommit = git('rev-parse', 'HEAD');
    assert.equal(
        sourceCommit,
        process.env.GITHUB_SHA,
        'Qualify the final checked-out source commit.',
    );
    assert.equal(process.env.GITHUB_REF_NAME, 'v' + version);
    assert.match(process.env.GITHUB_RUN_ID ?? '', /^\d+$/);
    assert.match(process.env.GITHUB_RUN_ATTEMPT ?? '', /^\d+$/);
    assert.equal(
        git('status', '--porcelain', '--untracked-files=no'),
        '',
        'Tracked source changed since the release commit.',
    );
    return {
        version,
        sourceCommit,
        sourceTree: git('rev-parse', 'HEAD^{tree}'),
        runId: process.env.GITHUB_RUN_ID,
        runAttempt: process.env.GITHUB_RUN_ATTEMPT,
    };
}
async function artifacts(id) {
    const records = await Promise.all(
        laneFiles(version, id).map((name) => hashFile(path.join(release, name), name)),
    );
    for (const asset of records.filter(
        (item) => !item.name.endsWith('.sha256') && !item.name.endsWith('.json'),
    )) {
        assert.equal(
            await readFile(path.join(release, asset.name + '.sha256'), 'utf8'),
            `${asset.sha256}  ${asset.name}\n`,
            'Staged checksum differs before native execution.',
        );
        if (asset.name.startsWith('download-run'))
            assert.equal(
                asset.sha256,
                digest(await readFile(path.join('public', asset.name))),
                'Staged helper differs from final source.',
            );
    }
    return records;
}
async function runCase(id, command, env, directory, evidence, cases) {
    const log = path.join(directory, id + '.log');
    const stream = createWriteStream(log, { flags: 'wx' });
    const logLifecycle = createCaseLogLifecycle(stream);
    const failures = [];
    const retainFailure = (failure) => {
        if (!failures.includes(failure)) failures.push(failure);
    };
    let logBytes = 0;
    let outputExceeded = false;
    let spawnInvoked = false;
    let childHandleReturned = false;
    let childCloseObserved = false;
    let child;
    let result;
    let acknowledgeChildClose;
    const childClosure = new Promise((resolve) => {
        acknowledgeChildClose = resolve;
    });
    const logChunk = (chunk) => {
        logBytes += chunk.length;
        if (logBytes <= 16 * 1024 ** 2) logLifecycle.write(chunk);
        else if (!outputExceeded) {
            outputExceeded = true;
            retainFailure(Error('Native case output exceeded its16MiB evidence bound.'));
        }
    };
    try {
        logLifecycle.write(JSON.stringify({ command, startedAt: new Date().toISOString() }) + '\n');
        if (!logLifecycle.snapshot().failed) {
            spawnInvoked = true;
            child = spawn(command[0], command.slice(1), {
                cwd: repository,
                env: { ...process.env, ...env },
                windowsHide: true,
                shell: false,
                stdio: ['ignore', 'pipe', 'pipe'],
            });
            childHandleReturned = true;
            // Retain the returned owner and observe close before further listener setup.
            child.once('close', (code, signal) => {
                childCloseObserved = true;
                acknowledgeChildClose({ code, signal });
            });
            child.on('error', (failure) => {
                retainFailure(failure);
                logLifecycle.write(String(failure) + '\n');
            });
            child.stdout.on('data', logChunk);
            child.stderr.on('data', logChunk);
        }
    } catch (failure) {
        retainFailure(failure);
    } finally {
        // No returned handle is not proof of process absence. A returned owner must join.
        if (childHandleReturned) result = await childClosure;
        let finalRecord;
        try {
            finalRecord =
                JSON.stringify({
                    spawnInvoked,
                    childHandleReturned,
                    childCloseObserved,
                    ...(childCloseObserved ? result : {}),
                    failureCount: failures.length,
                    logEndRequestedAt: new Date().toISOString(),
                }) + '\n';
        } catch (failure) {
            retainFailure(failure);
        }
        try {
            await logLifecycle.end(finalRecord);
        } catch (failure) {
            retainFailure(failure);
        }
    }
    if (failures.length || !childCloseObserved || result.code !== 0 || result.signal !== null) {
        // Only actually observed child closure supplies exit/signal; never invent those fields.
        if (childCloseObserved)
            cases.push({
                id,
                command,
                status: 'failed',
                exitCode: result.code,
                signal: result.signal,
                evidence: [],
            });
        if (failures.length > 1) {
            const primary = failures[0];
            throw new AggregateError(
                failures,
                'Native case failed: ' +
                    (primary instanceof Error ? primary.message : 'non-Error primary failure') +
                    '; additional failures retained.',
                { cause: primary },
            );
        }
        if (failures.length === 1) throw failures[0];
        assert.ok(false, 'Native artifact case failed: ' + id);
    }
    const record = await hashFile(log, path.relative(evidence, log).split(path.sep).join('/'));
    cases.push({
        id,
        command,
        status: 'passed',
        exitCode: result.code,
        signal: result.signal,
        evidence: [{ path: record.name, bytes: record.bytes, sha256: record.sha256 }],
    });
}
// Product consumers with no token replay the independently signed service projection.
// Publication re-reads live Jobs and Artifacts as well, before each draft write boundary.
let currentService;
function productService(selected) {
    if (mode === 'verify' && includesWindowsSetup(selected.version)) {
        assert.equal(process.env.GITHUB_ACTIONS, 'true');
        assert.ok(
            process.env.GH_TOKEN,
            'Authenticated service replay is required before publishing.',
        );
        return (currentService ??= liveJobs(selected));
    }
}
async function productBinding(selected, receipt, lane) {
    const draft =
        lane.platform === 'darwin'
            ? await readBoundedJSON(path.resolve('validation/draft-assets.json'), 16384)
            : [];
    return { applications: receipt.applications, draft, service: productService(selected) };
}
async function verifyProducers(context) {
    for (const scope of ['web', 'gateway']) {
        const companions = await Promise.all(
            producerFiles(version, scope === 'web' ? 'gateway' : 'web').map((name) =>
                hashFile(path.join(release, name), name),
            ),
        );
        const selected = { ...context, companions, service: productService(context) };
        const receipt = await readBoundedJSON(path.join(output, scope + '.json'));
        const expected = await Promise.all(
            producerFiles(version, scope).map((name) => hashFile(path.join(release, name), name)),
        );
        await verifyProducerEvidence(output, receipt, { ...selected, scope, artifacts: expected });
    }
}
const tsx = path.resolve('node_modules/tsx/dist/cli.mjs');
const node = process.execPath;
if (mode === 'build-setup') {
    assert.equal(process.platform, 'win32');
    if (includesWindowsSetup(version)) {
        // Existing packager writes a source/payload-bound descriptor and exclusive sidecars.
        const code = await new Promise((resolve, reject) => {
            const child = spawn(node, [tsx, 'scripts/package-windows-setup.mts'], {
                cwd: repository,
                env: process.env,
                stdio: 'inherit',
                windowsHide: true,
                shell: false,
            });
            child.once('error', reject);
            child.once('close', (code, signal) => resolve(signal === null ? code : null));
        });
        assert.equal(code, 0, 'Assisted setup build did not exit normally.');
    } else console.log('Historical catalog: no assisted setup asset requested.');
} else if (mode === 'consume') {
    const lane = laneDefinition(laneId);
    assert.equal(
        process.platform,
        lane.platform,
        'A different OS cannot qualify this native lane.',
    );
    assert.equal(process.arch, lane.arch, 'Emulation is not native architecture qualification.');
    const selected = context();
    const directory = path.join(output, lane.id);
    await mkdir(directory, { recursive: true });
    const receipt = {
        schemaVersion: 1,
        kind: 'staged-native-consumer',
        status: 'running',
        ...selected,
        lane: lane.id,
        runtime: {
            platform: process.platform,
            arch: process.arch,
            osRelease: os.release(),
            node: process.versions.node,
            executable: process.execPath,
            executableSHA256: (await hashFile(process.execPath)).sha256,
        },
        artifacts: [],
        applications: [],
        cases: [],
        startedAt: new Date().toISOString(),
    };
    const receiptFile = path.join(output, lane.id + '.json');
    try {
        receipt.artifacts = await artifacts(lane.id);
        const expected = { ...selected, lane: lane.id, artifacts: receipt.artifacts };
        const run = (id, command, env = {}) =>
            runCase(id, command, env, directory, output, receipt.cases);
        const identity = async (id, executable, asset, extra = {}) => {
            const destination = path.join(directory, id + '.json');
            await run(id, [node, tsx, 'tests/staged-artifact-native.mts'], {
                HUB_TEST_EXECUTABLE: executable,
                HUB_STAGED_IDENTITY: destination,
                HUB_STAGED_ASSET: asset,
                ...extra,
            });
            const actual = await readBoundedJSON(destination, 64 * 1024);
            if (requiresStagedMacRuntimeBinding(expected))
                validateStagedMacRuntimeBinding(actual, expected, receipt);
            receipt.applications.push(actual);
            const h = await hashFile(
                destination,
                path.relative(output, destination).split(path.sep).join('/'),
            );
            receipt.cases.at(-1).evidence.push({ path: h.name, bytes: h.bytes, sha256: h.sha256 });
        };
        const desktop = (id, executable, extra = {}) =>
            run(id, [node, tsx, 'tests/desktop-smoke.ts'], {
                HUB_TEST_EXECUTABLE: executable,
                HUB_TEST_SANDBOX: '1',
                HUB_DESKTOP_GC_MODE: 'normal',
                ...extra,
            });
        const windows = (id, executable, extra = {}) =>
            run(id, [node, tsx, 'tests/native-window-smoke.ts'], {
                HUB_TEST_EXECUTABLE: executable,
                HUB_TEST_SANDBOX: '1',
                HUB_NATIVE_CYCLES: '100',
                HUB_DESKTOP_GC_MODE: 'forced',
                ...extra,
            });
        if (lane.platform === 'win32') {
            const executable = path.join(release, 'Diagnostic-Hub.exe');
            await identity('portable-runtime-identity', executable, 'Diagnostic-Hub.exe');
            const portable = { HUB_TEST_WINDOWS_PORTABLE: '1' };
            await desktop('portable-desktop', executable, portable);
            await windows('portable-native-windows', executable, portable);
            await run('portable-host', [
                'powershell.exe',
                '-NoProfile',
                '-NonInteractive',
                '-File',
                'tests/windows-host-verification.ps1',
                '-Executable',
                executable,
            ]);
        } else if (lane.platform === 'darwin') {
            const environment = path.join(directory, 'installed-environment.txt');
            await run('bundle-helper-installer', [node, 'tests/macos-installer-smoke.mjs'], {
                GITHUB_ENV: environment,
            });
            let executable;
            if (requiresStagedMacRuntimeBinding(expected)) {
                const marker = await recordStagedMacInstallMarker(output, expected);
                assert.equal(receipt.cases.at(-1).id, 'bundle-helper-installer');
                receipt.cases.at(-1).evidence.push(marker);
                expected.macRuntimeBinding = await readStagedMacRuntimeBinding(
                    release,
                    output,
                    receipt,
                    expected,
                );
                ({ executable } = expected.macRuntimeBinding);
                // Current native runner can additionally reject aliases in the helper path.
                // Publication readback repeats the same path comparison, not this OS lookup.
                for (const installed of [executable, expected.macRuntimeBinding.asar])
                    assert.equal(
                        await realpath(installed),
                        installed,
                        'Aliased Mac installed path.',
                    );
            } else {
                const entry = (await readFile(environment, 'utf8'))
                    .split(/\r?\n/)
                    .find((line) => line.startsWith('HUB_TEST_EXECUTABLE='));
                assert.ok(
                    entry,
                    'The actual native installer did not report its installed executable.',
                );
                executable = entry.slice('HUB_TEST_EXECUTABLE='.length);
            }
            await identity(
                'installed-runtime-identity',
                executable,
                `Diagnostic-Hub-macos-${lane.arch}.zip`,
            );
            await desktop('installed-desktop', executable);
            await windows('installed-native-windows', executable);
        } else {
            const executable = path.join(release, LINUX_ASSET);
            const appImage = expected.artifacts.find((asset) => asset.name === LINUX_ASSET);
            assert.ok(appImage, 'Missing the selected Linux AppImage.');
            const build = await readBoundedJSON(path.join(release, 'linux-build-info.json'), 65536);
            assertPublishedLinuxMetadataMode(build);
            assert.equal(build.version, version);
            assert.equal(build.commit, selected.sourceCommit);
            assert.equal(build.platform, lane.platform);
            assert.equal(build.arch, lane.arch);
            for (const name of [LINUX_ASSET, LINUX_ARCHIVE]) {
                const asset = expected.artifacts.find((entry) => entry.name === name);
                assert.ok(asset);
                assert.equal(build.assets?.[name], asset.sha256, 'Linux build metadata differs.');
            }
            await observeLinuxAppImagePayload(executable, {
                version,
                sourceCommit: selected.sourceCommit,
                bytes: appImage.bytes,
                sha256: appImage.sha256,
            });
            await runCase(
                'prepare-executable',
                ['chmod', '+x', executable],
                {},
                directory,
                output,
                [],
            );
            await identity('appimage-runtime-identity', executable, LINUX_ASSET, {
                HUB_TEST_APPIMAGE: '1',
            });
            await desktop('appimage-desktop', executable, { HUB_TEST_APPIMAGE: '1' });
            await windows('appimage-native-windows', executable, { HUB_TEST_APPIMAGE: '1' });
            const unpack = await mkdtemp(path.join(os.tmpdir(), 'hub-staged-archive-'));
            // Archive paths/types are checked before extraction; symlinks are not accepted here.
            const listing = execFileSync(
                'tar',
                ['-tvzf', path.join(release, 'Diagnostic-Hub-linux-x64.tar.gz')],
                { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
            );
            for (const line of listing.trim().split('\n'))
                assert.ok(
                    /^[d-]/.test(line),
                    'Archive links/special files require a reviewed native extraction contract.',
                );
            const names = execFileSync(
                'tar',
                ['-tzf', path.join(release, 'Diagnostic-Hub-linux-x64.tar.gz')],
                { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
            )
                .trim()
                .split('\n');
            for (const name of names)
                assert.ok(
                    !name.startsWith('/') &&
                        !name.split('/').includes('..') &&
                        !name.includes('\\'),
                    'Unsafe staged archive entry.',
                );
            execFileSync('tar', [
                '--no-same-owner',
                '--no-same-permissions',
                '-xzf',
                path.join(release, 'Diagnostic-Hub-linux-x64.tar.gz'),
                '-C',
                unpack,
            ]);
            const roots = [
                unpack,
                ...(await readdir(unpack)).map((name) => path.join(unpack, name)),
            ];
            const app = [];
            for (const root of roots) {
                try {
                    await readFile(path.join(root, 'resources/app.asar'));
                    app.push(root);
                } catch {}
            }
            assert.equal(app.length, 1, 'Require one complete staged Linux application.');
            const launcher = path.join(app[0], 'AppRun');
            await identity('archive-runtime-identity', launcher, 'Diagnostic-Hub-linux-x64.tar.gz');
            await desktop('archive-desktop', launcher);
        }
        if (includesWindowsSetup(version)) {
            const input = path.resolve(
                process.env.HUB_INSTALLER_QUALIFICATION ??
                    path.join('validation/installers', lane.id + '.json'),
            );
            const installer = await readBoundedJSON(input);
            await verifyInstallerEvidence(path.dirname(input), installer, {
                ...selected,
                lane: lane.id,
                artifacts: receipt.artifacts,
            });
            const destination = path.join(directory, 'installer');
            await mkdir(destination, { recursive: true });
            for (const item of installer.cases)
                for (const evidence of item.evidence) {
                    const target = path.join(destination, evidence.path);
                    await mkdir(path.dirname(target), { recursive: true });
                    await copyFile(path.join(path.dirname(input), evidence.path), target);
                }
            await copyFile(input, path.join(destination, 'receipt.json'));
            receipt.installer = installer;
            receipt.installerReceiptSHA256 = (await hashFile(input)).sha256;
            const productInput = path.resolve(
                process.env.HUB_PRODUCT_QUALIFICATION ??
                    path.join('validation/products', lane.id + '.json'),
            );
            const product = await readBoundedJSON(productInput);
            await verifyProducerEvidence(path.dirname(productInput), product, {
                ...selected,
                scope: 'desktop-' + lane.id,
                artifacts: receipt.artifacts,
                ...(await productBinding(selected, receipt, lane)),
            });
            const productDestination = path.join(directory, 'product');
            await mkdir(productDestination, { recursive: true });
            for (const item of product.cases)
                for (const evidence of item.evidence) {
                    const target = path.join(productDestination, evidence.path);
                    await mkdir(path.dirname(target), { recursive: true });
                    await copyFile(path.join(path.dirname(productInput), evidence.path), target);
                }
            await copyFile(productInput, path.join(productDestination, 'receipt.json'));
            receipt.product = product;
            receipt.productReceiptSHA256 = (await hashFile(productInput)).sha256;
        }
        validateArtifactRecords(await artifacts(lane.id), receipt.artifacts);
        receipt.status = 'passed';
        validatePlatformReceipt(receipt, expected);
    } catch (error) {
        receipt.status = 'blocked';
        receipt.failure = String(error);
        throw error;
    } finally {
        receipt.endedAt = new Date().toISOString();
        await writeFile(receiptFile, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
    }
} else if (mode === 'verify') {
    const selected = context();
    for (const lane of PLATFORM_LANES) {
        const receipt = await readBoundedJSON(path.join(output, lane.id + '.json'));
        const expected = { ...selected, lane: lane.id, artifacts: await artifacts(lane.id) };
        if (requiresStagedMacRuntimeBinding(expected))
            expected.macRuntimeBinding = await readStagedMacRuntimeBinding(
                release,
                output,
                receipt,
                expected,
            );
        validatePlatformReceipt(receipt, expected);
        await verifyEvidence(output, receipt.cases);
        for (const item of receipt.cases.filter((entry) => entry.id.endsWith('runtime-identity'))) {
            const identity = await readBoundedJSON(
                path.join(output, lane.id, item.id + '.json'),
                64 * 1024,
            );
            validateRetainedRuntimeIdentity(identity, receipt, expected, item.id);
        }
        if (includesWindowsSetup(version)) {
            const installerRoot = path.join(output, lane.id, 'installer');
            const bytes = await readBoundedReceiptBytes(
                path.join(installerRoot, 'receipt.json'),
                1024 * 1024,
            );
            assert.equal(digest(bytes), receipt.installerReceiptSHA256);
            assert.deepEqual(JSON.parse(bytes), receipt.installer);
            await verifyInstallerEvidence(installerRoot, receipt.installer, {
                ...selected,
                lane: lane.id,
                artifacts: receipt.artifacts,
            });
            const productRoot = path.join(output, lane.id, 'product');
            const productBytes = await readFile(path.join(productRoot, 'receipt.json'));
            assert.equal(digest(productBytes), receipt.productReceiptSHA256);
            assert.deepEqual(JSON.parse(productBytes), receipt.product);
            await verifyProducerEvidence(productRoot, receipt.product, {
                ...selected,
                scope: 'desktop-' + lane.id,
                artifacts: receipt.artifacts,
                ...(await productBinding(selected, receipt, lane)),
            });
        }
    }
    await verifyProducers(selected);
    console.log(
        'All four native staged-consumer receipts bind these exact final assets and source; no publication performed.',
    );
} else if (mode === 'verify-producers') {
    await verifyProducers(context());
    console.log('Final web and gateway archive producer/runtime/resource receipts verified.');
} else
    throw Error(
        'Usage: staged-artifact-gate.mjs build-setup | consume LANE | verify | verify-producers',
    );
