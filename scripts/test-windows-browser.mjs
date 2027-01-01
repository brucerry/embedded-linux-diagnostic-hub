import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { batches, verifyBrowserCoverage } from './lib/windows-browser-coverage.mjs';

// One long-lived Chromium process has twice failed to load /src/main.tsx on Windows
// with ERR_NO_BUFFER_SPACE. Bound each browser lifetime without retrying any tests.
const cli = createRequire(import.meta.url).resolve('@playwright/test/cli');
const work = mkdtempSync(join(tmpdir(), 'hub-browser-'));
function run(name, ...args) {
    const report = join(work, name + '.json');
    execFileSync(
        process.execPath,
        [
            cli,
            'test',
            '--workers=1',
            '--retries=0',
            '--forbid-only',
            name === 'all' ? '--reporter=json' : '--reporter=list,json',
            ...args,
        ],
        {
            stdio: 'inherit',
            env: { ...process.env, CI: 'true', PLAYWRIGHT_JSON_OUTPUT_FILE: report },
        },
    );
    return JSON.parse(readFileSync(report, 'utf8'));
}
const list = run('all', '--list');
const reports = [];
for (let i = 1; i <= batches; i++) {
    console.log('Windows browser batch ' + i + '/' + batches);
    reports.push(
        run('batch-' + i, '--shard=' + i + '/' + batches, '--output=test-results/batch-' + i),
    );
}
console.log('Verified full Windows browser suite', verifyBrowserCoverage(list, reports));
