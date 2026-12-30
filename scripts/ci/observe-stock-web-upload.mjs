/** Observe startup from the stock website upload under an independent PID1 monitor. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium, firefox, webkit } from 'playwright';
import { waitForWebStartupControls } from '../lib/final-web-runtime.mjs';
import { openWebArchiveBytes } from '../lib/inner-archive-inspection.mjs';
import {
    observeLinuxWebRetirement,
    observeLinuxWebRuntimeDescendant,
    webRetirementFailureTag,
} from '../lib/linux-web-namespace-retirement.mjs';
import { readStockWebObserverInput, stockWebObserverDirectory } from './stock-web-handoff.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const prefix = '/archive/';
const engines = { chromium, firefox, webkit };
const mime = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
};
const [engine] = process.argv.slice(2);
let phase = 'cli-admission';

function member(url) {
    assert.ok(url.startsWith(prefix) && url.length < 8192);
    const encoded = url.slice(prefix.length).split('?')[0];
    const relative = decodeURIComponent(encoded) || 'index.html';
    assert.ok(!/[\\\x00-\x1f]/.test(relative));
    assert.ok(relative.split('/').every((part) => part && part !== '.' && part !== '..'));
    assert.equal(encodeURI(relative), encoded || 'index.html');
    return relative;
}

async function startup(page, browserVersion, selected, launcher) {
    const { archive, payload, source, cases } = selected.record;
    assert.equal(browserVersion, cases[engine].browserVersion);
    const contents = openWebArchiveBytes(selected.archiveBytes, { archive, payload });
    const rows = new Map(payload.map((entry) => [entry.path, entry]));
    const responses = new Map();
    const pending = new Set();
    const sockets = new Set();
    let failure,
        observedCount = 0,
        reservedBytes = 0;
    const fail = (error) => {
        failure ??= error;
    };
    const server = http.createServer((request, response) => {
        const url = request.url ?? '';
        if (request.method !== 'GET' || !url.startsWith(prefix)) {
            response.writeHead(404).end();
            return;
        }
        try {
            const relative = member(url);
            if (!rows.has(relative)) {
                response.writeHead(404).end();
                return;
            }
            response
                .writeHead(200, {
                    'Content-Type': mime[path.extname(relative)] ?? 'application/octet-stream',
                    'Cache-Control': 'no-store',
                })
                .end(contents.read(relative));
        } catch (error) {
            fail(error);
            response.writeHead(400).end();
        }
    });
    server.on('connection', (socket) => {
        const closed = new Promise((resolve) => socket.once('close', resolve));
        sockets.add(closed);
        void closed.then(() => sockets.delete(closed));
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const url = origin + prefix;
    let pageClosed = false;
    let runtimeDescendant = null;
    const read = (response) => {
        if (++observedCount > 4096) {
            fail(Error('Stock response observation exceeded its bound.'));
            return;
        }
        const readBody = async () => {
            assert.ok(response.url().startsWith(url));
            const relative = member(response.url().slice(origin.length));
            const expected = rows.get(relative);
            assert.ok(expected && response.status() === 200);
            reservedBytes += expected.bytes;
            assert.ok(reservedBytes <= 256 * 1024 ** 2);
            const data = await response.body();
            assert.equal(data.length, expected.bytes);
            assert.equal(hash(data), expected.sha256);
            responses.set(relative, expected);
        };
        const task = readBody()
            .catch(fail)
            .finally(() => pending.delete(task));
        pending.add(task);
    };
    const failedRequest = () => fail(Error('Stock Web request failed.'));
    page.on('response', read);
    page.on('pageerror', fail);
    page.on('crash', failedRequest);
    page.on('requestfailed', failedRequest);
    page.once('close', () => {
        pageClosed = true;
    });
    try {
        const response = await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
        assert.equal(response?.status(), 200);
        await waitForWebStartupControls(page);
        assert.equal(page.url(), url);
        while (pending.size) await Promise.all([...pending]);
        if (failure) throw failure;
        assert.ok(responses.has('index.html'));
        assert.ok([...responses.keys()].some((name) => name.endsWith('.js')));
        if (engine === 'webkit') {
            const browserRoot = path.dirname(webkit.executablePath());
            runtimeDescendant = await observeLinuxWebRuntimeDescendant(
                launcher,
                ['minibrowser-wpe', 'minibrowser-gtk'].map((name) =>
                    path.join(browserRoot, name, 'bin', 'MiniBrowser'),
                ),
            );
        } else {
            assert.equal(
                await fs.readlink(`/proc/${launcher.pid}/exe`),
                await fs.realpath(engines[engine].executablePath()),
                'The startup browser differs from the selected Playwright executable.',
            );
        }
    } finally {
        page.off('response', read);
        page.off('pageerror', fail);
        page.off('crash', failedRequest);
        page.off('requestfailed', failedRequest);
        try {
            await page.close();
        } finally {
            await Promise.all([...pending]);
            await new Promise((resolve, reject) =>
                server.close((error) => (error ? reject(error) : resolve())),
            );
            await Promise.all([...sockets]);
            contents.releaseBytes();
        }
    }
    assert.ok(pageClosed && page.isClosed());
    if (failure) throw failure;
    assert.equal(server.listening, false);
    assert.equal(sockets.size, 0);
    const final = await readStockWebObserverInput(process.cwd());
    assert.ok(final.archiveBytes.equals(selected.archiveBytes));
    assert.deepEqual(final.selection, selected.selection);
    return Buffer.from(
        JSON.stringify({
            kind: 'same-run-stock-web-startup/v1',
            engine,
            browserVersion,
            source,
            archive,
            uploadSelection: selected.selection,
            stockPortabilityCase: cases[engine],
            resources: [...responses.values()],
            runtimeDescendant,
            pageClosed,
            hostJoined: true,
            releaseAcceptance: false,
        }) + '\n',
    );
}

try {
    assert.equal(process.argv.length, 3);
    assert.ok(Object.hasOwn(engines, engine));
    const root = await fs.realpath(process.cwd());
    assert.equal(process.cwd(), root);
    const output = path.join(root, stockWebObserverDirectory);
    assert.equal(await fs.realpath(output), output);
    phase = 'selected-archive';
    const selected = await readStockWebObserverInput(root);
    const observed = await observeLinuxWebRetirement({
        engine,
        type: engines[engine],
        provisionalReaperChild: true,
        onPhase: (value) => {
            phase = value;
        },
        observe: (page, version, launcher) => startup(page, version, selected, launcher),
    });
    await fs.writeFile(path.join(output, engine + '-startup.json'), observed.startup, {
        flag: 'wx',
    });
    await fs.writeFile(
        path.join(output, engine + '-direct-browser.json'),
        JSON.stringify(observed.retirement) + '\n',
        { flag: 'wx' },
    );
} catch {
    process.exitCode = 1;
    console.error(webRetirementFailureTag(engine, phase));
}
