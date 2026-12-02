import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {readStableArtifactFile} from './lib/web-archive-producer.mjs';
import {selectHostedWebResourceInput} from './lib/hosted-web-resource-selection.mjs';

const [inputDirectory, independentReference, output] = process.argv.slice(2);
assert.equal(process.argv.length,5);
assert.ok(path.isAbsolute(inputDirectory) && path.isAbsolute(output));
const scratch = await fs.realpath(process.env.RUNNER_TEMP);
assert.equal(await fs.realpath(inputDirectory),inputDirectory);
assert.ok(inputDirectory.startsWith(scratch+path.sep));
assert.equal(path.dirname(output),inputDirectory);
assert.equal(path.basename(output),'resource-input-preflight.json');
assert.equal(await fs.realpath(process.cwd()),process.env.GITHUB_WORKSPACE);
const git = (...args) => execFileSync('git',args,{
    cwd:process.env.GITHUB_WORKSPACE,encoding:'utf8',timeout:8000,maxBuffer:65536,
}).trim();
const checkout = {commit:git('rev-parse','HEAD'),tree:git('rev-parse','HEAD^{tree}'),version:'0.6.0'};
const refFile=await fs.realpath(independentReference);
assert.equal(refFile,path.join(process.env.GITHUB_WORKSPACE,'.github/ci/web-standalone/expected-review-web-payload.json'));
const read = async (dir,name,cap) => (await readStableArtifactFile(dir,name,cap,fs)).bytes;
const ref=JSON.parse((await read(path.dirname(refFile),path.basename(refFile),65536)).toString('utf8'));
assert.equal(ref.kind,'private-web-payload-reference');
const name='Diagnostic-Hub-Web-0.6.0.zip';
const raw = {
    archiveBytes:await read(inputDirectory,name,128*1024**2),
    checksumBytes:await read(inputDirectory,name+'.sha256',1024),
    buildRecordBytes:await read(inputDirectory,'web-build.json',16*1024**2),
};
const {record}=selectHostedWebResourceInput({
    environment:process.env, checkout, raw, archivePin:ref.archive,
});
const f=await fs.open(output,'wx',0o600);
try {
    await f.writeFile(JSON.stringify(record)+'\n');
    await f.sync();
} finally { await f.close(); }
console.log('Verified same-job Web archive and resource input identity; no browser run or publication.');
