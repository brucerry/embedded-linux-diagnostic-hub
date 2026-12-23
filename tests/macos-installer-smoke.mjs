import assert from 'node:assert/strict';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, write as writeControlStatus } from 'node:fs';
import { inc } from 'semver';
import {
    mkdtemp,
    mkdir,
    readFile,
    writeFile,
    copyFile,
    rm,
    realpath,
    open,
    lstat,
    readdir,
} from 'node:fs/promises';
import { tmpdir, release as osRelease } from 'node:os';
import { fileURLToPath } from 'node:url';
import { digest, hashFile, laneFiles } from '../scripts/lib/staged-artifact-gate.mjs';
import {
    createMacInstallerObservation,
    publishMacInstallerObservation,
    assertMacInstallerHelperReturn,
    allocateMacInstallerFixture,
    macInstallerPublishRoot,
    macInstallerAllocationDiagnostic,
} from '../scripts/lib/macos-installer-observation.mjs';
import {
    inspectMacInstallPayload,
    inspectMacDistinctUpdate,
    updateCaseId,
    inspectMacBusyPayload,
    busyCaseId,
    ordinaryBusyKind,
    busyError,
    inspectMacRepairPayload,
    repairCaseId,
    repairMarker,
    repairMarkerText,
    repairProfileText,
    caseId as initialInstallCase,
} from '../scripts/lib/macos-install-payload-evidence.mjs';
import {
    sampleMacArchive,
    macPayloadIdentity,
    inventoryMacPayload,
} from '../scripts/lib/macos-payload-identity.mjs';
import path from 'node:path';
import http from 'node:http';
import { chromium, expect } from '@playwright/test';
import { zipSync, strToU8 } from 'fflate';
const standardFailureBranch = 'refs/heads/ci/v060-mac-original-standard-removal-20261223';
const macTrashNativeFailureStages = new Set([
    'arguments',
    'source-uid',
    'source-root-absolute',
    'source-root-syntax',
    'source-root-physical',
    'source-root-standardized',
    'source-root-resolved',
    'source-parent-canonical',
    'source-parent-prefix',
    'source-bundle-name',
    'source-parent-token',
    'source-parent',
    'trash-root-unavailable',
    'trash-root-canonical',
    'trash-root-object',
    'move-source-canonical',
    'move-source-object',
    'move-source-token',
    'move-volume-source',
    'move-volume-trash',
    'move-volume',
    'move-root-recheck',
    'move-callback-error',
    'move-mapping-count',
    'move-mapping-key',
    'move-destination-parent',
    'move-destination-canonical',
    'move-root-readback-object',
    'move-root-readback-token',
    'move-destination-object',
    'move-destination-token',
    'move-source-present',
    'receipt',
    'callback',
]);
const standardFailurePhases = new Set([
    ...Array.from(macTrashNativeFailureStages, (stage) => 'trash-native-' + stage),
    'trash-move-helper-close-unknown',
    'trash-move-helper-receipt',
    'entry',
    'fixture-allocation',
    'initial-install',
    'original-selection',
    'original-readback',
    'future-selection',
    'update-install',
    'update-readback',
    'reader-prepare',
    'reader-launch',
    'reader-attach',
    'reader-identity',
    'reader-window',
    'report-import',
    'report-readback',
    'reader-close',
    'trash-helper-admission',
    'trash-move',
    'trash-move-readback',
    'trash-restore',
    'trash-restore-readback',
    'evidence',
]);
const standardFailureDispositions = new Set(['failed', 'app-retained', 'trash-retained']);
let standardFailurePhase = 'entry';
let standardFailureSent = false;
function markMacStandardPhase(phase) {
    if (standardFailurePhases.has(phase)) standardFailurePhase = phase;
}
async function reportMacStandardFailure(disposition) {
    const env = process.env;
    if (standardFailureSent || !standardFailureDispositions.has(disposition) ||
        process.platform !== 'darwin' || env.HUB_MAC_STANDARD_REMOVAL !== '1' ||
        env.HUB_MAC_STANDARD_STATUS_FD !== '3' || env.GITHUB_REF !== standardFailureBranch ||
        env.GITHUB_EVENT_NAME !== 'push' || env.GITHUB_RUN_ATTEMPT !== '1' ||
        env.GITHUB_REPOSITORY !== 'brucerry/embedded-linux-diagnostic-hub' ||
        env.RUNNER_ENVIRONMENT !== 'github-hosted' || env.RUNNER_OS !== 'macOS')
        return;
    standardFailureSent = true; // No repeat even after a reporting failure or timeout.
    const bytes = Buffer.from('HUB_MAC_STANDARD_TRASH_REFUSED phase=' + standardFailurePhase +
        ' disposition=' + disposition + '\n', 'ascii');
    if (bytes.length > 128) return;
    await new Promise((resolve) => {
        const timer = setTimeout(resolve, 200);
        try {
            // Control FD only. No raw fixture errors, paths, stacks, streams or receipts.
            writeControlStatus(3, bytes, 0, bytes.length, null, () => {
                clearTimeout(timer);
                resolve();
            });
        } catch {
            clearTimeout(timer);
            resolve();
        }
    });
}
// Retained publication handles belong to this one invocation; failures do not delete files.
const originalRemovalProfile = Object.freeze({
    content: 'user data',
    bytes: 9,
    sha256: '52408ce928fcece4a50261fcbb1c3a1556b12bd3ad2c32ee0fd5a8d429b46193',
});
const originalRemovalReport = Object.freeze({
    bytes: 451,
    sha256: 'beec2535206567a035008dcb4299e97b50d617218900f6f967037e29e4eee5e0',
});

const publicationHandles = [];
const fixtureAllocations = [];
async function readOwnedMacFixtureFile(file,maxBytes) {
    assert.equal(await realpath(file),file);
    const start=await lstat(file,{bigint:true});
    assert.ok(start.isFile()&&!start.isSymbolicLink()&&start.uid===BigInt(process.getuid())&&
        start.nlink===1n&&(start.mode&0o777n)===0o600n&&start.size>0n&&start.size<=BigInt(maxBytes));
    const stable=x=>[x.dev,x.ino,x.mode,x.uid,x.nlink,x.size,x.mtimeNs,x.ctimeNs];
    const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try {
        assert.deepEqual(stable(await fd.stat({bigint:true})),stable(start));
        const bytes=Buffer.alloc(Number(start.size)+1);
        let n=0;
        while(n<bytes.length){
            const {bytesRead}=await fd.read(bytes,n,bytes.length-n,n);
            n+=bytesRead;
            if(!bytesRead)break;
        }
        assert.equal(n,Number(start.size));
        assert.deepEqual(stable(await fd.stat({bigint:true})),stable(start));
        assert.deepEqual(stable(await lstat(file,{bigint:true})),stable(start));
        const content=bytes.subarray(0,n);
        return {content,identity:{token:start.dev+':'+start.ino,bytes:n,sha256:digest(content),
            mode:Number(start.mode&0o777n),mtimeNs:String(start.mtimeNs),ctimeNs:String(start.ctimeNs)}};
    }finally{await fd.close();}
}
export async function runMacInstallerSmoke() {
    assert.equal(process.platform, 'darwin');
    const arch = process.arch;
    const { version } = JSON.parse(await readFile('package.json', 'utf8'));
    const original = JSON.parse(
        await readFile('release/macos-build-info-' + arch + '.json', 'utf8'),
    );
    // Actual immutable source/runtime/artifact bindings are required before fixture effects.
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
    const sourceCommit = git('rev-parse', 'HEAD');
    const sourceTree = git('rev-parse', 'HEAD^{tree}');
    assert.equal(
        git('status', '--porcelain', '--untracked-files=no'),
        '',
        'Commit the reviewed successor before native execution.',
    );
    assert.equal(original.commit, sourceCommit);
    assert.equal(original.version, version);
    if (process.env.GITHUB_SHA) assert.equal(process.env.GITHUB_SHA, sourceCommit);
    const context = { version, sourceCommit, sourceTree };
    const witnessEnabled = process.env.HUB_MAC_INITIAL_INSTALL_WITNESS === '1';
    const repairWitness = process.env.HUB_MAC_REPAIR_WITNESS === '1';
    const updateWitness = process.env.HUB_MAC_UPDATE_WITNESS === '1';
    const reportPreservation = process.env.HUB_MAC_REPORT_PRESERVATION === '1';
    const standardRemoval = process.env.HUB_MAC_STANDARD_REMOVAL === '1';
    const originalRemoval = process.env.HUB_MAC_ORIGINAL_REMOVAL === '1';
    if (standardRemoval) {
        assert.ok(reportPreservation);
        assert.equal(process.env.GITHUB_REF, standardFailureBranch);
    }
    if (originalRemoval) {
        assert.ok(standardRemoval && !updateWitness);
        assert.equal(process.env.GITHUB_REPOSITORY,'brucerry/embedded-linux-diagnostic-hub');
        assert.equal(process.env.GITHUB_EVENT_NAME,'push');
        assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
        assert.equal(process.env.RUNNER_OS,'macOS');
        assert.equal(process.env.RUNNER_ARCH,arch.toUpperCase());
        assert.equal(process.env.GITHUB_SHA,sourceCommit);
        assert.equal(process.env.GITHUB_WORKFLOW_SHA,sourceCommit);
        assert.equal(process.env.HUB_MAC_STANDARD_STATUS_FD,'3');
        assert.notEqual(process.getuid(),0);
    }
    if(reportPreservation){
        assert.ok(updateWitness !== originalRemoval);
        assert.equal(process.env.GITHUB_REF, standardRemoval ? standardFailureBranch : 'refs/heads/ci/v060-mac-report-preservation-20261223');
        assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
    }
    const offlineBusy = process.env.HUB_MAC_BUSY_WITNESS === '1';
    const ordinaryBusy = process.env.HUB_MAC_ORDINARY_BUSY_WITNESS === '1';
    const memoryWitness = process.env.HUB_MAC_STOCK_MEMORY_WITNESS === '1';
    const catalogMemory = process.env.HUB_MAC_CATALOG_MEMORY_WITNESS === '1';
    assert.ok(
        !catalogMemory || memoryWitness,
        'Catalog measurement requires ordinary memory mode.',
    );
    const busyWitness = offlineBusy || ordinaryBusy;
    assert.ok(
        [
            repairWitness,
            witnessEnabled,
            updateWitness,
            originalRemoval,
            offlineBusy,
            ordinaryBusy,
            memoryWitness,
        ].filter(Boolean).length <= 1,
        'Select at most one focused Mac witness.',
    );
    const runId = process.env.GITHUB_RUN_ID;
    const runAttempt = process.env.GITHUB_RUN_ATTEMPT;
    if (witnessEnabled || repairWitness || updateWitness || originalRemoval || busyWitness || memoryWitness) {
        assert.match(runId ?? '', /^[1-9][0-9]{0,31}$/);
        assert.match(runAttempt ?? '', /^[1-9][0-9]{0,31}$/);
    }
    const runtime = {
        platform: process.platform,
        arch,
        osRelease: osRelease(),
        node: process.versions.node,
        executable: process.execPath,
        executableSHA256: (await hashFile(process.execPath)).sha256,
    };
    const artifacts = await Promise.all(
        laneFiles(version, 'darwin-' + arch).map((name) =>
            hashFile(path.join('release', name), name),
        ),
    );
    assert.equal(original.arch, arch);
    const artifact = (name) => artifacts.find((item) => item.name === name);
    assert.equal(original.sha256, artifact('Diagnostic-Hub-macos-' + arch + '.zip').sha256);
    for (const item of artifacts.filter(
        (item) => item.name.endsWith('.zip') || item.name.endsWith('.sh'),
    ))
        assert.equal(
            await readFile(path.join('release', item.name + '.sha256'), 'utf8'),
            `${item.sha256}  ${item.name}\n`,
        );
    assert.equal(
        artifact('download-run-macos.sh').sha256,
        digest(await readFile('public/download-run-macos.sh')),
        'Execute the exact helper bound into the staged artifact catalog.',
    );
    const selectedOriginal = originalRemoval ? {
        schemaVersion: 1,
        kind: 'mac-standard-original-diagnostic-selection',
        scope: 'same-run-hosted-diagnostic-candidate',
        ...context,
        runId,
        runAttempt,
        lane: 'darwin-' + arch,
        artifacts,
        externalProfile: {bytes:originalRemovalProfile.bytes,sha256:originalRemovalProfile.sha256},
        externalReport: originalRemovalReport,
        releaseAcceptance: false,
    } : null;
    let checkOriginalSelection;
    if (selectedOriginal) {
        markMacStandardPhase('original-selection');
        const selection = process.env.HUB_MAC_ORIGINAL_SELECTION;
        assert.ok(selection && path.isAbsolute(selection));
        assert.equal(await realpath(selection),selection);
        const dir = await lstat(path.dirname(selection),{bigint:true});
        assert.ok(dir.isDirectory() && dir.uid===BigInt(process.getuid()) &&
            (dir.mode&0o777n)===0o700n);
        checkOriginalSelection=async()=>{
            const proof=await readOwnedMacFixtureFile(selection,8192);
            assert.deepEqual(JSON.parse(proof.content.toString('utf8')),selectedOriginal);
            return proof.identity;
        };
    }
    const selectedOriginalIdentity = checkOriginalSelection ? await checkOriginalSelection() : null;
    const observation = createMacInstallerObservation({
        context,
        runtime,
        artifacts,
        command: [process.execPath, ...process.execArgv, fileURLToPath(import.meta.url)],
        startedAt: new Date().toISOString(),
    });
    let root;
    const allocation = {
        allocation: 'unexecuted',
        allocatedPath: null,
        canonicalReturnedPath: null,
        canonicalRoot: null,
        canonicalization: 'unexecuted',
        failure: null,
    };
    fixtureAllocations.push(allocation);
    let failure;
    const start = (id) => observation.start(id, new Date().toISOString());
    const verified = () => observation.verify(new Date().toISOString());
    try {
        // The helper resolves its installation directory with pwd -P. Match that native contract.
        markMacStandardPhase('fixture-allocation');
        root = await allocateMacInstallerFixture(
            path.join(tmpdir(), 'hub-mac-installer-'),
            allocation,
            { mkdtemp, realpath },
        );
        const bin = path.join(root, 'bin');
        const fixture = path.join(root, 'fixture');
        const directory = path.join(root, 'Applications with spaces');
        const target = path.join(directory, 'Diagnostic Hub.app');
        await mkdir(bin);
        await mkdir(fixture);
        await mkdir(directory);
        const payload = 'Diagnostic-Hub-macos-' + arch + '.zip';

        await writeFile(
            path.join(fixture, 'release.json'),
            JSON.stringify({
                tag_name: 'v' + version,
                draft: false,
                target_commitish: original.commit,
            }),
        );
        const fixtureScript = path.join(root, 'curl.mjs');
        await writeFile(
            fixtureScript,
            [
                "import {copyFile,writeFile} from 'node:fs/promises';",
                "import path from 'node:path';",
                "const args=process.argv.slice(2); const url=args.find(v=>v.startsWith('https://')); const out=args[args.indexOf('-o')+1];",
                "const name=url.includes('api.github.com')?'release.json':decodeURIComponent(url.split('/').at(-1));",
                "if(process.env.HUB_FIXTURE_CASE==='download-failure' && name.endsWith('.zip')) {await writeFile(out,'partial');process.exit(22);}",
                'await copyFile(path.join(process.env.HUB_MAC_FIXTURE,name),out);',
            ].join('\n'),
        );
        async function shim(name, body) {
            await writeFile(path.join(bin, name), '#!/bin/bash\n' + body + '\n', { mode: 0o700 });
        }
        const shellQuote = (value) => "'" + value.replaceAll("'", "'\\''") + "'";
        await shim(
            'curl',
            'exec ' + shellQuote(process.execPath) + ' ' + shellQuote(fixtureScript) + ' "$@"',
        );
        await shim(
            'uname',
            'if [ "$1" = "-m" ] && [ -n "$HUB_FIXTURE_MACHINE" ]; then printf "%s\\n" "$HUB_FIXTURE_MACHINE"; else exec /usr/bin/uname "$@"; fi',
        );
        await shim(
            'sysctl',
            'if [ -n "$HUB_FIXTURE_ARM" ]; then printf "%s\\n" "$HUB_FIXTURE_ARM"; else exec /usr/sbin/sysctl "$@"; fi',
        );
        await shim(
            'open',
            'if [ "$HUB_FIXTURE_CASE" = launch-failure ]; then exit 1; fi\nexec /usr/bin/open "$@"',
        );
        await shim(
            'mv',
            'if [ "$HUB_FIXTURE_CASE" = interrupted ] && [[ "$1" == */extracted/Diagnostic\\ Hub.app ]]; then kill -TERM "$PPID"; exit 1; fi\nexec /bin/mv "$@"',
        );
        // Dialog responses below are explicit fixture consent, not native GUI acceptance.
        await shim(
            'osascript',
            'cat >/dev/null\nif [ "$HUB_FIXTURE_REVIEW" = cancel ]; then printf "cancel\\n"; elif [ "$4" = 1 ]; then printf "open\\n"; else printf "install\\n"; fi',
        );
        const env = {
            ...process.env,
            PATH: bin + ':' + process.env.PATH,
            HUB_MAC_FIXTURE: fixture,
            HUB_FIXTURE_CASE: '',
            HUB_FIXTURE_REVIEW: '',
            HUB_FIXTURE_MACHINE: '',
            HUB_FIXTURE_ARM: '',
        };
        const helper = path.resolve('public/download-run-macos.sh');
        function run(
            extraEnv = {},
            args = ['--no-launch'],
            expectedReturn = 'success',
            record = true,
            requestedVersion = version,
        ) {
            const result = spawnSync(
                '/bin/bash',
                [helper, '--version', 'v' + requestedVersion, '--directory', directory, ...args],
                {
                    env: { ...env, ...extraEnv },
                    encoding: 'utf8',
                    timeout: 120000,
                },
            );
            if (!record) return result;
            const fact = observation.helperReturn({
                command: [
                    '/bin/bash',
                    helper,
                    '--version',
                    'v' + version,
                    '--directory',
                    directory,
                    ...args,
                ],
                exitCode: result.status,
                signal: result.signal,
                error: result.error
                    ? result.error.code === 'ETIMEDOUT'
                        ? 'timeout'
                        : 'spawn-error'
                    : 'none',
                stdout: result.stdout ?? '',
                stderr: result.stderr ?? '',
                expectedReturn,
            });
            assertMacInstallerHelperReturn(fact);
            return result;
        }
        async function reset(info = original, bytes) {
            if (bytes) await writeFile(path.join(fixture, payload), bytes);
            else await copyFile(path.join('release', payload), path.join(fixture, payload));
            const sha256 = createHash('sha256')
                .update(await readFile(path.join(fixture, payload)))
                .digest('hex');
            await writeFile(
                path.join(fixture, payload + '.sha256'),
                sha256 + '  ' + payload + '\n',
            );
            await writeFile(
                path.join(fixture, 'macos-build-info-' + arch + '.json'),
                JSON.stringify({ ...info, sha256 }),
            );
        }
        start('package-shape');
        if (selectedOriginal) {
            // Copy the selected package without regenerating its metadata or checksum.
            for (const name of [payload,payload+'.sha256','macos-build-info-'+arch+'.json'])
                await copyFile(path.join('release',name),path.join(fixture,name),constants.COPYFILE_EXCL);
        } else await reset();
        const actualEntries = execFileSync(
            '/usr/bin/zipinfo',
            ['-1', path.join(fixture, payload)],
            {
                encoding: 'utf8',
            },
        )
            .trim()
            .split('\n');
        const bundleDirectories = actualEntries.filter(
            (entry) => entry.startsWith('Diagnostic Hub.app/') && entry.endsWith('/'),
        );
        assert.ok(
            bundleDirectories.length > 0,
            'Real ditto bundle must exercise normal directory markers.',
        );
        console.log(
            'Actual native ZIP directory regression entries:',
            JSON.stringify(bundleDirectories.slice(0, 12)),
        );
        const actualLinks = execFileSync('/usr/bin/zipinfo', ['-l', path.join(fixture, payload)], {
            encoding: 'utf8',
        })
            .split('\n')
            .filter((line) => line.startsWith('l'));
        console.log('Actual native ZIP link entries:', JSON.stringify(actualLinks.slice(0, 8)));
        verified();
        start('cancelled-review');
        let result = run({ HUB_FIXTURE_REVIEW: 'cancel' });
        assert.equal(result.status, 0, result.stderr + result.stdout);
        assert.match(result.stdout, /Setup cancelled/);
        assert.ok(!result.stdout.includes('Installed Diagnostic Hub'));
        await assert.rejects(readFile(path.join(target, 'Contents/Resources/app.asar')));
        verified();
        start('initial-install');
        const fixtureArchive = path.join(fixture, payload);
        const archive = artifact(payload);
        const helperArtifact = artifact('download-run-macos.sh');
        const observeInputs = async () => {
            const archiveInput = { name: payload, ...(await sampleMacArchive(fixtureArchive)) };
            const helperInput = await hashFile(helper, 'download-run-macos.sh');
            const manifestName='macos-build-info-' + arch + '.json';
            const manifestPath=path.join(fixture,manifestName);
            const fixtureManifest = JSON.parse(await readFile(manifestPath,'utf8'));
            if (selectedOriginal) {
                assert.deepEqual(await hashFile(manifestPath,manifestName),artifact(manifestName));
                assert.deepEqual(await hashFile(fixtureArchive+'.sha256',payload+'.sha256'),
                    artifact(payload+'.sha256'));
            }
            assert.deepEqual(fixtureManifest, original, 'Consumed fixture manifest differs.');
            assert.equal(
                await readFile(path.join(fixture, payload + '.sha256'), 'utf8'),
                archive.sha256 + '  ' + payload + '\n',
                'Fixture checksum differs from selected package.',
            );
            assert.deepEqual(archiveInput, archive, 'Fixture ZIP differs from selected package.');
            assert.deepEqual(
                helperInput,
                helperArtifact,
                'Executed helper differs from selected helper.',
            );
            return { archiveInput, helper: helperInput };
        };
        const inputs =
            witnessEnabled || repairWitness || updateWitness || originalRemoval || busyWitness || memoryWitness
                ? await observeInputs()
                : null;
        if (inputs) await assert.rejects(lstat(target), { code: 'ENOENT' });
        markMacStandardPhase('initial-install');
        result = run();
        assert.equal(result.status, 0, result.stderr + result.stdout);
        const previous = await readFile(path.join(target, 'Contents/Resources/app.asar'));
        if (witnessEnabled) {
            assert.deepEqual(
                await observeInputs(),
                inputs,
                'Installer inputs changed during execution.',
            );
            const lane = 'darwin-' + arch;
            const payloadIdentity = macPayloadIdentity(await inventoryMacPayload(target));
            const observation = {
                kind: 'macos-helper-install-payload/v1',
                initialBundleAbsent: true,
                installMode: 'fixture-mediated-no-launch',
                ...inputs,
                helperReturn: {
                    exitCode: result.status,
                    signal: result.signal,
                    error: result.error ? 'spawn-error' : null,
                },
                shippingBuildInfo: original,
                installedPayload: {
                    schemaVersion: 1,
                    kind: 'macos-installed-payload-sample',
                    caseId: initialInstallCase,
                    ...context,
                    archive,
                    payloadIdentity,
                    qualification: false,
                },
            };
            const verdict = inspectMacInstallPayload(
                observation,
                { id: initialInstallCase },
                { ...context, lane, artifacts },
            );
            const bytes = Buffer.from(
                JSON.stringify({
                    schemaVersion: 1,
                    kind: 'installer-case-observation',
                    ...context,
                    runId,
                    runAttempt,
                    lane,
                    caseId: initialInstallCase,
                    package: archive,
                    observation,
                }) + '\n',
            );
            assert.ok(bytes.length <= 128 * 1024);
            const evidence = path.join(root, 'initial-install-witness', 'cases', 'macos-bundle');
            await mkdir(evidence, { recursive: true, mode: 0o700 });
            const witness = path.join(evidence, 'install.json');
            await writeFile(witness, bytes, { flag: 'wx', mode: 0o600 });
            assert.ok(!/[\r\n]/.test(witness));
            if (process.env.GITHUB_ENV)
                await writeFile(
                    process.env.GITHUB_ENV,
                    'HUB_MAC_INITIAL_INSTALL_WITNESS_PATH=' + witness + '\n',
                    { flag: 'a' },
                );
            console.log(
                JSON.stringify({
                    macInitialInstallWitness: verdict,
                    bytes: bytes.length,
                    sha256: digest(bytes),
                    releaseAcceptance: false,
                }),
            );
        }
        const userData = path.join(root, 'user-data');
        await mkdir(userData,originalRemoval?{mode:0o700}:undefined);
        const profileFile=path.join(userData,'preserved.txt');
        if (originalRemoval)
            await writeFile(profileFile,originalRemovalProfile.content,{flag:'wx',mode:0o600});
        else await writeFile(profileFile,'user data');

        if (updateWitness || originalRemoval) {
            verified(); // Only the full-smoke initial-install stage was run.
            const { extractFile } = await import('@electron/asar');
            const token = (s) => s.dev + ':' + s.ino;
            const snapshotBundle = async () => {
                assert.equal(await realpath(target), target);
                const st = await lstat(target, { bigint: true });
                assert.ok(st.isDirectory() && !st.isSymbolicLink());
                const plistVersion = execFileSync(
                    '/usr/bin/plutil',
                    [
                        '-extract',
                        'CFBundleShortVersionString',
                        'raw',
                        '-o',
                        '-',
                        path.join(target, 'Contents/Info.plist'),
                    ],
                    { encoding: 'utf8', timeout: 5000 },
                ).trim();
                const asarVersion = JSON.parse(
                    extractFile(
                        path.join(target, 'Contents/Resources/app.asar'),
                        'package.json',
                    ).toString('utf8'),
                ).version;
                const rows = await inventoryMacPayload(target);
                assert.equal(token(await lstat(target, { bigint: true })), token(st));
                return { identity: { token: token(st), plistVersion, asarVersion }, rows };
            };
            const sampleProfile = async () => {
                const file = profileFile;
                if (originalRemoval) return (await readOwnedMacFixtureFile(file,128)).identity;
                assert.equal(await realpath(file), file);
                const st = await lstat(file, { bigint: true });
                assert.ok(st.isFile() && st.nlink === 1n);
                const bytes = await readFile(file);
                const end = await lstat(file, { bigint: true });
                for (const key of ['dev', 'ino', 'mode', 'size', 'mtimeNs', 'ctimeNs'])
                    assert.equal(st[key], end[key]);
                return { token: token(st), bytes: bytes.length, sha256: digest(bytes) };
            };
            // Only a synthetic archived diagnostic, never a user report or a new device request.
            const reportDirectory=path.join(root,'reports');
            const reportFile=path.join(reportDirectory,'preserved-diagnostic.json');
            let reportFixture,reportBefore,reportWitnessBytes;
            const sampleReport=async()=>{
                assert.equal(await realpath(reportFile),reportFile);
                const start=await lstat(reportFile,{bigint:true});
                assert.ok(start.isFile()&&!start.isSymbolicLink()&&start.uid===BigInt(process.getuid())&&
                    start.nlink===1n&&(start.mode&0o777n)===0o600n&&start.size>0n&&start.size<=65536n);
                const fd=await open(reportFile, constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
                try {
                    const info=await fd.stat({bigint:true});
                    const stable=x=>[x.dev,x.ino,x.mode,x.uid,x.nlink,x.size,x.mtimeNs,x.ctimeNs];
                    assert.deepEqual(stable(info),stable(start));
                    const bytes=Buffer.alloc(Number(start.size)+1);
                    let n=0;
                    while(n<bytes.length){const {bytesRead}=await fd.read(bytes,n,bytes.length-n,n);n+=bytesRead;if(!bytesRead)break;}
                    assert.equal(n,Number(start.size));
                    assert.deepEqual(stable(await fd.stat({bigint:true})),stable(start));
                    assert.deepEqual(stable(await lstat(reportFile,{bigint:true})),stable(start));
                    return {token:token(start),bytes:n,sha256:digest(bytes.subarray(0,n)),mode:Number(start.mode&0o777n),mtimeNs:String(start.mtimeNs),ctimeNs:String(start.ctimeNs)};
                }finally{await fd.close();}
            };
            if(reportPreservation){
                ({REPORT_IMPORT_A:reportFixture}=await import('./ui/fixtures/report-import-data.ts'));
                await mkdir(reportDirectory,{mode:0o700});
                assert.equal(await realpath(reportDirectory),reportDirectory);
                await writeFile(reportFile,JSON.stringify(reportFixture),{flag:'wx',mode:0o600});
                reportBefore=await sampleReport();
                if (selectedOriginal) {
                    assert.equal(reportBefore.bytes,selectedOriginal.externalReport.bytes);
                    assert.equal(reportBefore.sha256,selectedOriginal.externalReport.sha256);
                }
            }
            const first = await snapshotBundle();
            assert.deepEqual(macPayloadIdentity(first.rows), original.payloadIdentity);
            const beforeProfile = await sampleProfile();
            assert.deepEqual(await observeInputs(), inputs);
            if (selectedOriginal) {
                assert.equal(beforeProfile.bytes,selectedOriginal.externalProfile.bytes);
                assert.equal(beforeProfile.sha256,selectedOriginal.externalProfile.sha256);
                assert.equal(first.identity.plistVersion,version);
                assert.equal(first.identity.asarVersion,version);
                assert.equal(result.signal,null);
                assert.match(result.stdout,/^No launch requested\.$/m);
                await readReport(version);
                markMacStandardPhase('original-readback');
                assert.deepEqual(await snapshotBundle(),first);
                assert.deepEqual(await observeInputs(),inputs);
                for (const entry of artifacts)
                    assert.deepEqual(await hashFile(path.join('release',entry.name),entry.name),entry);
                assert.deepEqual(await checkOriginalSelection(),selectedOriginalIdentity);
                markMacStandardPhase('evidence');
                const witness={
                    kind:'mac-standard-original-removal-diagnostic', ...context, runId, runAttempt,
                    lane:selectedOriginal.lane, scope:selectedOriginal.scope, archive,
                    report:reportBefore, profile:beforeProfile, stockReader:true,ordinaryClose:true,
                    sameOriginalBundleRestored:true, releaseAcceptance:false,
                };
                const bytes=Buffer.from(JSON.stringify(witness)+'\n');
                assert.ok(bytes.length<=65536);
                const file=path.join(root,'standard-original-removal.json');
                await writeFile(file,bytes,{flag:'wx',mode:0o600});
                assert.deepEqual(await readFile(file),bytes);
                console.log('HUB_MAC_STANDARD_ORIGINAL_TRASH_CORRELATED releaseAcceptance=false');
                return;
            }
            markMacStandardPhase('future-selection');
            const futureRoot = path.resolve('release/update-fixture');
            assert.equal(await realpath(futureRoot), futureRoot);
            const futureFile = (name) => {
                assert.equal(path.basename(name), name);
                return path.join(futureRoot, name);
            };
            const verifyFutureFile = async (file) => {
                assert.equal(await realpath(file), file);
                const st = await lstat(file);
                assert.ok(st.isFile() && st.nlink === 1);
            };
            const catalogFile = futureFile('selection.json');
            await verifyFutureFile(catalogFile);
            const catalogBytes = await readFile(catalogFile);
            assert.ok(catalogBytes.length <= 8192);
            const selected = JSON.parse(catalogBytes.toString('utf8'));
            assert.equal(selected.sourceCommit, sourceCommit);
            assert.equal(selected.sourceTree, sourceTree);
            assert.equal(selected.baseVersion, version);
            assert.equal(selected.futureVersion, inc(version, 'patch'));
            assert.equal(selected.archive.name, payload);
            assert.equal(selected.manifest.name, 'macos-build-info-' + arch + '.json');
            const archiveFile = futureFile(payload);
            const futureManifest = futureFile(selected.manifest.name);
            const futureSum = futureFile(payload + '.sha256');
            for (const file of [archiveFile, futureManifest, futureSum])
                await verifyFutureFile(file);
            const tag = 'v' + selected.futureVersion;
            const status = (r) => ({
                exitCode: r.status,
                signal: r.signal,
                error: r.error ? 'spawn-error' : null,
            });
            const initialStatus = status(result);
            const sample = (version, archive, rows) => ({
                schemaVersion: 1,
                kind: 'macos-installed-payload-sample',
                caseId: updateCaseId,
                version,
                sourceCommit,
                sourceTree,
                archive,
                payloadIdentity: macPayloadIdentity(rows),
                qualification: false,
            });

            assert.deepEqual(
                { name: payload, ...(await sampleMacArchive(archiveFile)) },
                selected.archive,
            );
            assert.deepEqual(
                await hashFile(futureManifest, selected.manifest.name),
                selected.manifest,
            );
            await copyFile(archiveFile, fixtureArchive);
            await copyFile(futureManifest, path.join(fixture, selected.manifest.name));
            await copyFile(futureSum, path.join(fixture, payload + '.sha256'));
            await writeFile(
                path.join(fixture, 'release.json'),
                JSON.stringify({
                    tag_name: tag,
                    draft: false,
                    target_commitish: sourceCommit,
                }),
            );
            const observeFuture = async () => {
                assert.deepEqual(await readFile(catalogFile), catalogBytes);
                assert.equal(
                    await readFile(path.join(fixture, payload + '.sha256'), 'utf8'),
                    selected.archive.sha256 + '  ' + payload + '\n',
                );
                const archiveInput = { name: payload, ...(await sampleMacArchive(fixtureArchive)) };
                assert.deepEqual(archiveInput, selected.archive);
                const manifest = path.join(fixture, selected.manifest.name);
                assert.deepEqual(
                    await hashFile(manifest, selected.manifest.name),
                    selected.manifest,
                );
                const helperInput = await hashFile(helper, 'download-run-macos.sh');
                assert.deepEqual(helperInput, inputs.helper);
                return {
                    archiveInput,
                    helper: helperInput,
                    shippingBuildInfo: JSON.parse(await readFile(manifest, 'utf8')),
                };
            };
            const futureInputs = await observeFuture();
            assert.equal(futureInputs.shippingBuildInfo.version, selected.futureVersion);
            markMacStandardPhase('update-install');
            const upgraded = run({}, ['--no-launch'], 'success', false, selected.futureVersion);
            assert.deepEqual(status(upgraded), { exitCode: 0, signal: null, error: null });
            assert.match(upgraded.stdout, /^No launch requested\.$/m);
            markMacStandardPhase('update-readback');
            assert.deepEqual(await observeFuture(), futureInputs);
            const second = await snapshotBundle();
            if (reportPreservation) {
                await readReport(selected.futureVersion);
                const witness={kind:'mac-report-preservation-diagnostic',version,sourceCommit,sourceTree,runId,runAttempt,
                    baseArchive:archive,futureArchive:selected.archive,report:reportBefore,profile:beforeProfile,
                    stockReader:true,ordinaryClose:true,...(standardRemoval?{standardTrashRoundTrip:true}:{}),releaseAcceptance:false};
                const out=Buffer.from(JSON.stringify(witness)+'\n');
                assert.ok(out.length<=65536);
                reportWitnessBytes=out;
            }
            async function readReport(readerVersion) {
                assert.deepEqual(await sampleReport(),reportBefore);
                assert.deepEqual(await sampleProfile(),beforeProfile);
                markMacStandardPhase('reader-prepare');
                const { _electron, expect: check }=await import('@playwright/test');
                const executable=path.join(target,'Contents/MacOS/Diagnostic Hub');
                const asar=path.join(target,'Contents/Resources/app.asar');
                const readerHome=path.join(root,'report-reader-home');
                await mkdir(readerHome,{mode:0o700});
                const allowed=new Set(['PATH','TMPDIR','USER','LOGNAME','LANG','LC_ALL']);
                const appEnv=Object.fromEntries(Object.entries(process.env).filter(([k,v])=>allowed.has(k)&&typeof v==='string'));
                const ownedAPI = standardRemoval ? await import('./fixtures/macos-native-owned.ts') : null;
                const captures = path.join(root, 'standard-removal-observer');
                if (ownedAPI) await mkdir(captures,{mode:0o700});
                const ownedDesktop = ownedAPI ? new ownedAPI.OwnedDesktop({
                    executable,
                    profile:userData,
                    artifactsDir:captures,
                    offline:false,
                    env:{...appEnv,HOME:readerHome},
                    deadline:performance.now()+180000,
                }) : null;
                let owned=false,quitRequests=0,possibleOwnedApp=false;
                let normalClose;
                try{
                markMacStandardPhase('reader-launch');
                const desktop=ownedDesktop ?? await _electron.launch({executablePath:executable,args:['--user-data-dir='+userData],env:{...appEnv,HOME:readerHome},chromiumSandbox:true,timeout:30000});
                if (ownedDesktop) possibleOwnedApp=true; // Set before any possible process acquisition.
                const child=ownedDesktop ? ownedDesktop.launch() : desktop.process();
                const exited=ownedDesktop ? null : new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
                const closed=ownedDesktop ? null : new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));
                markMacStandardPhase('reader-attach');
                if (ownedDesktop) await ownedDesktop.attach();
                normalClose=async()=>{
                    assert.ok(owned && quitRequests===0);quitRequests++;
                    if (ownedDesktop) {
                        const prequit=ownedDesktop.snapshot();
                        assert.equal(prequit.pid, child.pid);
                        assert.equal(prequit.reason,null);
                        assert.equal(prequit.attachReturned,true);
                        for (const key of ['quitIntent','exitObserved','closeObserved']) assert.equal(prequit[key],false);
                        for (const key of ['genericPending','shutdownPending','mainPendingCount','publicationFDCount','mainPending']) assert.equal(prequit[key],0);
                        const receipt=path.join(captures,'standard-removal-prequit.json');
                        const bytes=Buffer.from(JSON.stringify({kind:'standard-removal-prequit',...context,runId,runAttempt,pid:child.pid})+'\n');
                        await writeFile(receipt,bytes,{flag:'wx',mode:0o600});
                        assert.equal(await realpath(receipt),receipt);
                        const first=await lstat(receipt,{bigint:true});
                        assert.ok(first.isFile()&&first.nlink===1n);
                        assert.deepEqual(await readFile(receipt),bytes);
                        const after=await lstat(receipt,{bigint:true});
                        for(const key of ['dev','ino','mode','size','mtimeNs','ctimeNs']) assert.equal(first[key],after[key]);
                        ownedDesktop.owner.preQuitReceiptVerified=true;
                        await ownedDesktop.normalQuit({disconnectRendererFirst:true});
                        const state=ownedDesktop.snapshot();
                        assert.equal(state.pid,child.pid);
                        assert.equal(state.reason,null);
                        assert.equal(state.exitCode,0);
                        assert.equal(state.signal,null);
                        assert.ok(state.exitObserved&&state.closeObserved&&state.quitScheduledAck&&state.quitComplete);
                        return;
                    }
                    let timer;
                    try{
                        const result=await Promise.race([(async()=>{
                            await desktop.evaluate(({app})=>{setImmediate(()=>app.quit());});
                            return {exit:await exited,close:await closed,quitRequests};
                        })(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('normal-close-unverified')),15000);})]);
                        assert.deepEqual(result,{exit:{code:0,signal:null},close:{code:0,signal:null},quitRequests:1});
                        return result;
                    }finally{clearTimeout(timer);}
                };
                    markMacStandardPhase('reader-identity');
                    const live=await desktop.evaluate(({app})=>({pid:process.pid,packaged:app.isPackaged,version:app.getVersion(),profile:app.getPath('userData'),executable:process.execPath,asar:app.getAppPath(),noSandbox:app.commandLine.hasSwitch('no-sandbox'),home:process.env.HOME}));
                    assert.ok(Number.isSafeInteger(child.pid)&&child.pid>0&&live.pid===child.pid);
                    assert.equal(live.packaged,true);assert.equal(live.version,readerVersion);assert.equal(live.home,readerHome);
                    assert.equal(live.profile,userData);assert.equal(await realpath(live.profile),userData);
                    assert.equal(live.executable,executable);assert.equal(await realpath(executable),executable);
                    assert.equal(live.asar,asar);assert.equal(await realpath(asar),asar);assert.equal(live.noSandbox,false);
                    owned=true;
                    markMacStandardPhase('reader-window');
                    const page=ownedDesktop ? await ownedDesktop.firstWindow() : await desktop.firstWindow({timeout:30000});
                    page.setDefaultTimeout(10000);
                    await check(page.getByText('NOT CONNECTED',{exact:true})).toBeVisible({timeout:30000});
                    markMacStandardPhase('report-import');
                    await page.getByLabel('Import diagnostic report',{exact:true}).setInputFiles(reportFile);
                    await check(page.getByText('IMPORTED REPORT',{exact:true})).toBeVisible();
                    await check(page.getByText('Snapshot: '+reportFixture.endpoint,{exact:true})).toBeVisible();
                    markMacStandardPhase('report-readback');
                    await page.locator('.primary-nav').getByRole('button',{name:/^Diagnostics \d+$/}).click();
                    await page.locator('.probe-card').filter({has:page.getByRole('heading',{name:'Kernel & architecture',exact:true})}).click();
                    const dialog=page.getByRole('dialog',{name:'Kernel & architecture',exact:true});
                    await check(dialog.getByText('Imported evidence',{exact:true})).toBeVisible();
                    assert.equal(await dialog.locator('.evidence-output').textContent(),reportFixture.results[0].stdout);
                    await check(dialog.getByText('Output was truncated. This report contains only the retained output.',{exact:true})).toBeVisible();
                    markMacStandardPhase('reader-close');
                    await normalClose();
                    if (standardRemoval) {
                        markMacStandardPhase('trash-helper-admission');
                        if (selectedOriginal) assert.deepEqual(await snapshotBundle(),first);
                        const helperPath = process.env.HUB_MAC_TRASH_HELPER;
                        assert.ok(helperPath && path.isAbsolute(helperPath));
                        assert.equal(await realpath(helperPath), helperPath);
                        const helperBefore = await hashFile(helperPath);
                        assert.equal(helperBefore.sha256, process.env.HUB_MAC_TRASH_HELPER_SHA256);
                        const token = (s) => String(BigInt.asUintN(32, s.dev)) + ':' + s.ino;
                        const originalParent = path.dirname(target);
                        const parentBefore = await lstat(originalParent, {bigint:true});
                        const bundleBefore = await lstat(target, {bigint:true});
                        const exactRows = await inventoryMacPayload(target);
                        const invoke = async (mode, extra=[]) => {
                            let timer, helper, observedClose=false;
                            try {
                                const bytes = await new Promise((resolve, reject) => {
                                    helper = spawn(helperPath, [
                                        mode, root, target, token(bundleBefore), token(parentBefore), ...extra,
                                    ], {shell:false, stdio:['ignore','pipe',mode === 'trash' ? 'pipe' : 'ignore']});
                                    const chunks=[];
                                    const nativeStatus=[];
                                    let nativeStatusBytes=0, nativeStatusInvalid=false, nativeStatusEnded=false;
                                    if (mode === 'trash') {
                                        // Retain only one bounded private helper status; keep draining
                                        // after overflow without turning bytes or transport into action.
                                        helper.stderr.on('data', (chunk) => {
                                            if (nativeStatusInvalid) return;
                                            nativeStatusBytes += chunk.length;
                                            if (nativeStatusBytes > 128) nativeStatusInvalid=true;
                                            else nativeStatus.push(chunk);
                                        });
                                        helper.stderr.once('error', () => { nativeStatusInvalid=true; });
                                        helper.stderr.once('end', () => { nativeStatusEnded=true; });
                                    }
                                    let helperExitOne=false;
                                    helper.once('exit', (code, signal) => {
                                        helperExitOne=code === 1 && signal === null;
                                    });
                                    let bytes=0;
                                    helper.stdout.on('data', (b) => {
                                        bytes += b.length;
                                        if (bytes > 4096) reject(Error('trash-helper-output-bound'));
                                        else chunks.push(b);
                                    });
                                    helper.stdout.once('error', () => reject(Error('trash-helper-output')));
                                    helper.once('error', () => reject(Error('trash-helper-spawn')));
                                    helper.once('close', (code,signal) => {
                                        observedClose=true;
                                        if (code === 0 && signal === null && bytes <= 4096) resolve(Buffer.concat(chunks));
                                        else {
                                            if (mode === 'trash') {
                                                markMacStandardPhase('trash-move-helper-close-unknown');
                                                if (helperExitOne && code === 1 && signal === null &&
                                                    nativeStatusEnded && !nativeStatusInvalid) {
                                                    const observed=Buffer.concat(nativeStatus).toString('latin1');
                                                    const prefix='MAC_STANDARD_TRASH_REFUSED ';
                                                    const stage=observed.slice(prefix.length, -1);
                                                    if (macTrashNativeFailureStages.has(stage) &&
                                                        observed === prefix + stage + '\n')
                                                        markMacStandardPhase('trash-native-' + stage);
                                                }
                                            }
                                            reject(Error('trash-helper-close'));
                                        }
                                    });
                                    timer=setTimeout(() => reject(Error('trash-helper-deadline')),15000);
                                });
                                try {
                                    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
                                } catch (error) {
                                    if (mode === 'trash') markMacStandardPhase('trash-move-helper-receipt');
                                    throw error;
                                }
                            } catch (error) {
                                if (helper && !observedClose) {
                                    clearTimeout(timer);
                                    try {
                                        await reportMacStandardFailure('trash-retained');
                                        console.error('HUB_MAC_STANDARD_TRASH_RETAINED_UNCONFIRMED');
                                    } finally {
                                        await ownedAPI.parkRetained({helper,root,target,mode});
                                    }
                                }
                                throw error;
                            } finally {
                                clearTimeout(timer);
                            }
                        };
                        markMacStandardPhase('trash-move');
                        const moved = await invoke('trash');
                        markMacStandardPhase('trash-move-readback');
                        assert.deepEqual(Object.keys(moved).sort(), ['kind','path','token','trashRootToken']);
                        assert.equal(moved.kind, 'owned-trash');
                        assert.equal(moved.token, token(bundleBefore));
                        assert.match(moved.trashRootToken,/^[0-9]+:[1-9][0-9]*$/);
                        assert.ok(path.isAbsolute(moved.path));
                        assert.equal(await realpath(moved.path), moved.path);
                        await assert.rejects(lstat(target), {code:'ENOENT'});
                        assert.equal(token(await lstat(moved.path,{bigint:true})), token(bundleBefore));
                        assert.deepEqual(await inventoryMacPayload(moved.path), exactRows);
                        assert.deepEqual(await sampleReport(), reportBefore);
                        assert.deepEqual(await sampleProfile(), beforeProfile);
                        markMacStandardPhase('trash-restore');
                        const restored = await invoke('restore',[moved.path,moved.trashRootToken]);
                        markMacStandardPhase('trash-restore-readback');
                        assert.deepEqual(restored,{kind:'owned-restore',token:token(bundleBefore)});
                        await assert.rejects(lstat(moved.path), {code:'ENOENT'});
                        assert.equal(token(await lstat(target,{bigint:true})), token(bundleBefore));
                        assert.equal(token(await lstat(originalParent,{bigint:true})), token(parentBefore));
                        assert.deepEqual(await inventoryMacPayload(target), exactRows);
                        assert.deepEqual(await hashFile(helperPath), helperBefore);
                    }
                    assert.deepEqual(await sampleReport(),reportBefore);
                    assert.deepEqual(await sampleProfile(),beforeProfile);
                    markMacStandardPhase('evidence');
                }catch(error){
                    if (standardRemoval && possibleOwnedApp) {
                        let retired=false;
                        try {
                            const state=ownedDesktop.snapshot();
                            retired=state.reason===null&&state.exitObserved===true&&state.closeObserved===true&&
                                state.exitCode===0&&state.signal===null&&state.quitScheduledAck===true&&state.quitComplete===true;
                        } catch {/* Unknown observation remains retained. */}
                        if (!retired) {
                            try {
                                await reportMacStandardFailure('app-retained');
                                console.error('HUB_MAC_STANDARD_APP_RETAINED_UNCONFIRMED');
                            } finally {
                                await ownedAPI.parkRetained({ownedDesktop,root,target});
                            }
                        }
                    }
                    if(!standardRemoval&&owned&&quitRequests===0)try{await normalClose();}catch{/* no force or second quit */}
                    throw error;
                }
            }
            const localRetainedStages = (await readdir(directory)).filter(
                (name) => name.startsWith('.DiagnosticHub-stage.') || name === 'previous.app',
            );
            const update = {
                kind: 'macos-helper-update-distinct-version/v1',
                installMode: 'fixture-mediated-no-launch',
                ...inputs,
                helperReturn: initialStatus,
                shippingBuildInfo: original,
                installedPayload: sample(version, archive, first.rows),
                future: {
                    installMode: 'fixture-mediated-no-launch',
                    ...futureInputs,
                    helperReturn: status(upgraded),
                    installedPayload: sample(selected.futureVersion, selected.archive, second.rows),
                },
                bundle: { before: first.identity, after: second.identity, localRetainedStages },
                externalProfile: { before: beforeProfile, after: await sampleProfile() },
                releaseAcceptance: false,
            };
            const lane = 'darwin-' + arch;
            const verdict = inspectMacDistinctUpdate(
                update,
                { id: updateCaseId },
                {
                    ...context,
                    lane,
                    artifacts,
                    futureMacSelection: selected,
                },
            );
            const bytes = Buffer.from(
                JSON.stringify({
                    schemaVersion: 1,
                    kind: 'installer-case-observation',
                    ...context,
                    runId,
                    runAttempt,
                    lane,
                    caseId: updateCaseId,
                    package: archive,
                    observation: update,
                }) + '\n',
            );
            assert.ok(bytes.length <= 128 * 1024);
            assert.ok(process.env.GITHUB_ENV);
            const evidence = path.join(root, 'update-witness', 'cases', 'macos-bundle');
            await mkdir(evidence, { recursive: true, mode: 0o700 });
            const witness = path.join(evidence, 'update-distinct-version.json');
            await writeFile(witness, bytes, { flag: 'wx', mode: 0o600 });
            assert.deepEqual(await readFile(witness), bytes);
            assert.ok(!/[\r\n]/.test(witness));
            await writeFile(
                process.env.GITHUB_ENV,
                'HUB_MAC_UPDATE_WITNESS_PATH=' + witness + '\n',
                { flag: 'a' },
            );
            console.log(
                JSON.stringify({
                    macDistinctUpdateWitness: verdict,
                    sha256: digest(bytes),
                    bytes: bytes.length,
                    releaseAcceptance: false,
                }),
            );
            if(reportPreservation){
                assert.ok(reportWitnessBytes);
                const file=path.join(root,'report-preservation.json');
                await writeFile(file,reportWitnessBytes,{flag:'wx',mode:0o600});
                assert.deepEqual(await readFile(file),reportWitnessBytes);
                console.log(standardRemoval ? 'HUB_MAC_STANDARD_TRASH_CORRELATED releaseAcceptance=false' : 'HUB_MAC_REPORT_PRESERVATION_CORRELATED releaseAcceptance=false');
            }
            return;
        }

        if (busyWitness || memoryWitness) {
            verified(); // Verify only the initial-install stage actually run.
            const { OwnedDesktop } = await import('./fixtures/macos-native-owned.ts');
            const exe = path.join(target, 'Contents/MacOS/Diagnostic Hub');
            const profile = path.join(root, 'owned-busy-profile');
            const home = path.join(root, 'owned-busy-home');
            const temp = path.join(root, 'owned-busy-temp');
            const captures = path.join(root, 'owned-busy-captures');
            for (const dir of [profile, home, temp, captures]) await mkdir(dir, { mode: 0o700 });
            const token = (s) => s.dev + ':' + s.ino;
            const bundle = async () => {
                assert.equal(await realpath(target), target);
                const s = await lstat(target, { bigint: true });
                assert.ok(s.isDirectory() && !s.isSymbolicLink());
                const payloadIdentity = macPayloadIdentity(await inventoryMacPayload(target));
                assert.deepEqual(payloadIdentity, original.payloadIdentity);
                assert.equal(token(await lstat(target, { bigint: true })), token(s));
                return { token: token(s), payloadIdentity };
            };
            const sampleProfile = async () => {
                const file = path.join(userData, 'preserved.txt');
                assert.equal(await realpath(file), file);
                assert.ok(!file.startsWith(target + path.sep));
                const before = await lstat(file, { bigint: true });
                assert.ok(before.isFile() && before.nlink === 1n);
                const bytes = await readFile(file);
                const after = await lstat(file, { bigint: true });
                for (const key of ['dev', 'ino', 'mode', 'size', 'mtimeNs', 'ctimeNs'])
                    assert.equal(after[key], before[key]);
                assert.equal(bytes.toString('utf8'), repairProfileText);
                return {
                    path: 'user-data/preserved.txt',
                    token: token(before),
                    bytes: bytes.length,
                    sha256: digest(bytes),
                };
            };
            const beforeBundle = await bundle();
            const beforeProfile = await sampleProfile();
            assert.deepEqual(await observeInputs(), inputs);
            const installed = {
                exitCode: result.status,
                signal: result.signal,
                error: result.error ? 'spawn-error' : null,
            };
            const desktop = new OwnedDesktop({
                executable: exe,
                profile,
                artifactsDir: captures,
                offline: offlineBusy,
                env: {
                    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
                    HOME: home,
                    TMPDIR: temp,
                    LANG: 'en_US.UTF-8',
                },
                deadline: performance.now() + 180000,
            });
            const catalogDriver = catalogMemory
                ? await import('./fixtures/macos-stock-catalog-memory.mjs')
                : null;
            const catalogFixture = catalogDriver
                ? await catalogDriver.seedCatalogMemoryFixture(profile)
                : null;
            let phase = 'spawn';
            try {
                console.log(JSON.stringify({ macBusyPhase: phase }));
                const child = desktop.launch();
                const pid = child.pid;
                assert.ok(Number.isSafeInteger(pid) && pid > 1);
                phase = 'attach';
                console.log(JSON.stringify({ macBusyPhase: phase }));
                await desktop.attach();
                phase = 'first-window';
                console.log(JSON.stringify({ macBusyPhase: phase }));
                const page = await desktop.firstWindow();
                await page.waitForURL('app://bundle/index.html', { timeout: 10000 });
                await expect(page.getByRole('heading', { name: 'Device overview' })).toBeVisible({
                    timeout: 10000,
                });
                const holding = async () => {
                    const state = desktop.snapshot();
                    const found = execFileSync('/usr/sbin/lsof', ['-t', exe], {
                        encoding: 'utf8',
                        timeout: 5000,
                        maxBuffer: 4096,
                    })
                        .trim()
                        .split('\n');
                    assert.deepEqual([...new Set(found)].map(Number), [pid]);
                    const info = await desktop.evaluate(({ app }) => ({
                        pid: process.pid,
                        packaged: app.isPackaged,
                        executable: process.execPath,
                        profile: app.getPath('userData'),
                        asar: app.getAppPath(),
                        version: app.getVersion(),
                    }));
                    assert.deepEqual(info, {
                        pid,
                        packaged: true,
                        executable: exe,
                        profile,
                        version,
                        asar: path.join(target, 'Contents/Resources/app.asar'),
                    });
                    assert.equal(state.pid, pid);
                    assert.equal(state.reason, null);
                    return {
                        pid,
                        kernelHandlePids: [pid],
                        exitObserved: state.exitObserved,
                        closeObserved: state.closeObserved,
                        quitIntent: state.quitIntent,
                        packagedAppIdentity: true,
                        profileBound: true,
                    };
                };
                let held, afterRefusal, whileRefusedBundle, whileRefusedProfile, busyReturn, memory;
                let catalogReading = null;
                try {
                    phase = 'owned-identity-before-refusal';
                    held = await holding();
                    if (memoryWitness) {
                        phase = 'owned-memory-one-checkpoint';
                        const { sampleOwnedMacMemory } =
                            await import('./fixtures/macos-stock-memory.mjs');
                        const sample = () =>
                            sampleOwnedMacMemory({
                                desktop,
                                probe: process.env.HUB_MAC_NATIVE_MEMORY_PROBE,
                                pid,
                                exe,
                                page,
                            });
                        if (catalogDriver && catalogFixture) {
                            phase = 'catalog-memory-baseline';
                            const baseline = await sample();
                            phase = 'catalog-refresh-and-read';
                            const workload = await desktop.owner.wait(
                                catalogDriver.runStockCatalogRead(page, catalogFixture),
                                'catalog-refresh-and-read',
                            );
                            phase = 'catalog-memory-after-reader-return';
                            memory = await sample();
                            for (const key of ['pid', 'startedEpochSeconds', 'startedMicroseconds'])
                                assert.equal(memory.nativeMain[key], baseline.nativeMain[key]);
                            catalogReading = { baseline, workload, settled: memory };
                        } else {
                            memory = await sample();
                        }
                        assert.deepEqual(await holding(), held);
                    } else {
                        phase = 'helper-busy-refusal';
                        const refused = run({}, ['--no-launch'], 'refusal', false);
                        busyReturn = {
                            exitCode: refused.status,
                            signal: refused.signal,
                            error: refused.error ? 'spawn-error' : null,
                            stderr: refused.stderr,
                            stdout: refused.stdout,
                        };
                        assert.deepEqual(busyReturn, {
                            exitCode: 1,
                            signal: null,
                            error: null,
                            stderr: busyError,
                            stdout: '',
                        });
                        phase = 'owned-identity-after-refusal';
                        afterRefusal = await holding();
                        assert.deepEqual(afterRefusal, held);
                        phase = 'held-bundle-and-profile-readback';
                        whileRefusedBundle = await bundle();
                        whileRefusedProfile = await sampleProfile();
                    }
                } catch (error) {
                    console.error(JSON.stringify({ macBusyInterruptedPhase: phase }));
                    throw error;
                } finally {
                    phase = 'normal-quit';
                    const prequit = desktop.snapshot();
                    assert.equal(prequit.pid, pid);
                    assert.equal(prequit.reason, null);
                    assert.equal(prequit.attachReturned, true);
                    assert.equal(prequit.quitIntent, false);
                    assert.equal(prequit.exitObserved, false);
                    assert.equal(prequit.closeObserved, false);
                    for (const key of [
                        'genericPending',
                        'shutdownPending',
                        'mainPendingCount',
                        'publicationFDCount',
                        'mainPending',
                    ])
                        assert.equal(prequit[key], 0);
                    const prequitPath = path.join(captures, 'busy-prequit.json');
                    const prequitBytes = Buffer.from(
                        JSON.stringify({
                            kind: 'diagnostic-mac-busy-prequit',
                            ...context,
                            runId,
                            runAttempt,
                            pid,
                            held: held ?? null,
                            afterRefusal: afterRefusal ?? null,
                            closure: prequit,
                        }) + '\n',
                    );
                    assert.ok(prequitBytes.length <= 8192);
                    await writeFile(prequitPath, prequitBytes, { flag: 'wx', mode: 0o600 });
                    assert.equal(await realpath(prequitPath), prequitPath);
                    const stamp = await lstat(prequitPath, { bigint: true });
                    assert.ok(stamp.isFile() && stamp.nlink === 1n);
                    assert.deepEqual(await readFile(prequitPath), prequitBytes);
                    const readback = await lstat(prequitPath, { bigint: true });
                    for (const key of ['dev', 'ino', 'mode', 'size', 'mtimeNs', 'ctimeNs'])
                        assert.equal(stamp[key], readback[key]);
                    desktop.owner.preQuitReceiptVerified = true;
                    console.log(
                        JSON.stringify({
                            macBusyPhase: 'normal-quit-guard-readback',
                            bytes: prequitBytes.length,
                            sha256: digest(prequitBytes),
                        }),
                    );
                    await desktop.normalQuit({
                        disconnectRendererFirst: ordinaryBusy || memoryWitness,
                    });
                }
                const state = desktop.snapshot();
                assert.equal(state.reason, null);
                assert.equal(state.pid, pid);
                phase = 'post-close-census';
                const matchingProcesses = () => {
                    const rows = execFileSync('/bin/ps', ['-ww', '-axo', 'pid=,command='], {
                        encoding: 'utf8',
                        timeout: 5000,
                        maxBuffer: 4 * 1024 * 1024,
                    })
                        .trim()
                        .split('\n');
                    assert.ok(rows.length > 0);
                    const related = [];
                    for (const row of rows) {
                        const match = /^\s*(\d+)\s+(\S.*)$/.exec(row);
                        if (!match) {
                            assert.match(row, /^\s*\d+\s*$/);
                            if (Number(row.trim()) === pid) related.push(pid);
                            continue;
                        }
                        if (
                            Number(match[1]) === pid ||
                            match[2].startsWith(target + '/') ||
                            match[2].includes('--user-data-dir=' + profile)
                        )
                            related.push(Number(match[1]));
                    }
                    return related;
                };
                await expect.poll(matchingProcesses, { timeout: 10000 }).toEqual([]);
                const closed = {
                    pid: state.pid,
                    exitObserved: state.exitObserved,
                    closeObserved: state.closeObserved,
                    exitCode: state.exitCode,
                    signal: state.signal,
                    quitIntent: state.quitIntent,
                    quitScheduledAck: state.quitScheduledAck,
                    quitComplete: state.quitComplete,
                    stdoutComplete: state.streams.stdoutComplete,
                    stderrComplete: state.streams.stderrComplete,
                    mainTransportClosed: state.mainTransportClosed,
                    rendererTransportClosed: state.rendererTransportClosed,
                    remainingRelatedPids: matchingProcesses(),
                };
                const closedBundle = await bundle();
                assert.deepEqual(await observeInputs(), inputs);
                const lane = 'darwin-' + arch;
                const shutdownEvents = state.facts.map((fact) => fact.event);
                const rendererClosed = shutdownEvents.indexOf(
                    'renderer-observer-closed-before-quit',
                );
                if (memoryWitness) {
                    phase = 'memory-checkpoint-verify-and-publish';
                    assert.ok(memory);
                    assert.ok(
                        rendererClosed >= 0 &&
                            rendererClosed < shutdownEvents.indexOf('normal-quit-intent'),
                    );
                    assert.deepEqual(closedBundle, beforeBundle);
                    assert.deepEqual(await sampleProfile(), beforeProfile);
                    assert.equal(closed.exitCode, 0);
                    assert.equal(closed.signal, null);
                    assert.ok(closed.quitComplete && closed.closeObserved && closed.exitObserved);
                    assert.deepEqual(closed.remainingRelatedPids, []);
                    if (catalogMemory) {
                        assert.ok(catalogReading && catalogFixture);
                        assert.deepEqual(await catalogFixture.indexes(), []);
                        assert.deepEqual(await catalogFixture.files(), catalogFixture.initialFiles);
                    }
                    const diagnostic = {
                        kind: catalogMemory
                            ? 'macos-stock-catalog-read-memory/v1'
                            : 'macos-stock-memory-capability/v1',
                        ...context,
                        runId,
                        runAttempt,
                        lane,
                        inputs,
                        installed,
                        payloadIdentity: closedBundle.payloadIdentity,
                        ...(catalogMemory ? { catalogReading } : { memory }),
                        held,
                        closed,
                        offlineQualified: false,
                        releaseAcceptance: false,
                    };
                    const bytes = Buffer.from(JSON.stringify(diagnostic) + '\n');
                    assert.ok(bytes.length <= 32768 && process.env.GITHUB_ENV);
                    const witness = path.join(captures, 'stock-memory-checkpoint.json');
                    await writeFile(witness, bytes, { flag: 'wx', mode: 0o600 });
                    assert.deepEqual(await readFile(witness), bytes);
                    assert.ok(!/[\r\n]/.test(witness));
                    await writeFile(
                        process.env.GITHUB_ENV,
                        'HUB_MAC_STOCK_MEMORY_PATH=' + witness + '\n',
                        { flag: 'a' },
                    );
                    console.log(
                        JSON.stringify({
                            macStockMemoryCheckpoint: catalogMemory
                                ? 'catalog-read-baseline-and-settled-unqualified'
                                : 'one-sample-unqualified',
                            lane,
                            nativeResidentAvailable: memory.nativeMain.residentBytes !== null,
                            rendererHeapAvailable: memory.ownedPageRendererHeap !== null,
                            bytes: bytes.length,
                            sha256: digest(bytes),
                            releaseAcceptance: false,
                        }),
                    );
                    return;
                }
                const busy = {
                    kind: ordinaryBusy ? ordinaryBusyKind : 'macos-helper-busy-owned-payload/v1',
                    ...(ordinaryBusy
                        ? {
                              offlineQualified: false,
                              rendererClosedBeforeQuit:
                                  rendererClosed >= 0 &&
                                  rendererClosed < shutdownEvents.indexOf('normal-quit-intent'),
                          }
                        : {}),
                    installMode: 'fixture-mediated-no-launch',
                    ...inputs,
                    helperReturn: installed,
                    shippingBuildInfo: original,
                    installedPayload: {
                        schemaVersion: 1,
                        kind: 'macos-installed-payload-sample',
                        caseId: busyCaseId,
                        ...context,
                        archive,
                        payloadIdentity: closedBundle.payloadIdentity,
                        qualification: false,
                    },
                    busyReturn,
                    held,
                    afterRefusal,
                    closed,
                    bundle: {
                        before: beforeBundle,
                        refused: whileRefusedBundle,
                        closed: closedBundle,
                    },
                    externalProfile: {
                        before: beforeProfile,
                        refused: whileRefusedProfile,
                        closed: await sampleProfile(),
                    },
                    releaseAcceptance: false,
                };
                phase = 'strict-validation-and-publication';
                const verdict = inspectMacBusyPayload(
                    busy,
                    { id: busyCaseId },
                    {
                        ...context,
                        lane,
                        artifacts,
                    },
                );
                const bytes = Buffer.from(
                    JSON.stringify({
                        schemaVersion: 1,
                        kind: 'installer-case-observation',
                        ...context,
                        runId,
                        runAttempt,
                        lane,
                        caseId: busyCaseId,
                        package: archive,
                        observation: busy,
                    }) + '\n',
                );
                assert.ok(bytes.length <= 128 * 1024);
                assert.ok(process.env.GITHUB_ENV);
                const evidence = path.join(root, 'busy-witness', 'cases', 'macos-bundle');
                await mkdir(evidence, { recursive: true, mode: 0o700 });
                const witness = path.join(evidence, 'busy-refusal.json');
                await writeFile(witness, bytes, { flag: 'wx', mode: 0o600 });
                assert.deepEqual(await readFile(witness), bytes);
                assert.ok(!/[\r\n]/.test(witness));
                await writeFile(
                    process.env.GITHUB_ENV,
                    'HUB_MAC_BUSY_WITNESS_PATH=' + witness + '\n',
                    {
                        flag: 'a',
                    },
                );
                console.log(
                    JSON.stringify({
                        macBusyWitness: verdict,
                        ...(ordinaryBusy ? { offlineQualified: false } : {}),
                        bytes: bytes.length,
                        sha256: digest(bytes),
                        releaseAcceptance: false,
                    }),
                );
                return;
            } catch (error) {
                const s = desktop.snapshot();
                console.error(
                    JSON.stringify({
                        macBusyDiagnostic: 'nonpass',
                        ...(ordinaryBusy ? { offlineQualified: false } : {}),
                        phase,
                        reason: s.reason,
                        pendingPhases: desktop.owner.diagnosticPendingPhases(),
                        attachTraffic: desktop.owner.attachTraffic,
                        nodeEndpointObserved: s.nodeEndpointObserved,
                        browserEndpointObserved: s.browserEndpointObserved,
                        attachReturned: s.attachReturned,
                        exitObserved: s.exitObserved,
                        closeObserved: s.closeObserved,
                        exitCode: s.exitCode,
                        signal: s.signal,
                        quitIntent: s.quitIntent,
                        quitScheduledAck: s.quitScheduledAck,
                        quitComplete: s.quitComplete,
                        stdoutBytes: s.streams.stdoutBytes,
                        stderrBytes: s.streams.stderrBytes,
                        facts: s.facts.map(({ event }) => event),
                        releaseAcceptance: false,
                    }),
                );
                throw error;
            }
        }
        if (repairWitness) {
            const token = (s) => s.dev.toString() + ':' + s.ino.toString();
            const bundleToken = async () => {
                assert.equal(await realpath(target), target);
                const s = await lstat(target, { bigint: true });
                assert.ok(s.isDirectory() && !s.isSymbolicLink());
                return token(s);
            };
            const sampleProfile = async () => {
                const file = path.join(userData, 'preserved.txt');
                assert.equal(await realpath(file), file);
                assert.ok(!file.startsWith(target + path.sep));
                const before = await lstat(file, { bigint: true });
                assert.ok(before.isFile() && before.nlink === 1n);
                const bytes = await readFile(file);
                const after = await lstat(file, { bigint: true });
                for (const key of ['dev', 'ino', 'mode', 'size', 'mtimeNs', 'ctimeNs'])
                    assert.equal(after[key], before[key]);
                assert.equal(bytes.toString('utf8'), repairProfileText);
                return {
                    path: 'user-data/preserved.txt',
                    token: token(after),
                    bytes: bytes.length,
                    sha256: digest(bytes),
                };
            };
            verified();
            const clean = await inventoryMacPayload(target);
            assert.deepEqual(macPayloadIdentity(clean), original.payloadIdentity);
            const before = await bundleToken();
            const beforeProfile = await sampleProfile();
            const markerPath = path.join(target, repairMarker);
            await writeFile(markerPath, repairMarkerText, { flag: 'wx', mode: 0o600 });
            const dirty = await inventoryMacPayload(target);
            assert.equal(await bundleToken(), before);
            const withoutMarker = dirty.filter(({ path }) => path !== repairMarker);
            assert.deepEqual(withoutMarker, clean);
            const [marker] = dirty.filter(({ path }) => path === repairMarker);
            assert.ok(marker);
            assert.deepEqual(await observeInputs(), inputs);
            result = run({}, ['--no-launch'], 'success', false);
            assert.equal(result.status, 0, result.stderr);
            assert.equal(result.signal, null);
            assert.equal(result.error, undefined);
            assert.match(result.stdout, /^No launch requested\.$/m);
            const after = await bundleToken();
            await assert.rejects(lstat(markerPath), { code: 'ENOENT' });
            const installedRows = await inventoryMacPayload(target);
            assert.deepEqual(installedRows, clean);
            assert.equal(await bundleToken(), after);
            assert.deepEqual(await observeInputs(), inputs);
            const lane = 'darwin-' + arch;
            const repair = {
                kind: 'macos-helper-repair-payload/v1',
                installMode: 'fixture-mediated-no-launch',
                ...inputs,
                helperReturn: {
                    exitCode: result.status,
                    signal: result.signal,
                    error: result.error ? 'spawn-error' : null,
                },
                shippingBuildInfo: original,
                installedPayload: {
                    schemaVersion: 1,
                    kind: 'macos-installed-payload-sample',
                    caseId: repairCaseId,
                    ...context,
                    archive,
                    payloadIdentity: macPayloadIdentity(installedRows),
                    qualification: false,
                },
                preRepair: {
                    inventory: macPayloadIdentity(dirty),
                    withoutMarker: macPayloadIdentity(withoutMarker),
                },
                replacedBundle: { before, after },
                marker: { ...marker, absentAfter: true },
                externalProfile: { before: beforeProfile, after: await sampleProfile() },
                releaseAcceptance: false,
            };
            const verdict = inspectMacRepairPayload(
                repair,
                { id: repairCaseId },
                {
                    ...context,
                    lane,
                    artifacts,
                },
            );
            const bytes = Buffer.from(
                JSON.stringify({
                    schemaVersion: 1,
                    kind: 'installer-case-observation',
                    ...context,
                    runId,
                    runAttempt,
                    lane,
                    caseId: repairCaseId,
                    package: archive,
                    observation: repair,
                }) + '\n',
            );
            assert.ok(bytes.length <= 128 * 1024);
            assert.ok(process.env.GITHUB_ENV);
            const evidence = path.join(root, 'repair-witness', 'cases', 'macos-bundle');
            await mkdir(evidence, { recursive: true, mode: 0o700 });
            const witness = path.join(evidence, 'repair.json');
            await writeFile(witness, bytes, { flag: 'wx', mode: 0o600 });
            assert.deepEqual(await readFile(witness), bytes);
            assert.ok(!/[\r\n]/.test(witness));
            await writeFile(
                process.env.GITHUB_ENV,
                'HUB_MAC_REPAIR_WITNESS_PATH=' + witness + '\n',
                { flag: 'a' },
            );
            console.log(
                JSON.stringify({
                    macRepairWitness: verdict,
                    bytes: bytes.length,
                    sha256: digest(bytes),
                    releaseAcceptance: false,
                }),
            );
            return; // This focused hosted lane never starts the busy-app fixture.
        }

        async function reject(label, extraEnv = {}, args = ['--no-launch']) {
            const result = run(
                extraEnv,
                args,
                extraEnv.HUB_FIXTURE_CASE === 'interrupted' ? 'term-trap' : 'refusal',
            );
            assert.notEqual(result.status, 0, label + ' must fail: ' + result.stdout);
            assert.deepEqual(
                await readFile(path.join(target, 'Contents/Resources/app.asar')),
                previous,
                label + ' replaced prior app',
            );
            assert.equal(await readFile(path.join(userData, 'preserved.txt'), 'utf8'), 'user data');
            assert.ok(
                !result.stdout.includes('Installed Diagnostic Hub'),
                label + ' claimed success',
            );
            console.log('Rejected ' + label + '; prior app and user data preserved.');
            return result;
        }
        verified();
        start('input-refusals');
        await reject('unsafe tag', {}, ['--version', '../unsafe', '--no-launch']);
        await reject('unsupported architecture', {
            HUB_FIXTURE_MACHINE: 'ppc',
            HUB_FIXTURE_ARM: '0',
        });
        await reject('interrupted download', {
            HUB_FIXTURE_CASE: 'download-failure',
        });
        await writeFile(
            path.join(fixture, payload + '.sha256'),
            '0'.repeat(64) + '  ' + payload + '\n',
        );
        await reject('corrupt checksum');
        for (const change of [
            { arch: arch === 'x64' ? 'arm64' : 'x64' },
            { version: '0.0.0' },
            { minimumMacOSVersion: '999.0.0' },
            { signature: 'Developer ID' },
            { asarSHA256: '0'.repeat(64) },
        ]) {
            await reset({ ...original, ...change });
            await reject('mismatched ' + Object.keys(change)[0]);
        }
        for (const entry of [
            '../outside',
            'Other.app/file',
            'Diagnostic Hub.app/../../outside',
            'Diagnostic Hub.app//outside',
            'Diagnostic Hub.app/./outside',
        ]) {
            await reset(original, zipSync({ [entry]: strToU8('unsafe') }));
            await reject('unsafe archive ' + entry);
        }
        await reset(
            original,
            zipSync({
                'Diagnostic Hub.app/escape': [
                    strToU8('/tmp/outside'),
                    { os: 3, attrs: 0xa1ff0000 },
                ],
            }),
        );
        await reject('escaping archive symlink');
        await reset(
            original,
            zipSync({
                'Diagnostic Hub.app/': [strToU8('__MACOSX'), { os: 3, attrs: 0xa1ff0000 }],
            }),
        );
        await reject('symlinked app root');
        await reset();
        verified();
        start('busy-refusal');
        const runningEnv = { ...process.env };
        delete runningEnv.ELECTRON_RUN_AS_NODE;
        const child = spawn(
            path.join(target, 'Contents/MacOS/Diagnostic Hub'),
            ['--user-data-dir=' + path.join(root, 'running-profile')],
            { env: runningEnv, stdio: 'ignore' },
        );
        try {
            const deadline = Date.now() + 15000;
            while (
                spawnSync('/usr/sbin/lsof', [
                    '-t',
                    path.join(target, 'Contents/MacOS/Diagnostic Hub'),
                ]).status !== 0
            ) {
                assert.equal(
                    child.exitCode,
                    null,
                    'Installed app exited before running-app check.',
                );
                if (Date.now() >= deadline) throw Error('Installed app did not start.');
                await new Promise((resolve) => setTimeout(resolve, 25));
            }
            const refused = await reject('running application');
            assert.match(refused.stderr, /Quit Diagnostic Hub/);
        } finally {
            const exited = new Promise((resolve) => child.once('exit', resolve));
            child.kill('SIGTERM');
            await Promise.race([
                exited,
                new Promise((_, reject) =>
                    setTimeout(() => reject(Error('Installed app did not quit.')), 5000),
                ),
            ]);
        }
        verified();
        start('interrupted-replacement');
        await reject('interrupted replacement', {
            HUB_FIXTURE_CASE: 'interrupted',
        });
        verified();
        start('launch-refusal-rollback');
        await reject('launch refusal rollback', { HUB_FIXTURE_CASE: 'launch-failure' }, []);
        verified();
        start('same-version-repair');
        if (arch === 'arm64') {
            result = run({
                HUB_FIXTURE_MACHINE: 'x86_64',
                HUB_FIXTURE_ARM: '1',
            });
            assert.equal(
                result.status,
                0,
                'Translated terminal must select native Apple Silicon: ' + result.stderr,
            );
        }
        result = run();
        assert.equal(result.status, 0, result.stderr);
        verified();
        start('installed-package-integrity');
        execFileSync(process.execPath, ['scripts/verify-macos-package.mjs', target, arch], {
            stdio: 'inherit',
        });
        if (process.env.GITHUB_ENV)
            await writeFile(
                process.env.GITHUB_ENV,
                'HUB_TEST_EXECUTABLE=' +
                    target +
                    '/Contents/MacOS/Diagnostic Hub\nHUB_MAC_INSTALLED_APP=' +
                    target +
                    '\n',
                { flag: 'a' },
            );
        verified();
        start('manual-helper-launch');
        // Exercise the real helper's normal LaunchServices request and independently observe the app.
        const reserve = http.createServer();
        await new Promise((resolve) => reserve.listen(0, '127.0.0.1', resolve));
        const debugPort = reserve.address().port;
        await new Promise((resolve) => reserve.close(() => resolve()));
        const launchProfile = path.join(root, 'manual-launch-profile');
        result = run({}, [
            '--',
            '--user-data-dir=' + launchProfile,
            '--remote-debugging-port=' + debugPort,
        ]);
        assert.equal(result.status, 0, result.stderr);
        assert.ok(result.stdout.includes('Launch requested; confirm'));
        assert.ok(result.stdout.includes(target));
        let receiver;
        try {
            await expect
                .poll(
                    async () => {
                        try {
                            return (await fetch('http://127.0.0.1:' + debugPort + '/json/version'))
                                .ok;
                        } catch {
                            return false;
                        }
                    },
                    { timeout: 30000 },
                )
                .toBe(true);
            receiver = await chromium.connectOverCDP('http://127.0.0.1:' + debugPort);
            const page = receiver.contexts()[0].pages()[0];
            await page.waitForURL('app://bundle/index.html');
            await expect(page.getByRole('heading', { name: 'Device overview' })).toBeVisible();
            const info = await page.evaluate(() => window.diagnosticHub.readUpdateInfo());
            assert.equal(info.currentVersion, version);
            assert.equal(info.currentPath, target);
            assert.equal(info.receipt, null);
            assert.equal(info.handoffConfirmed, false);
            console.log(
                JSON.stringify({
                    manualHelperLaunchObserved: true,
                    arch,
                    version,
                    installedBundle: info.currentPath,
                    automaticHandoffClaimed: false,
                    normalLaunchServices: true,
                }),
            );
            await page.evaluate(() => window.close()).catch(() => {});
        } finally {
            await receiver?.close().catch(() => {});
        }
        verified();
        start('fixture-teardown');
        await rm(bin, { recursive: true });
        await rm(fixture, { recursive: true });
        console.log(
            JSON.stringify({
                nativeFixtureAssertionsCompleted: true,
                nativeInstallerQualification: 'blocked',
                arch,
                version,
                source: original.commit,
                installedApp: target,
                remaining: 'Physical Mac and browser quarantine acceptance not claimed.',
            }),
        );

        verified();
        observation.complete(new Date().toISOString());
    } catch (error) {
        if (standardRemoval) throw error; // Never publish generic evidence or touch retained fixture.
        failure = error;
        observation.fail(new Date().toISOString());
    }
    if (macInstallerPublishRoot(allocation) !== null) {
        const evidenceDirectory = path.join(root, 'qualification');
        try {
            await mkdir(evidenceDirectory);
            const published = await publishMacInstallerObservation(observation, evidenceDirectory, {
                open,
                readFile,
                handles: publicationHandles,
            });
            console.log(
                JSON.stringify({
                    installerObservation: published,
                    nativeInstallerQualification: 'blocked',
                    processExitObserved: false,
                    fixtureDirectory: root,
                }),
            );
        } catch (publicationError) {
            process.stderr.write(
                macInstallerAllocationDiagnostic(
                    allocation,
                    'QUALIFICATION_PUBLICATION_FAILED',
                    true,
                ),
            );
            if (failure)
                throw new AggregateError(
                    [failure, publicationError],
                    'Fixture and evidence publication failed; retain partial artifacts.',
                );
            throw publicationError;
        }
    } else {
        process.stderr.write(
            macInstallerAllocationDiagnostic(
                allocation,
                allocation.failure ?? 'FIXTURE_CANONICALIZATION_FAILED',
                false,
            ),
        );
    }
    if (failure) throw failure;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        await runMacInstallerSmoke();
    } catch (error) {
        try { await reportMacStandardFailure('failed'); } catch { /* Keep the original refusal. */ }
        throw error;
    }
}
