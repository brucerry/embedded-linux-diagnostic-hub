import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, lstat, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
    consumeInstallerLifecycleEvidence,
    INSTALLER_CASE_LIMIT,
} from '../lib/installer-lifecycle-evidence.mjs';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const packageName = 'Diagnostic-Hub-linux-x64.tar.gz';
const scope = Object.freeze({
    lifecycle: [
        'install',
        'offline-launch',
        'busy-refusal',
        'profile-report-preservation',
        'owned-integrations',
        'remove',
    ],
    repair: ['install', 'repair'],
    recovery: ['install', 'interrupted-recovery'],
});

async function readPinned(filename, limit, retain) {
    assert.equal(await realpath(filename), filename);
    const file = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
        const readStat = async () => {
            const v = await file.stat({ bigint: true });
            assert.ok(v.isFile() && v.nlink === 1n && v.size > 0n && v.size <= BigInt(limit));
            return [v.dev, v.ino, v.size, v.mtimeNs, v.ctimeNs];
        };
        const before = await readStat();
        const checksum = createHash('sha256'),
            pieces = [];
        let count = 0;
        for await (const bytes of file.createReadStream({ autoClose: false, start: 0 })) {
            count += bytes.length;
            assert.ok(count <= limit && BigInt(count) <= before[2]);
            checksum.update(bytes);
            if (retain) pieces.push(bytes);
        }
        assert.equal(BigInt(count), before[2]);
        assert.deepEqual(await readStat(), before);
        const current = await lstat(filename, { bigint: true });
        assert.ok(current.isFile() && current.nlink === 1n);
        assert.deepEqual(
            [current.dev, current.ino, current.size, current.mtimeNs, current.ctimeNs],
            before,
        );
        return {
            bytes: count,
            sha256: checksum.digest('hex'),
            ...(retain ? { raw: Buffer.concat(pieces, count) } : {}),
        };
    } finally {
        await file.close();
    }
}

/** Not the staged release qualification receipt: two isolated, real same-run install lineages. */
export async function collectLinuxFolderBatch(
    expected,
    readCase,
    { includeRecovery = false } = {},
) {
    const suites = [],
        ownerRefs = new Set();
    let installLineage;
    const roles = includeRecovery ? ['lifecycle', 'repair', 'recovery'] : ['lifecycle', 'repair'];
    for (const role of roles) {
        const bytesByPath = new Map();
        const cases = [];
        for (const name of scope[role]) {
            const file = 'cases/linux-folder/' + name + '.json';
            const bytes = await readCase(role, file);
            assert.ok(Buffer.isBuffer(bytes) && bytes.length <= INSTALLER_CASE_LIMIT);
            const ref = { path: file, bytes: bytes.length, sha256: digest(bytes) };
            bytesByPath.set(file, bytes);
            cases.push({ id: 'linux-folder:' + name, lifecycleEvidence: ref, evidence: [ref] });
        }
        const result = await consumeInstallerLifecycleEvidence(
            {
                schemaVersion: 2,
                kind: 'native-installer-lifecycle',
                runId: expected.runId,
                runAttempt: expected.runAttempt,
                cases,
            },
            expected,
            (file) => bytesByPath.get(file),
        );
        assert.equal(result.releaseAcceptance, false);
        assert.equal(result.status, 'installer-lifecycle-unqualified');
        for (const { status } of result.observations)
            assert.ok(typeof status === 'string' && status !== 'unsupported-native-case');
        const first = JSON.parse(bytesByPath.get(cases[0].lifecycleEvidence.path)).observation;
        const owner = first.lineage.owner.sha256;
        const packageLineage = [
            'manifest',
            'envelopeDescriptor',
            'normalizedEnvelopeManifest',
            'inventory',
        ].map((k) => first.lineage[k]);
        if (installLineage)
            assert.deepEqual(
                packageLineage,
                installLineage,
                'Same tar produced conflicting payload inventories.',
            );
        installLineage = packageLineage;
        assert.ok(
            !ownerRefs.has(owner),
            'Repair and removal must retain independently installed roots.',
        );
        ownerRefs.add(owner);
        suites.push({
            role,
            cases: cases.map((x) => x.lifecycleEvidence),
            observations: result.observations,
        });
    }
    return {
        schemaVersion: 1,
        kind: 'linux-folder-same-run-diagnostic-index',
        status: 'installer-lifecycle-unqualified',
        releaseAcceptance: false,
        sourceCommit: expected.sourceCommit,
        sourceTree: expected.sourceTree,
        runId: expected.runId,
        runAttempt: expected.runAttempt,
        version: expected.version,
        artifact: expected.artifacts[0],
        suites,
        unverified: [
            'distinct-version-update',
            ...(!includeRecovery ? ['interrupted-recovery'] : []),
            'profile-report-preservation-across-repair-and-update',
            'independent-release-review',
        ],
    };
}

async function main() {
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    assert.equal(process.env.GITHUB_REPOSITORY, 'brucerry/embedded-linux-diagnostic-hub');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
    assert.equal(process.platform, 'linux');
    assert.equal(process.arch, 'x64');
    const includeRecovery = process.argv[2] === '--include-recovery';
    assert.equal(process.argv.length, includeRecovery ? 3 : 2);
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
    const sourceCommit = git('rev-parse', 'HEAD'),
        sourceTree = git('rev-parse', 'HEAD^{tree}');
    assert.equal(sourceCommit, process.env.GITHUB_SHA);
    const { GITHUB_RUN_ID: runId, GITHUB_RUN_ATTEMPT: runAttempt } = process.env;
    assert.match(runId, /^[1-9][0-9]{0,31}$/);
    assert.equal(runAttempt, '1');
    const root = await realpath(process.cwd());
    const version = JSON.parse(
        (await readPinned(path.join(root, 'package.json'), 131072, true)).raw,
    ).version;
    const archive = path.join(root, 'release', packageName),
        bound = await readPinned(archive, 2147483648, false);
    const expected = {
        version,
        sourceCommit,
        sourceTree,
        runId,
        runAttempt,
        lane: 'linux-x64',
        artifacts: [{ name: packageName, ...bound }],
    };
    const output = path.join(
        root,
        'validation',
        'linux-folder-witness-' + runId + '-' + runAttempt,
    );
    const result = await collectLinuxFolderBatch(
        expected,
        async (role, relative) =>
            (await readPinned(path.join(output + '-' + role, relative), INSTALLER_CASE_LIMIT, true))
                .raw,
        { includeRecovery },
    );
    assert.deepEqual(await readPinned(archive, 2147483648, false), bound);
    await writeFile(output + '-diagnostic-index.json', JSON.stringify(result) + '\n', {
        flag: 'wx',
        mode: 0o600,
    });
    console.log('HUB_LINUX_FOLDER_SAME_RUN_DIAGNOSTIC_INDEX_VERIFIED');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
