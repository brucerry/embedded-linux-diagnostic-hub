import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants, promises as fs, realpathSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const branch = 'refs/heads/ci/v060-windows-assisted-install-integration-detail-20261223';
const env = process.env;
assert.equal(env.GITHUB_REF, branch);
assert.equal(env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
assert.equal(env.GITHUB_EVENT_NAME, 'push');
assert.equal(process.platform, 'win32');
assert.equal(process.arch, 'x64');
assert.match(env.GITHUB_RUN_ID ?? '', /^[1-9][0-9]*$/);
assert.match(env.GITHUB_SHA ?? '', /^[a-f0-9]{40}$/);
assert.equal(env.GITHUB_WORKFLOW_SHA, env.GITHUB_SHA);
const parent = path.join(env.GITHUB_WORKSPACE, 'authority-compile-' + env.GITHUB_RUN_ID + '-1');
const cwd = path.join(parent, 'source');
assert.equal(process.cwd().toLowerCase(), cwd.toLowerCase());
assert.equal(realpathSync.native(cwd).toLowerCase(), cwd.toLowerCase());
assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), env.GITHUB_SHA);

const [phase] = process.argv.slice(2);
assert.equal(process.argv.length, 3);
assert.ok(phase === 'bundle' || phase === 'stage' || phase === 'verify-inventory');
const leaf = 'windows-setup-process-identity.exe';
const helper = path.join(parent, 'build', leaf);
assert.equal(realpathSync.native(helper).toLowerCase(), helper.toLowerCase());
const stat = await fs.lstat(helper);
assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 &&
    stat.size >= 256 && stat.size <= 1024 * 1024);
const bytes = await fs.readFile(helper);
assert.equal(bytes.length, stat.size);
assert.equal(bytes.readUInt16LE(0), 0x5a4d);
const pe = bytes.readUInt32LE(0x3c);
assert.ok(pe >= 64 && pe + 26 <= bytes.length);
assert.equal(bytes.readUInt32LE(pe), 0x00004550);
assert.equal(bytes.readUInt16LE(pe + 4), 0x8664);
assert.equal(bytes.readUInt16LE(pe + 24), 0x020b);
assert.ok((bytes.readUInt16LE(pe + 22) & 0x2000) === 0);
const sha = createHash('sha256').update(bytes).digest('hex');
const witness = path.join(parent, 'build', 'identity-build-pin.txt');
const main = path.join(cwd, 'dist-electron', 'main.cjs');
assert.match(env.GITHUB_RUN_ID ?? '', /^[1-9][0-9]{0,20}$/);
if (phase === 'bundle') {
    const baseline = await fs.lstat(main);
    assert.ok(baseline.isFile() && !baseline.isSymbolicLink() && baseline.nlink === 1);
    await build({
        entryPoints: ['electron/main.ts'],
        outfile: 'dist-electron/main.cjs',
        bundle: true, platform: 'node', format: 'cjs', external: ['electron', 'ssh2'],
        define: {
            HUB_DIAGNOSTIC_IDENTITY_SHA: JSON.stringify(sha),
            HUB_DIAGNOSTIC_SETUP_NATIVE_BUSY: 'true',
            HUB_DIAGNOSTIC_SETUP_RUN: JSON.stringify(env.GITHUB_RUN_ID),
        },
        logLevel: 'silent',
    });
    assert.ok((await fs.readFile(main)).includes(Buffer.from(sha, 'ascii')));
    await fs.writeFile(witness, sha + '\n', { flag: 'wx', mode: 0o600 });
} else {
    assert.equal(await fs.readFile(witness, 'ascii'), sha + '\n');
    const resources = path.join(cwd, 'release', 'win-unpacked', 'resources');
    assert.equal(realpathSync.native(resources).toLowerCase(), resources.toLowerCase());
    const asar = createRequire(import.meta.url)('@electron/asar');
    const fromArchive = asar.extractFile(path.join(resources, 'app.asar'), 'dist-electron/main.cjs');
    assert.ok(fromArchive.equals(await fs.readFile(main)));
    assert.ok(fromArchive.includes(Buffer.from(sha, 'ascii')));
    const destination = path.join(resources, leaf);
    if (phase === 'stage')
        await fs.writeFile(destination, bytes, { flag: 'wx', mode: constants.S_IRUSR | constants.S_IWUSR });
    assert.equal(realpathSync.native(destination).toLowerCase(), destination.toLowerCase());
    const copied = await fs.lstat(destination);
    assert.ok(copied.isFile() && !copied.isSymbolicLink() && copied.nlink === 1 &&
        copied.size === bytes.length && (await fs.readFile(destination)).equals(bytes));
    if (phase === 'verify-inventory') {
        const descriptor = path.join(resources, '..', 'diagnostic-hub-setup-payload.json');
        const descriptorStat = await fs.lstat(descriptor);
        assert.ok(descriptorStat.isFile() && !descriptorStat.isSymbolicLink() &&
            descriptorStat.nlink === 1 && descriptorStat.size > 0 &&
            descriptorStat.size <= 16 * 1024 * 1024);
        const descriptorBytes = await fs.readFile(descriptor);
        assert.equal(descriptorBytes.length, descriptorStat.size);
        const manifest = JSON.parse(descriptorBytes.toString('utf8'));
        assert.equal(manifest.sourceCommit, env.GITHUB_SHA);
        assert.equal(manifest.layout, 'windows-nsis');
        assert.equal(manifest.platform, 'win32');
        assert.equal(manifest.arch, 'x64');
        assert.equal(manifest.version, '0.6.0');
        assert.equal(manifest.entryPoint, 'Diagnostic Hub.exe');
        const expectedPath = 'resources/' + leaf;
        const selected = manifest.files.filter((row) => row.path.toLowerCase() === expectedPath);
        assert.deepEqual(selected, [{ kind: 'file', path: expectedPath, bytes: bytes.length, sha256: sha }]);
        const infoPath = path.join(cwd, 'release', 'Diagnostic-Hub-Windows-x64-Setup.exe.info.json');
        const infoStat = await fs.lstat(infoPath);
        assert.ok(infoStat.isFile() && !infoStat.isSymbolicLink() && infoStat.nlink === 1 &&
            infoStat.size > 0 && infoStat.size <= 16 * 1024);
        const info = JSON.parse(await fs.readFile(infoPath, 'utf8'));
        assert.equal(info.commit, env.GITHUB_SHA);
        assert.equal(info.payloadManifestSHA256, createHash('sha256').update(descriptorBytes).digest('hex'));
    }
}
