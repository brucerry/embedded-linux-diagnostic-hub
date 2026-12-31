import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { webFunctionalVersions } from '../lib/web-functional-reports.mjs';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const name = 'Diagnostic-Hub-Web-' + version + '.zip';
const bytes = await readFile('release/' + name);
const archive = {
    name,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
};
const reports = await Promise.all(
    ['normal', 'forced'].map(async (mode) => {
        const report = JSON.parse(
            await readFile('validation/web-portability/' + mode + '.json', 'utf8'),
        );
        return webFunctionalVersions(report, archive, mode);
    }),
);
assert.deepEqual(reports[0], reports[1]);
console.log(
    JSON.stringify({ archive, browserVersions: reports[0], gcModes: ['normal', 'forced'] }),
);
