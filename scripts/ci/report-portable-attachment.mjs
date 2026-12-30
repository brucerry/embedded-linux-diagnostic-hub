import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const [trace, output, exitCode] = process.argv.slice(2);
assert.match(exitCode, /^\d+$/);
const raw = await readFile(trace, 'utf8');
assert.ok(Buffer.byteLength(raw) <= 512 * 1024);
const report = {
    kind: 'windows-portable-native-attachment-trace-summary',
    launcherObserved: /<launched>\s+pid=\d+/.test(raw),
    mainInspectorAdvertised: /Debugger listening on ws:\/\/127\.0\.0\.1:/i.test(raw),
    rendererEndpointAdvertised: /DevTools listening on ws:\/\/127\.0\.0\.1:/i.test(raw),
    timedOut: /Timeout 30000ms exceeded/.test(raw),
    normalExit: exitCode === '0',
    runId: process.env.GITHUB_RUN_ID,
    commit: '4b59749e3c3e3dc504ebdf0271349509853bd640',
};
await writeFile(output, JSON.stringify(report, null, 2) + '\n', {flag:'wx'});
console.log(JSON.stringify(report));
