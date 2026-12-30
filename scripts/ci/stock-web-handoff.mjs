/** Website upload and unprivileged browser inputs from one GitHub Actions run. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { GITHUB_METADATA_BYTES } from '../lib/github-metadata-json.mjs';
import { readStableArtifactFile } from '../lib/stable-artifact-file.mjs';
import {
    checkStockWebSource,
    inspectStockWebBuild,
    inspectStockWebServiceUpload,
    readSameRunStockWebBuild,
    stockRecordLimit,
    stockWebBytes,
    stockWebJSON,
    stockWebRepository,
    stockWebUploadNames,
    webArchiveLimit,
} from '../lib/same-run-stock-web.mjs';

const staged = 'validation/stock-web-handoff';
const buildName = 'stock-web-build.json';
const reportName = 'web-portability.json';
export const stockWebObserverDirectory = `${staged}/evidence`;
const read = async (root, name, maximum) =>
    (await readStableArtifactFile(root, name, maximum, fs)).bytes;
const ref = /^[1-9][0-9]{0,31}$/;
const sha = /^[a-f0-9]{64}$/;
const sourceCommit = '4b59749e3c3e3dc504ebdf0271349509853bd640';
const sourceTree = 'c05f124007c5668bbc13ff59b92d1cb022c6c96e';
const branch = 'refs/heads/ci/v060-web-same-run-4b59749';

function selectedSource(root, env, mode, version) {
    const git = (cwd, selection) =>
        execFileSync('/usr/bin/git', ['rev-parse', selection], {
            cwd,
            encoding: 'utf8',
        }).trim();
    assert.equal(env.GITHUB_EVENT_NAME, 'push');
    assert.equal(env.GITHUB_REF, branch);
    assert.equal(
        env.GITHUB_WORKFLOW_REF,
        `${stockWebRepository}/.github/workflows/v060-web-same-run.yml@${branch}`,
    );
    assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
    assert.equal(git(env.GITHUB_WORKSPACE, 'HEAD'), env.GITHUB_SHA);
    assert.equal(env.GITHUB_WORKFLOW_SHA, env.GITHUB_SHA);
    assert.equal(version, '0.6.0');
    if (mode === 'record') {
        assert.equal(root, path.join(env.GITHUB_WORKSPACE, 'candidate'));
        assert.equal(git(root, 'HEAD'), sourceCommit);
        assert.equal(git(root, 'HEAD^{tree}'), sourceTree);
    } else assert.equal(root, env.GITHUB_WORKSPACE);
    const result = checkStockWebSource({
        repository: env.GITHUB_REPOSITORY,
        commit: sourceCommit,
        tree: sourceTree,
        version,
        runId: env.GITHUB_RUN_ID,
        runAttempt: env.GITHUB_RUN_ATTEMPT,
    });
    assert.equal(env.RUNNER_ENVIRONMENT, 'github-hosted');
    return result;
}

async function selectedArchive(root, directory, source) {
    const file = `Diagnostic-Hub-Web-${source.version}.zip`;
    return {
        archiveBytes: await read(root, `${directory}/${file}`, webArchiveLimit),
        checksumBytes: await read(root, `${directory}/${file}.sha256`, 1024),
    };
}

async function observeBuild(root, source) {
    const site = path.join(root, 'dist-site');
    assert.equal(await fs.realpath(site), site);
    const entries = await fs.readdir(site, { recursive: true, withFileTypes: true });
    assert.ok(entries.length <= 4096);
    const payload = [];
    let total = 0;
    for (const entry of entries) {
        if (entry.isDirectory()) continue;
        assert.ok(entry.isFile());
        const file = path.relative(site, path.join(entry.parentPath, entry.name));
        const bytes = await read(site, file, 64 * 1024 ** 2);
        total += bytes.length;
        assert.ok(total <= 256 * 1024 ** 2);
        const { name: _name, ...rest } = stockWebBytes(file, bytes);
        payload.push({ path: file, ...rest });
    }
    payload.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
    const { archiveBytes, checksumBytes } = await selectedArchive(root, 'release', source);
    const report = await read(root, `test-results/${reportName}`, stockRecordLimit);
    const record = inspectStockWebBuild(source, archiveBytes, checksumBytes, report, payload);
    await fs.writeFile(path.join(root, 'test-results', buildName), stockWebJSON(record), {
        flag: 'wx',
    });
}

async function serviceUpload(id, token) {
    assert.match(id, ref);
    assert.ok(typeof token === 'string' && token.length > 0);
    const value = await fetch(
        `https://api.github.com/repos/${stockWebRepository}/actions/artifacts/${id}`,
        {
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
            headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` },
        },
    );
    assert.equal(value.status, 200);
    assert.ok(value.body);
    const parts = [];
    let length = 0;
    for await (const chunk of value.body) {
        length += chunk.length;
        assert.ok(length <= GITHUB_METADATA_BYTES);
        parts.push(Buffer.from(chunk));
    }
    return Buffer.concat(parts);
}

async function observedInput(root, source) {
    const { archiveBytes, checksumBytes } = await selectedArchive(
        root,
        `${staged}/package`,
        source,
    );
    const report = await read(root, `${staged}/build/${reportName}`, stockRecordLimit);
    const build = await read(root, `${staged}/build/${buildName}`, stockRecordLimit);
    const record = readSameRunStockWebBuild(source, archiveBytes, checksumBytes, report, build);
    return { archiveBytes, record, build, report };
}

async function selectUploads(root, source, env) {
    const active = await observedInput(root, source);
    const roleSelection = {
        package: { id: env.HUB_WEB_PACKAGE_ID, digest: env.HUB_WEB_PACKAGE_DIGEST },
        build: { id: env.HUB_WEB_BUILD_ID, digest: env.HUB_WEB_BUILD_DIGEST },
    };
    assert.notEqual(roleSelection.package.id, roleSelection.build.id);
    const destination = path.join(root, stockWebObserverDirectory);
    await fs.mkdir(destination, { mode: 0o700 });
    const uploads = {};
    for (const [role, selected] of Object.entries(roleSelection)) {
        assert.match(selected.id, ref);
        assert.equal(typeof selected.digest, 'string');
        const sha256 = selected.digest.replace(/^sha256:/, '');
        assert.match(sha256, sha);
        const expected = { name: stockWebUploadNames[role], id: selected.id, sha256 };
        const body = await serviceUpload(expected.id, env.GH_TOKEN);
        uploads[role] = inspectStockWebServiceUpload(body, source, expected, env.GITHUB_SHA);
        const carrier = await read(root, `${staged}/${role}-carrier.zip`, uploads[role].bytes);
        assert.deepEqual(stockWebBytes(expected.name, carrier), {
            name: expected.name,
            bytes: uploads[role].bytes,
            sha256,
        });
        await fs.writeFile(path.join(destination, `${role}-artifact-service.json`), body, {
            flag: 'wx',
        });
    }
    for (const [name, bytes] of [
        [buildName, active.build],
        [reportName, active.report],
    ])
        await fs.writeFile(path.join(destination, name), bytes, { flag: 'wx' });
    await fs.writeFile(
        path.join(destination, 'selection.json'),
        stockWebJSON({
            kind: 'same-run-stock-web-upload-selection/v1',
            source,
            workflowCommit: env.GITHUB_SHA,
            uploads,
            records: [
                stockWebBytes(buildName, active.build),
                stockWebBytes(reportName, active.report),
            ],
            releaseAcceptance: false,
        }),
        { flag: 'wx' },
    );
}

export async function readStockWebObserverInput(root) {
    const raw = await read(root, `${stockWebObserverDirectory}/selection.json`, stockRecordLimit);
    const value = JSON.parse(raw.toString('utf8'));
    assert.equal(value.kind, 'same-run-stock-web-upload-selection/v1');
    assert.equal(value.releaseAcceptance, false);
    assert.equal(value.source.commit, sourceCommit);
    assert.equal(value.source.tree, sourceTree);
    const active = await observedInput(root, checkStockWebSource(value.source));
    assert.deepEqual(value.records, [
        stockWebBytes(buildName, active.build),
        stockWebBytes(reportName, active.report),
    ]);
    for (const role of ['package', 'build']) {
        const service = await read(
            root,
            `${stockWebObserverDirectory}/${role}-artifact-service.json`,
            GITHUB_METADATA_BYTES,
        );
        assert.deepEqual(
            inspectStockWebServiceUpload(
                service,
                value.source,
                value.uploads[role],
                value.workflowCommit,
            ),
            value.uploads[role],
        );
    }
    return { ...active, selection: stockWebBytes('selection.json', raw) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const mode = process.argv[2];
    try {
        assert.equal(process.argv.length, 3);
        assert.ok(['record', 'select'].includes(mode));
        const root = await fs.realpath(process.cwd());
        const { version } = JSON.parse(
            (await read(root, 'package.json', stockRecordLimit)).toString('utf8'),
        );
        const source = selectedSource(root, process.env, mode, version);
        if (mode === 'record') await observeBuild(root, source);
        else await selectUploads(root, source, process.env);
        console.log(`Stock Web ${mode} completed; release acceptance remains false.`);
    } catch {
        console.error(`Stock Web ${['record', 'select'].includes(mode) ? mode : 'entry'} refused.`);
        process.exitCode = 1;
    }
}
