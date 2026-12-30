import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    readStagedMacRuntimeBinding,
    recordStagedMacInstallMarker,
    validateStagedMacRuntimeBinding,
} from '../../candidate/scripts/lib/staged-mac-runtime.mjs';
import { hashFile, readBoundedJSON } from '../../candidate/scripts/lib/staged-artifact-gate.mjs';

const source = '4b59749e3c3e3dc504ebdf0271349509853bd640';
const tree = 'c05f124007c5668bbc13ff59b92d1cb022c6c96e';
const lane = process.platform + '-' + process.arch;
const candidate = await realpath(fileURLToPath(new URL('../../candidate', import.meta.url)));
assert.equal(await realpath(process.cwd()), candidate);
assert.equal(process.env.LANE, lane);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', timeout: 10000 }).trim();
assert.equal(git('rev-parse', 'HEAD'), source);
assert.equal(git('rev-parse', 'HEAD^{tree}'), tree);
assert.equal(git('status', '--porcelain', '--untracked-files=no'), '');

const temporary = await realpath(process.env.RUNNER_TEMP);
const custody = await readBoundedJSON(path.join(temporary, 'staged-native-custody.json'), 65536);
assert.equal(custody.kind, 'staged-archive-custody');
assert.equal(custody.lane, lane);
assert.equal(custody.sourceCommit, source);
assert.equal(custody.sourceTree, tree);
assert.equal(custody.readbackRunId, Number(process.env.GITHUB_RUN_ID));
assert.equal(custody.readbackAttempt, Number(process.env.GITHUB_RUN_ATTEMPT));
assert.equal(custody.readbackWorkflowCommit, process.env.GITHUB_SHA);
const release = path.join(candidate, 'release');
const artifacts = await Promise.all(
    Object.keys(custody.files).sort().map((name) => hashFile(path.join(release, name), name)),
);
for (const { name, bytes, sha256 } of artifacts) {
    assert.deepEqual({ bytes, sha256 }, custody.files[name]);
}

const evidence = path.join(temporary, 'staged-native-observation');
const directory = path.join(evidence, lane);
await mkdir(directory, { recursive: true, mode: 0o700 });
const observed = [];
const execute = (args, env = {}) => {
    execFileSync(process.execPath, args, {
        env: { ...process.env, ...env },
        stdio: 'inherit',
        timeout: 420000,
    });
};
async function observe(id, executable, asset, extra = {}) {
    const file = path.join(directory, id + '.json');
    assert.equal(await realpath(executable), executable);
    execute(['--import', 'tsx', 'tests/staged-artifact-native.mts'], {
        HUB_STAGED_ASSET: asset,
        HUB_STAGED_IDENTITY: file,
        HUB_TEST_EXECUTABLE: executable,
        ...extra,
    });
    const actual = await readBoundedJSON(file, 65536);
    assert.equal(actual.asset, asset);
    assert.equal(actual.version, custody.version);
    assert.equal(actual.platform + '-' + actual.arch, lane);
    assert.ok(actual.packaged && actual.sandbox && actual.osSandboxed && actual.contextsSeparated && actual.pageNodeAbsent);
    observed.push({ id, asset, identity: await hashFile(file, lane + '/' + path.basename(file)) });
    return actual;
}

async function appRunFromArchive(archive) {
    const unpack = await mkdtemp(path.join(temporary, 'hub-staged-tar-'));
    const tar = (args) => execFileSync('tar', args, { encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 ** 2 });
    for (const line of tar(['-tvzf', archive]).trim().split('\n')) assert.match(line, /^[d-]/);
    for (const name of tar(['-tzf', archive]).trim().split('\n')) {
        assert.ok(name && !name.startsWith('/') && !name.includes('\\') && !name.split('/').includes('..'));
    }
    tar(['--no-same-owner', '--no-same-permissions', '-xzf', archive, '-C', unpack]);
    const roots = [unpack, ...(await readdir(unpack)).map((name) => path.join(unpack, name))];
    const menus = [];
    for (const root of roots) {
        const asar = path.join(root, 'resources/app.asar');
        const launch = path.join(root, 'AppRun');
        const entries = await Promise.all([stat(asar).catch(() => null), stat(launch).catch(() => null)]);
        if (entries.every((entry) => entry?.isFile())) menus.push(launch);
    }
    assert.equal(menus.length, 1, 'Require one AppRun with the complete extracted payload.');
    return menus[0];
}

if (lane === 'win32-x64') {
    const asset = 'Diagnostic-Hub.exe';
    await observe('portable-runtime', path.join(release, asset), asset);
} else if (lane === 'linux-x64') {
    const appImage = 'Diagnostic-Hub-linux-x64.AppImage';
    const tarball = 'Diagnostic-Hub-linux-x64.tar.gz';
    const executable = path.join(release, appImage);
    await chmod(executable, 0o755);
    await observe('appimage-runtime', executable, appImage, { HUB_TEST_APPIMAGE: '1' });
    const launcher = await appRunFromArchive(path.join(release, tarball));
    await observe('folder-runtime', launcher, tarball);
} else {
    assert.match(lane, /^darwin-(?:x64|arm64)$/);
    const output = path.join(directory, 'installed-environment.txt');
    execute(['tests/macos-installer-smoke.mjs'], {
        GITHUB_ENV: output,
        GITHUB_SHA: source,
        HUB_MAC_ARCH: process.arch,
    });
    const expected = {
        lane, version: custody.version, sourceCommit: source, sourceTree: tree,
        runId: process.env.GITHUB_RUN_ID, runAttempt: process.env.GITHUB_RUN_ATTEMPT, artifacts,
    };
    const marker = await recordStagedMacInstallMarker(evidence, expected);
    const installer = { id: 'bundle-helper-installer', status: 'passed', exitCode: 0, signal: null, evidence: [marker] };
    const receipt = { cases: [installer] };
    expected.macRuntimeBinding = await readStagedMacRuntimeBinding(release, evidence, receipt, expected);
    const actual = await observe(
        'installed-runtime', expected.macRuntimeBinding.executable, 'Diagnostic-Hub-macos-' + process.arch + '.zip',
    );
    validateStagedMacRuntimeBinding(actual, expected, receipt);
}
await writeFile(path.join(directory, 'runtime-observation.json'), JSON.stringify({
    kind: 'frozen-staged-native-runtime-observation',
    lane, sourceCommit: source, sourceTree: tree, version: custody.version,
    producingRunId: custody.producingRunId, carrier: custody.carrier,
    runId: process.env.GITHUB_RUN_ID, runAttempt: process.env.GITHUB_RUN_ATTEMPT,
    observerCommit: process.env.GITHUB_SHA, observed, releaseAcceptance: false,
}) + '\n', { flag: 'wx' });
