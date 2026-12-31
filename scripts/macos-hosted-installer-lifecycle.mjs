import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, constants, readSync, writeSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { macAsset, macManifest, validateMacManifest } from './lib/macos-release.mjs';
import {
    inventoryMacPayload,
    macPayloadIdentity,
    sampleMacArchive,
} from './lib/macos-payload-identity.mjs';
import { NATIVE_EFFECTS } from './lib/macos-native-contract.mjs';
import {
    createMacNativeEffects,
    LEGACY_V052_COMMIT,
    macNativeSourcePins,
    NATIVE_WORKSPACE,
} from './lib/macos-native-adapter.mjs';
import { digest, hashFile, installerCases, laneFiles } from './lib/staged-artifact-gate.mjs';
import { readBoundedReceiptBytes } from './lib/bounded-receipt-json.mjs';
import {
    MAC_OFFLINE_PROCESS_OBSERVATION,
    produceMacOfflineLifecycle,
    readMacOfflineProcessObservation,
    readMacOfflineRecords,
} from './lib/macos-offline-lifecycle.mjs';
import { inspectInstallerCaseObservation } from './lib/installer-lifecycle-evidence.mjs';
import { checkRetainedMacInstallerActions } from './lib/macos-installer-actions.mjs';
import { finishMacNativeEntry, runMacNativeCLI } from '../tests/macos-installer-native-cli.mjs';

const repository = 'brucerry/embedded-linux-diagnostic-hub';
const windowMs = 15 * 60 * 1000;
const priorVersion = '0.5.2';
const prior = {
    arm64: {
        zip: '4de352d3b2fbef11ccb1a347dbc40478ea6b5ca9dfde02626e8f3b8139d3bef3',
        info: '720c5dded19945d1b81f0b83378c1b3ae10a5034b1dec8050df2de613bcb9deb',
    },
    x64: {
        zip: '9511bcba6e49281f6b42fb92cb8d814e1d5374c842be5906b10db1ad0424efe9',
        info: 'c10dd6af3651e6e6717d0f0ffc1dc620321a21fdf58dcd3602ca78b9d88788e8',
    },
};

function observeOfflineBoundary(effects) {
    const readyValue = process.env.HUB_MAC_ANCHOR_READY_FD;
    const armedValue = process.env.HUB_MAC_ANCHOR_ARMED_FD;
    if (readyValue === undefined && armedValue === undefined) return effects;
    delete process.env.HUB_MAC_ANCHOR_READY_FD;
    delete process.env.HUB_MAC_ANCHOR_ARMED_FD;
    const ready = Number(readyValue);
    const armed = Number(armedValue);
    assert.ok(Number.isSafeInteger(ready) && ready > 2);
    assert.ok(Number.isSafeInteger(armed) && armed > 2 && armed !== ready);
    const offlineCase = 'macos-bundle:offline-launch';
    function exchange(message) {
        const bytes = Buffer.from(message + '\n');
        assert.ok(bytes.length < 1024);
        assert.equal(writeSync(ready, bytes), bytes.length);
        const response = Buffer.alloc(1);
        assert.equal(readSync(armed, response), 1);
        assert.equal(response[0], 65);
    }
    return {
        ...effects,
        async launchOwned(fixture, ...args) {
            if (fixture.id === offlineCase)
                exchange(
                    JSON.stringify(path.join(fixture.target, 'Contents/MacOS/Diagnostic Hub')),
                );
            return effects.launchOwned(fixture, ...args);
        },
        async quitOwned(fixture, owner) {
            const result = await effects.quitOwned(fixture, owner);
            if (fixture.id === offlineCase) {
                try {
                    exchange('Q');
                } finally {
                    closeSync(ready);
                    closeSync(armed);
                }
            }
            return result;
        },
    };
}

async function verifyOfflineProcessReadback(output, expected) {
    const read = async (relative, cap) => {
        const file = path.join(output, relative);
        assert.equal(await realpath(file), file);
        return readBoundedReceiptBytes(file, cap);
    };
    const report = JSON.parse(await read('hosted-installer-observation.json', 128 * 1024));
    assert.equal(report.status, 'verified');
    assert.equal(report.releaseAcceptance, false);
    assert.deepEqual(report.artifacts, expected.artifacts);
    const [lifecycleEvidence, ...extra] = report.retained.filter(
        (entry) => entry.path === 'cases/macos-bundle/offline-launch.json',
    );
    assert.ok(lifecycleEvidence && extra.length === 0);
    const caseBytes = await read(lifecycleEvidence.path, 128 * 1024);
    assert.equal(caseBytes.length, lifecycleEvidence.bytes);
    assert.equal(digest(caseBytes), lifecycleEvidence.sha256);
    const value = JSON.parse(caseBytes);
    assert.ok(caseBytes.equals(Buffer.from(JSON.stringify(value) + '\n')));
    const processBytes = await read(MAC_OFFLINE_PROCESS_OBSERVATION, 128 * 1024);
    const processRef = {
        path: MAC_OFFLINE_PROCESS_OBSERVATION,
        bytes: processBytes.length,
        sha256: digest(processBytes),
    };
    const item = {
        id: 'macos-bundle:offline-launch',
        lifecycleEvidence,
        evidence: [...report.retained, processRef],
    };
    inspectInstallerCaseObservation(value, item, expected);
    await readMacOfflineRecords(value.observation, read);
    const result = await readMacOfflineProcessObservation(value, item, expected, read);
    await writeFile(
        path.join(output, 'evidence/offline-process-readback.json'),
        JSON.stringify({
            kind: 'macos-offline-process-readback',
            ...expected,
            lifecycleEvidence,
            processObservation: processRef,
            ...result,
        }) + '\n',
        { flag: 'wx', mode: 0o600 },
    );
}

async function main() {
    const {
        GITHUB_ACTIONS,
        GITHUB_EVENT_NAME,
        GITHUB_REPOSITORY,
        GITHUB_RUN_ATTEMPT,
        GITHUB_RUN_ID,
        GITHUB_SHA,
        GITHUB_WORKSPACE,
        RUNNER_ENVIRONMENT,
    } = process.env;
    const verify = process.argv[2] === '--verify-offline-process-observation';
    assert.equal(process.argv.length, verify ? 3 : 2);
    assert.equal(GITHUB_ACTIONS, 'true');
    assert.equal(GITHUB_REPOSITORY, repository);
    assert.equal(RUNNER_ENVIRONMENT, 'github-hosted');
    assert.ok(['push', 'workflow_dispatch'].includes(GITHUB_EVENT_NAME));
    assert.equal(process.platform, 'darwin');
    assert.ok(process.getuid() > 0 && process.getuid() === process.geteuid());
    assert.ok(Object.hasOwn(prior, process.arch));
    assert.match(GITHUB_RUN_ID, /^[1-9][0-9]+$/);
    assert.match(GITHUB_RUN_ATTEMPT, /^[1-9][0-9]*$/);
    const sourceRoot = await realpath(GITHUB_WORKSPACE);
    assert.equal(sourceRoot, NATIVE_WORKSPACE);
    assert.equal(sourceRoot, process.cwd());
    const git = (...args) => execFileSync('/usr/bin/git', args, { encoding: 'utf8' }).trim();
    const sourceCommit = git('rev-parse', 'HEAD');
    const sourceTree = git('rev-parse', 'HEAD^{tree}');
    assert.equal(sourceCommit, GITHUB_SHA);
    assert.equal(git('status', '--porcelain', '--untracked-files=no'), '');
    const { version } = JSON.parse(await readFile('package.json', 'utf8'));
    assert.equal(version, '0.6.0');
    const arch = process.arch,
        lane = 'darwin-' + arch;
    const assetName = macAsset(arch),
        manifestName = macManifest(arch);
    const released = path.join(sourceRoot, 'release');
    const artifacts = await Promise.all(
        laneFiles(version, lane).map((name) => hashFile(path.join(released, name), name)),
    );
    const selected = (name) => artifacts.find((item) => item.name === name);
    const helper = path.join(sourceRoot, 'public/download-run-macos.sh');
    assert.deepEqual(
        await hashFile(helper, 'download-run-macos.sh'),
        selected('download-run-macos.sh'),
    );
    for (const name of [assetName, 'download-run-macos.sh'])
        assert.equal(
            await readFile(path.join(released, name + '.sha256'), 'utf8'),
            `${selected(name).sha256}  ${name}\n`,
        );
    if (verify) {
        await verifyOfflineProcessReadback(path.join(sourceRoot, 'validation/macos-installer'), {
            version,
            sourceCommit,
            sourceTree,
            lane,
            artifacts,
            runId: GITHUB_RUN_ID,
            runAttempt: GITHUB_RUN_ATTEMPT,
        });
        return;
    }
    const taskRoot = await realpath(path.dirname(sourceRoot));
    const work = await mkdtemp(path.join(taskRoot, 'hub-mac-installer-inputs-'));

    const download = (name, limit) => {
        const output = path.join(work, name);
        execFileSync(
            '/usr/bin/curl',
            [
                '--fail',
                '--silent',
                '--show-error',
                '--location',
                '--proto',
                '=https',
                '--proto-redir',
                '=https',
                '--max-time',
                '180',
                '--max-filesize',
                String(limit),
                '--output',
                output,
                `https://github.com/${repository}/releases/download/v${priorVersion}/${name}`,
            ],
            { timeout: 185000 },
        );
        return output;
    };
    const priorZip = download(assetName, 200 * 1024 ** 2);
    const priorInfo = download(manifestName, 65536);
    const priorChecksum = download(assetName + '.sha256', 8192);
    const pin = prior[arch];
    assert.equal(await readFile(priorChecksum, 'utf8'), `${pin.zip}  ${assetName}\n`);

    async function inspectPackage(role, zip, info, identifiers) {
        const archive = await sampleMacArchive(zip);
        assert.equal(archive.sha256, identifiers.zip);
        const infoBytes = await readFile(info);
        assert.ok(infoBytes.length > 0 && infoBytes.length <= 65536);
        assert.equal(digest(infoBytes), identifiers.info);
        const manifest = validateMacManifest(JSON.parse(infoBytes), {
            arch,
            version: identifiers.version,
            commit: identifiers.commit,
            sha256: archive.sha256,
        });
        const folder = path.join(work, role);
        await mkdir(folder, { mode: 0o700 });
        execFileSync('/usr/bin/ditto', ['-x', '-k', zip, folder], { timeout: 120000 });
        const bundle = path.join(folder, 'Diagnostic Hub.app');
        execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle], {
            timeout: 90000,
        });
        const entries = await inventoryMacPayload(bundle);
        const identity = macPayloadIdentity(entries);
        assert.equal(identity.asarSHA256, manifest.asarSHA256);
        if (role === 'current') assert.deepEqual(identity, manifest.payloadIdentity);
        assert.deepEqual(await sampleMacArchive(zip), archive);
        const tree = path.join(work, role + '-inventory.json');
        const bytes = Buffer.from(JSON.stringify({ entries }) + '\n');
        await writeFile(tree, bytes, { flag: 'wx', mode: 0o600 });
        return {
            zip,
            info,
            tree,
            zipBytes: archive.bytes,
            zipSHA256: archive.sha256,
            infoSHA256: identifiers.info,
            treeSHA256: digest(bytes),
        };
    }
    const inputs = {
        current: await inspectPackage(
            'current',
            path.join(released, assetName),
            path.join(released, manifestName),
            {
                zip: selected(assetName).sha256,
                info: selected(manifestName).sha256,
                version,
                commit: sourceCommit,
            },
        ),
        prior: await inspectPackage('prior', priorZip, priorInfo, {
            ...pin,
            version: priorVersion,
            commit: LEGACY_V052_COMMIT,
        }),
    };
    const nonce = randomBytes(16).toString('hex');
    const root = path.join(taskRoot, 'diagnostic-hub-v060-macos-native-run-' + nonce);
    const approvalFile = path.join(work, 'hosted-run-context.json');
    const configuration = {
        'task-root': taskRoot,
        root,
        'source-root': sourceRoot,
        node: process.execPath,
        tsx: path.join(sourceRoot, 'node_modules/tsx/dist/loader.mjs'),
        playwright: path.join(sourceRoot, 'node_modules/@playwright/test/index.mjs'),
    };
    const pins = await Promise.all(
        macNativeSourcePins(configuration).map(async ({ role, path: file }) => {
            const { bytes, sha256 } = await hashFile(file);
            return { role, path: file, bytes, sha256 };
        }),
    );
    const began = Date.now();
    // The project workflow authorizes the isolated native actions. Independent release review
    // is separate from this local selection of the exact run and its input bytes.
    const approval = Buffer.from(
        JSON.stringify({
            operation: 'macos-native-installer-lifecycle',
            approved: true,
            nonce,
            root,
            sourceRoot,
            sourceCommit,
            sourceTree,
            windowMs,
            clockAllowanceMs: 0,
            minimumFreeBytes: 6 * 1024 ** 3,
            effects: NATIVE_EFFECTS,
            inputs,
            pins,
            issuedAt: new Date(began).toISOString(),
            expiresAt: new Date(began + windowMs).toISOString(),
        }) + '\n',
    );
    await writeFile(approvalFile, approval, { flag: 'wx', mode: 0o600 });
    const options = {
        ...configuration,
        approval: approvalFile,
        'approval-sha256': digest(approval),
        ...Object.fromEntries(
            Object.entries(inputs).flatMap(([role, entry]) =>
                ['zip', 'info', 'tree'].map((kind) => [`${role}-${kind}`, entry[kind]]),
            ),
        ),
    };
    const argv = [
        '--run',
        ...Object.entries(options).flatMap(([key, value]) => ['--' + key, value]),
    ];
    const result = await runMacNativeCLI(argv, {
        createEffects: async (...args) =>
            observeOfflineBoundary(await createMacNativeEffects(...args)),
        windowMs,
        exactHelper: true,
        hostedDiagnostics: true,
    });
    if (result.state.publicationComplete) {
        const output = path.join(sourceRoot, 'validation/macos-installer');
        await mkdir(output, { recursive: true, mode: 0o700 });
        const retained = [];
        async function retain(relative, source = path.join(root, relative)) {
            const destination = path.join(output, relative);
            assert.equal(await realpath(source), source);
            await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
            await copyFile(source, destination, constants.COPYFILE_EXCL);
            const { bytes, sha256 } = await hashFile(destination, relative);
            retained.push({ path: relative, bytes, sha256 });
        }
        for (const name of [
            'admission.json',
            'observation.json',
            'stages.json',
            'terminal-index.json',
        ])
            await retain('evidence/' + name);
        for (const name of (await readdir(path.join(root, 'evidence'))).sort())
            if (/^child-[0-9]+\.(stdout|stderr)$/.test(name)) await retain('evidence/' + name);
        for (const id of installerCases(lane)) {
            const directory = id.slice('macos-bundle:'.length) + '/evidence';
            const files = await readdir(path.join(root, directory)).catch((error) => {
                if (error.code !== 'ENOENT') throw error;
                return [];
            });
            for (const name of files.sort())
                if (/^(installed-payload-[0-9]+|app-[0-9]+-(prequit|closure))\.json$/.test(name))
                    await retain(directory + '/' + name);
        }
        if (result.state.actions.result.cases.some((item) => item.status === 'verified')) {
            const stagesFile = 'evidence/stages.json';
            const stageBytes = await readBoundedReceiptBytes(path.join(output, stagesFile), 65536);
            assert.equal(
                digest(stageBytes),
                retained.find((entry) => entry.path === stagesFile).sha256,
            );
            const stages = JSON.parse(stageBytes);
            assert.deepEqual(stages.context, { version, sourceCommit, sourceTree });
            assert.deepEqual(stages.nativeActionResults, result.state.actions.result);
            await checkRetainedMacInstallerActions(stages.nativeActionResults, {
                lane,
                fixtureParent: root,
                bundleIdentifier: 'dev.diagnostichub.desktop',
                current: result.state.admitted.packages.current,
                previous: result.state.admitted.packages.prior,
            });
        }
        const offline = result.state.actions.result.cases.find(
            (item) => item.id === 'macos-bundle:offline-launch',
        );
        if (offline.status === 'verified') {
            const shippingInfo = 'evidence/' + manifestName;
            await retain(shippingInfo, inputs.current.info);
            assert.deepEqual(retained.at(-1), {
                path: shippingInfo,
                bytes: selected(manifestName).bytes,
                sha256: selected(manifestName).sha256,
            });
            const paths = {
                prequit: 'offline-launch/evidence/app-1-prequit.json',
                closed: 'offline-launch/evidence/app-1-closure.json',
                installedPayload: 'offline-launch/evidence/installed-payload-1.json',
                shippingBuildInfo: shippingInfo,
            };
            const records = Object.fromEntries(
                Object.entries(paths).map(([role, file]) => [
                    role,
                    retained.find((entry) => entry.path === file),
                ]),
            );
            const offlineRecord = await produceMacOfflineLifecycle(
                {
                    version,
                    sourceCommit,
                    sourceTree,
                    lane,
                    runId: GITHUB_RUN_ID,
                    runAttempt: GITHUB_RUN_ATTEMPT,
                    artifacts,
                },
                records,
                (relative, maximum) =>
                    readBoundedReceiptBytes(path.join(output, relative), maximum),
            );
            const file = path.join(output, offlineRecord.lifecycleEvidence.path);
            await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
            await writeFile(file, offlineRecord.bytes, { flag: 'wx', mode: 0o600 });
            retained.push(offlineRecord.lifecycleEvidence);
        }
        await writeFile(
            path.join(output, 'hosted-installer-observation.json'),
            JSON.stringify({
                schemaVersion: 1,
                kind: 'macos-hosted-installer-observation',
                version,
                sourceCommit,
                sourceTree,
                lane,
                runId: GITHUB_RUN_ID,
                runAttempt: GITHUB_RUN_ATTEMPT,
                artifacts,
                priorVersion,
                priorCommit: LEGACY_V052_COMMIT,
                priorArchive: inputs.prior.zipSHA256,
                status: result.state.actions.result.status,
                releaseAcceptance: false,
                retained,
            }) + '\n',
            { flag: 'wx', mode: 0o600 },
        );
    }
    await finishMacNativeEntry(result);
}

await main();
