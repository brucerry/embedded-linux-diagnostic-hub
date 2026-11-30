import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as fs from 'node:fs/promises';
import {parseWebArchiveBuildRecord, readStableArtifactFile} from '../../../scripts/lib/web-archive-producer.mjs';
import {verifyExpectedWebPayload} from './verify-payload.mjs';
import {inspectInnerArchive} from '../../../scripts/lib/inner-archive-inspection.mjs';

const [target, tree] = process.argv.slice(2);
const receiver = process.env.GITHUB_JOB === 'verify-unsigned-web';
if (receiver) assert.equal(process.env.GITHUB_REF,'refs/heads/review/v060-web-unsigned-transfer');
assert.ok(receiver || process.env.GITHUB_JOB === 'hosted-web');
const root = await fs.realpath(target);
const context = {scope:'web', version:'0.6.0', sourceCommit:process.env.GITHUB_SHA,
    sourceTree:tree, runId:process.env.GITHUB_RUN_ID, runAttempt:process.env.GITHUB_RUN_ATTEMPT,
    jobKey:receiver ? "hosted-web" : process.env.GITHUB_JOB};
const read = async (name, cap) => (await readStableArtifactFile(root, name, cap, fs)).bytes;
const bytes = await read('web-build.json', 16 * 1024 ** 2);
const record = parseWebArchiveBuildRecord(bytes, context);
const sidecar = await read(record.archive.name + '.sha256',1024);
assert.equal(sidecar.toString('ascii'),record.archive.sha256+'  '+record.archive.name+'\n');
assert.equal(createHash('sha256').update(sidecar).digest('hex'), record.checksum.sha256);
const archive = await read(record.archive.name,128 * 1024 ** 2);
assert.equal(archive.length,record.archive.bytes);
assert.equal(createHash('sha256').update(archive).digest('hex'), record.archive.sha256);
inspectInnerArchive(archive, record, 'web');
assert.equal(record.releaseAcceptance,false);
console.log('Exact hosted-run ZIP, checksum and build record passed same-job readback; not release acceptance.');

const expected = JSON.parse(await fs.readFile(new URL('./expected-review-web-payload.json', import.meta.url), 'utf8'));
const match = verifyExpectedWebPayload(archive, record, expected);
console.log(`Independent private baseline matched exact hosted ZIP and ${match.memberCount} file hashes; not release acceptance.`);
