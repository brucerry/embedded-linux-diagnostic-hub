import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { open, readFile, readdir, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { chromium, expect, firefox, webkit, type Page } from '@playwright/test';
import { openWebArchiveBytes } from '../scripts/lib/inner-archive-inspection.mjs';
import { PRODUCT_SOAK_TIMING } from '../scripts/lib/product-soak-contract.mjs';
import { observeStagedSoak } from '../scripts/lib/staged-soak-window.mjs';
import { ProcessSampler } from './fixtures/memory-resource-processes.ts';
import {
    automationCaptureTarget,
    exercisePackagedAutomation,
} from './fixtures/packaged-automation-workload.ts';
import { observePageCollection } from './fixtures/packaged-gc-probe.ts';
import { packagedWebGateway } from './fixtures/packaged-web-gateway.ts';
import {
    clearStagedCaptures,
    readBrowserDownload,
    stagedAssetHash,
} from './fixtures/staged-workload.ts';

const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const prefix = '/staged/diagnostic-hub/';
const formats = ['svg', 'png', 'pdf'] as const;

async function serveArchive(file: string, expected: string) {
    const zip = await readFile(file);
    const archive = { name: path.basename(file), bytes: zip.length, sha256: hash(zip) };
    assert.equal(archive.sha256, expected);
    const directory = path.resolve('dist-site');
    const entries = await readdir(directory, { recursive: true, withFileTypes: true });
    const payload = [];
    for (const entry of entries) {
        if (entry.isDirectory()) continue;
        assert.ok(entry.isFile());
        const full = path.join(entry.parentPath, entry.name);
        const data = await readFile(full);
        payload.push({
            path: path.relative(directory, full).split(path.sep).join('/'),
            bytes: data.length,
            sha256: hash(data),
        });
    }
    payload.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const members = new Set(payload.map((entry) => entry.path));
    const contents = openWebArchiveBytes(zip, { archive, payload });
    const mime: Record<string, string> = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
    };
    const site = createServer((request, response) => {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        const name = url.pathname.startsWith(prefix)
            ? decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html'
            : '';
        if (!members.has(name)) {
            response.writeHead(404).end();
            return;
        }
        response
            .writeHead(200, {
                'Content-Type': mime[path.extname(name)] ?? 'application/octet-stream',
            })
            .end(contents.read(name));
    });
    site.listen(0, '127.0.0.1');
    await once(site, 'listening', { signal: AbortSignal.timeout(5000) });
    const origin = 'http://127.0.0.1:' + (site.address() as AddressInfo).port;
    return {
        archive,
        origin,
        siteURL: origin + prefix,
        async close() {
            try {
                await new Promise<void>((resolve, reject) => {
                    site.close((error) => (error ? reject(error) : resolve()));
                    site.closeAllConnections();
                });
            } finally {
                contents.releaseBytes();
            }
        },
    };
}

async function connect(page: Page, gateway: Awaited<ReturnType<typeof packagedWebGateway>>) {
    await page.getByRole('button', { name: 'Overview', exact: true }).click();
    await page.getByRole('button', { name: 'Connect device', exact: true }).first().click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Gateway HTTPS address').fill(gateway.url);
    await modal.getByLabel('Gateway access token').fill(gateway.token);
    await modal.getByLabel('Hostname or IP address').fill(gateway.options.host);
    await modal.getByLabel('Port', { exact: true }).fill(String(gateway.options.port));
    await modal.getByLabel('SSH username').fill(gateway.options.username);
    await modal.getByLabel('Password', { exact: true }).fill(gateway.options.password);
    await modal.getByRole('button', { name: 'Read fingerprint' }).click();
    await expect(modal.locator('.fingerprint-panel code')).toHaveText(gateway.pinned);
    await modal.getByLabel('I verified this fingerprint with a trusted source.').check();
    const collected = page.waitForResponse(
        (response) =>
            /^\/api\/sessions\/[^/]+\/snapshot$/.test(new URL(response.url()).pathname) &&
            response.request().method() === 'POST',
        { timeout: 20000 },
    );
    await Promise.all([collected, modal.getByRole('button', { name: 'Connect via SSH' }).click()]);
    assert.equal((await collected).status(), 200);
    await expect(modal).not.toBeVisible({ timeout: 20000 });
}

async function main() {
    const [selected, expected, engine, mode, output, preflight] = process.argv.slice(2);
    assert.ok(selected && output);
    assert.match(expected, /^[a-f0-9]{64}$/);
    assert.ok(engine === 'chromium' || engine === 'firefox' || engine === 'webkit');
    assert.ok(mode === 'normal' || mode === 'forced');
    assert.ok(preflight === undefined || preflight === '--preflight');
    const server = await serveArchive(selected, expected);
    const archive = server.archive;
    const automation = automationCaptureTarget();
    const browserType = { chromium, firefox, webkit }[engine];
    const timeline = await open(output + '.cycles.jsonl', 'wx', 0o600);
    let gateway: Awaited<ReturnType<typeof packagedWebGateway>> | undefined;
    let browserServer: Awaited<ReturnType<typeof browserType.launchServer>> | undefined;
    let observer: ProcessSampler | undefined;
    let emission: Record<string, unknown> | undefined;
    let browserClosure: unknown;
    let gatewayClosure: unknown;
    try {
        gateway = await packagedWebGateway(
            server.origin,
            mode,
            automation,
            PRODUCT_SOAK_TIMING.budgetMs,
        );
        const gatewayLease = gateway;
        browserServer = await browserType.launchServer({ headless: true });
        const browserOwner = browserServer.process();
        const browserExit = once(browserOwner, 'close', {
            signal: AbortSignal.timeout(PRODUCT_SOAK_TIMING.budgetMs),
        });
        void browserExit.catch(() => {});
        assert.ok(browserOwner.pid);
        observer = new ProcessSampler([browserOwner.pid]);
        await observer.sample();
        const browser = await browserType.connect(browserServer.wsEndpoint());
        const browserVersion = browser.version();
        const context = await browser.newContext({
            ignoreHTTPSErrors: true,
            viewport: { width: 1200, height: 900 },
        });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error) => {
            if (errors.length < 8) errors.push(error.message.slice(0, 250));
        });
        await page.goto(server.siteURL);
        await expect(page.getByRole('heading', { name: 'Device overview' })).toBeVisible();
        const protocol = engine === 'chromium' ? await context.newCDPSession(page) : undefined;
        const sampleBrowser = observer;
        const exercise = async (_phase: string, ordinal: number) => {
            const opens = gatewayLease.terminal.opens;
            const closed = gatewayLease.terminal.closes;
            const probes = gatewayLease.probeExecutions();
            await connect(page, gatewayLease);
            assert.ok(gatewayLease.probeExecutions() > probes);
            let report;
            if (ordinal % 3 === 1) {
                const bytes = await readBrowserDownload(page, () =>
                    page.getByRole('button', { name: 'Export report', exact: true }).click(),
                );
                const value = JSON.parse(bytes.toString('utf8'));
                assert.equal(value.mode, 'ssh');
                assert.equal(
                    value.endpoint,
                    gatewayLease.options.host + ':' + gatewayLease.options.port,
                );
                report = { bytes: bytes.length, sha256: hash(bytes) };
            }
            if (ordinal % 3 === 2) {
                await expect(
                    page.getByRole('region', { name: 'Device time', exact: true }),
                ).toContainText('CST · UTC+08:00');
                await page.getByRole('button', { name: 'Terminal', exact: true }).click();
                const terminal = page.getByRole('region', { name: 'Connected device terminal' });
                await expect(terminal.getByText('Ready', { exact: true })).toBeVisible();
                await terminal.locator('.xterm-helper-textarea').focus();
                await page.keyboard.type('pwd');
                await page.keyboard.press('Enter');
                await expect
                    .poll(() => Buffer.concat(gatewayLease.terminal.inputs).toString())
                    .toContain('pwd');
                assert.equal(gatewayLease.terminal.opens, opens + 1);
            }
            const automationProof = await exercisePackagedAutomation(
                page,
                (_name, action) => readBrowserDownload(page, action),
                automation.count,
                [formats[(ordinal - 1) % formats.length]],
            );
            await clearStagedCaptures(page);
            await page.getByRole('button', { name: 'Overview', exact: true }).click();
            await page.getByRole('button', { name: 'Disconnect device', exact: true }).click();
            await expect.poll(gatewayLease.connectedSessions).toBe(0);
            if (ordinal % 3 === 2)
                await expect.poll(() => gatewayLease.terminal.closes).toBe(closed + 1);
            gatewayLease.terminal.inputs.splice(0);
            if (mode === 'forced') await observePageCollection(page);
            assert.equal(errors.length, 0, 'The packaged renderer raised an error.');
            return {
                report,
                automation: automationProof,
                ssh: {
                    probes: gatewayLease.probeExecutions() - probes,
                    sessionsAfter: gatewayLease.connectedSessions(),
                },
                gateway: await gatewayLease.checkpoint(),
                browser: await sampleBrowser.sample(),
                rendererHeap: protocol ? await protocol.send('Runtime.getHeapUsage') : null,
                browserForcedGcAcknowledged: mode === 'forced',
            };
        };
        async function record(row: unknown) {
            const line = JSON.stringify(row) + '\n';
            assert.ok(Buffer.byteLength(line) < 128 * 1024);
            await timeline.write(line);
            await timeline.sync();
        }
        let measurement = null;
        if (preflight) {
            for (const ordinal of [1, 2, 3])
                await record({
                    phase: 'preflight',
                    ordinal,
                    ...(await exercise('preflight', ordinal)),
                });
        } else measurement = await observeStagedSoak(exercise, record);
        await context.close();
        await browser.close();
        await browserServer.close();
        browserClosure = await browserExit;
        assert.deepEqual(browserClosure, [0, null]);
        await expect
            .poll(
                async () =>
                    (await sampleBrowser.sample()).filter((row) => row.state === 'running').length,
                { timeout: 15000 },
            )
            .toBe(0);
        await sampleBrowser.assertExited();
        await timeline.sync();
        emission = {
            archive,
            engine,
            browserVersion,
            mode,
            measurement,
            browserExecutable: await stagedAssetHash(browserType.executablePath()),
            timelineSHA256: hash(await readFile(output + '.cycles.jsonl')),
            observedBrowserProcessesRetired: true,
            gateway: {
                archive: gatewayLease.archive,
                runtime: gatewayLease.runtime,
                initial: gatewayLease.initial,
            },
        };
    } finally {
        const ownedGateway = gateway;
        const closures = await Promise.allSettled([
            timeline.close(),
            browserServer?.close(),
            (async () => {
                if (ownedGateway) gatewayClosure = await ownedGateway.close();
            })(),
            server.close(),
        ]);
        for (const closure of closures) if (closure.status === 'rejected') throw closure.reason;
    }
    assert.ok(emission);
    assert.equal((await stagedAssetHash(selected)).sha256, archive.sha256);
    await writeFile(
        output,
        JSON.stringify({
            kind: preflight
                ? 'staged-web-user-workload-preflight'
                : 'staged-web-user-workload-soak',
            ...emission,
            browserClosure,
            gatewayClosure,
            releaseAcceptance: false,
        }) + '\n',
        { flag: 'wx', mode: 0o600 },
    );
}
await main();
