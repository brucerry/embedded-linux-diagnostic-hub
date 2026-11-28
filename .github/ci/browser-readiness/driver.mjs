import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { link, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { observeBrowserExit } from './observe.mjs';

const browserSHA256 = 'ded93a9c9a53a1ae040f08124badcca95c938e9d5015ff340c3b5538c41bf39e';
const allowedBrowserVersion = '153.0.8010.12';
const probeTitle = 'Owned browser retirement readiness';
async function sha(file) {
    const h = createHash('sha256');
    for await (const data of createReadStream(file)) h.update(data);
    return h.digest('hex');
}
function parseCgroup(text) {
    const match = /^0::(\/[A-Za-z0-9_./@-]+)\n?$/.exec(text);
    assert.ok(match && !match[1].split('/').includes('..'));
    return match[1];
}
function checkArguments(raw) {
    assert.ok(raw.length > 0 && raw.length < 65536);
    const argv = raw.toString('utf8').split('\0');
    assert.ok(!argv.some((arg) => /^--(?:no-sandbox|disable-setuid-sandbox)(?:=|$)/.test(arg)));
}
const ROOT = await realpath(process.argv[2]);
assert.equal(process.argv.length, 3);
const info = async (name, value) => {
    const pending = path.join(ROOT, name + '.complete');
    await writeFile(pending, JSON.stringify(value) + '\n', { flag: 'wx', mode: 0o600 });
    await link(pending, path.join(ROOT, name));
};
const phase = (name) => info('stage-' + name + '.json', { name });
await phase('driver-entered');
const group = parseCgroup(await readFile('/proc/self/cgroup', 'ascii'));
assert.match(group, /\/hub-browser-retirement-[a-f0-9]{16}\.service$/);
await phase('scope-verified');
const browserPath = path.join(ROOT, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
assert.equal(await realpath(browserPath), browserPath);
assert.equal(await sha(browserPath), browserSHA256);
const sdk = JSON.parse(await readFile(path.join(ROOT, 'node_modules/playwright-core/package.json'), 'utf8'));
assert.equal(sdk.version, '1.63.0');
await phase('input-pins-verified');
const { chromium } = await import(path.join(ROOT, 'node_modules/playwright-core/index.mjs'));
await phase('launch-requested');
let server;
try {
    server = await chromium.launchServer({
    host: '127.0.0.1', port: 0, headless: true, chromiumSandbox: true,
        executablePath: browserPath, timeout: 10000,
    });
} catch (error) {
    const detail = String(error?.message ?? '').slice(0, 8192);
    if (/No usable sandbox|Failed to move to new namespace|sandbox.*Operation not permitted/i.test(detail))
        await phase('sandbox-startup-refused');
    else if (/error while loading shared libraries|cannot open shared object file/i.test(detail))
        await phase('browser-library-unavailable');
    else
        await phase('browser-launch-rejected');
    throw error;
}
await phase('launch-returned');
const child = server.process();
const observer = observeBrowserExit(child);
assert.equal(await realpath('/proc/' + child.pid + '/exe'), browserPath);
assert.equal(parseCgroup(await readFile('/proc/' + child.pid + '/cgroup', 'ascii')), group);
checkArguments(await readFile('/proc/' + child.pid + '/cmdline'));
await phase('browser-identity-verified');
const client = await chromium.connect(server.wsEndpoint(), { timeout: 10000 });
assert.equal(client.version(), allowedBrowserVersion);
await phase('connected-version-verified');
const page = await client.newPage();
await page.goto('data:text/html,%3Ctitle%3EOwned%20browser%20retirement%20readiness%3C%2Ftitle%3E',
    { timeout: 5000 });
assert.equal(await page.title(), probeTitle);
await phase('page-observed');
await info('browser-ready.json', {
    scope: group, browserPID: child.pid, browserSHA256, sandboxRequested: true,
    noSandboxDisableFlags: true, inertPageObserved: true,
});
const deadline = process.hrtime.bigint() + 8000000000n;
for (;;) {
    try {
        assert.equal((await readFile(path.join(ROOT, 'normal-close-request'), 'ascii')), 'close\n');
        break;
    } catch (e) {
        if (e.code !== 'ENOENT' || process.hrtime.bigint() >= deadline) throw e;
    }
    await setTimeout(25);
}
const requested = observer.requestClose();
await server.close();
const observed = await observer.read();
await info('browser-exit.json', {
    requestNS: requested.toString(), observed, scope: group,
    browserSHA256, sandboxRequested: true, componentOnly: true,
});
