import { test, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { openWebArchiveBytes } from '../../scripts/lib/inner-archive-inspection.mjs';
import { createReport } from '../../shared/report';
import { demoSnapshot } from '../fixtures/snapshots';
import { gatewayFixture } from '../fixtures/gateway';
import { observePageCollection } from '../fixtures/packaged-gc-probe';
import { packagedWebGateway } from '../fixtures/packaged-web-gateway';
import {
    automationCaptureTarget,
    exercisePackagedAutomation,
} from '../fixtures/packaged-automation-workload';

const usePackagedGateway = Boolean(process.env.HUB_STOCK_GATEWAY_ARCHIVE);
// Only the private loopback test proxy uses a per-run, self-signed certificate.
if (usePackagedGateway) test.use({ ignoreHTTPSErrors: true });

const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

// Serve the same archive the workflow uploads from an arbitrary nested path.
test('portable production website works at a nested URL on desktop and mobile', async ({
    page,
    browser,
    browserName,
}, testInfo) => {
    test.setTimeout(usePackagedGateway ? 90000 : 60000);
    const gcMode = process.env.HUB_WEB_GC_MODE ?? 'normal';
    assert.ok(gcMode === 'normal' || gcMode === 'forced', 'Unexpected Web GC mode.');
    const gcCheckpoints: string[] = [];
    const checkpoint = async (name: string) => {
        if (gcMode === 'normal') return;
        await observePageCollection(page);
        gcCheckpoints.push(name);
    };
    const { version } = JSON.parse(await readFile('package.json', 'utf8'));
    const asset = `Diagnostic-Hub-Web-${version}.zip`;
    const zip = await readFile(path.join('release', asset));
    const archive = { name: asset, bytes: zip.length, sha256: hash(zip) };
    const directory = path.resolve('dist-site');
    const entries = await readdir(directory, { recursive: true, withFileTypes: true });
    const payload = [];
    for (const entry of entries) {
        if (entry.isDirectory()) continue;
        assert.ok(entry.isFile(), 'Unexpected non-file in the production site.');
        const file = path.join(entry.parentPath, entry.name);
        const bytes = await readFile(file);
        payload.push({
            path: path.relative(directory, file).split(path.sep).join('/'),
            bytes: bytes.length,
            sha256: hash(bytes),
        });
    }
    payload.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const files = new Set(payload.map((member) => member.path));
    const contents = openWebArchiveBytes(zip, { archive, payload });
    const prefix = '/any/nested/website/';
    const mime: Record<string, string> = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
    };
    const server = createServer((req, res) => {
        const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
        if (!pathname.startsWith(prefix)) {
            res.writeHead(404).end();
            return;
        }
        try {
            const relative = decodeURIComponent(pathname.slice(prefix.length)) || 'index.html';
            if (!files.has(relative)) {
                res.writeHead(404).end();
                return;
            }
            const data = contents.read(relative);
            res.writeHead(200, {
                'Content-Type': mime[path.extname(relative)] ?? 'application/octet-stream',
            }).end(data);
        } catch (error) {
            res.destroy(error instanceof Error ? error : new Error(String(error)));
        }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        const port = (server.address() as { port: number }).port;
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(`http://127.0.0.1:${port}${prefix}`);
        await expect(page.getByText('NOT CONNECTED', { exact: true })).toBeVisible();
        await expect(page.getByRole('region', { name: 'Device time', exact: true })).toContainText(
            'SSH disconnected',
        );
        await expect(page.locator('.metric-card')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Connect target device' })).toBeVisible();
        const workerFile = [...files].find((file) => file.startsWith('assets/history.worker-'));
        expect(workerFile).toBeTruthy();
        const frame = await page.evaluate(
            ({ workerFile, snapshot }) =>
                new Promise<{ readings: Record<string, unknown[]> }>((resolve, reject) => {
                    const worker = new Worker(new URL(workerFile!, location.href), {
                        type: 'module',
                    });
                    worker.onmessage = (event) => {
                        worker.terminate();
                        if (event.data.error) reject(new Error(event.data.error));
                        else resolve(event.data.frame);
                    };
                    worker.onerror = () => {
                        worker.terminate();
                        reject(new Error('Portable history worker did not load.'));
                    };
                    worker.postMessage({ snapshot });
                }),
            { workerFile, snapshot: demoSnapshot() },
        );
        expect(frame.readings.memory.length).toBeGreaterThan(0);
        const report = createReport(demoSnapshot());
        await page.locator('input[type=file]').setInputFiles({
            name: 'fixture.json',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(report)),
        });
        await expect(page.getByText('IMPORTED REPORT', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Diagnostics 36' }).click();
        await page
            .getByRole('button')
            .filter({ has: page.getByRole('heading', { name: 'Board identity', exact: true }) })
            .click();
        await expect(
            page.getByRole('tab', { name: 'Standard output', exact: true }),
        ).toHaveAttribute('aria-selected', 'true');
        await page.getByRole('tab', { name: 'Table view', exact: true }).click();
        await expect(page.locator('.evidence-table')).toContainText('model');
        await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
        const downloaded = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Export report', exact: true }).click();
        expect((await downloaded).suggestedFilename()).toMatch(/\.json$/);
        await checkpoint('imported-report-exported');
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(page.getByRole('textbox', { name: 'Search diagnostics' })).toBeVisible();
        expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        ).toBe(true);
        await page.getByRole('button', { name: 'Terminal', exact: true }).click();
        await expect(page.getByRole('region', { name: 'Connected device terminal' })).toBeVisible();
        await expect(
            page.getByRole('button', { name: 'Clear terminal', exact: true }),
        ).toBeDisabled();
        expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        ).toBe(true);
        expect(errors).toEqual([]);
        const origin = `http://127.0.0.1:${port}`;
        const automation = automationCaptureTarget();
        const stockGateway = usePackagedGateway
            ? await packagedWebGateway(origin, gcMode, automation)
            : null;
        const legacyGateway = stockGateway ? null : await gatewayFixture(undefined, { origin });
        const gateway = stockGateway ?? legacyGateway!;
        let gatewayCheckpoint;
        let gatewayClosure;
        let storedAutomation;
        try {
            // The production CSP requires HTTPS. Bridge a mocked HTTPS origin to the loopback
            // fixture rather than relaxing the shipped policy for this test.
            if (legacyGateway)
                await page.route('https://clock-gateway.test/**', async (route) => {
                    const request = route.request();
                    const pathname = new URL(request.url()).pathname;
                    if (pathname.endsWith('/clock') || pathname.endsWith('/terminal')) {
                        await route.fulfill({
                            status: 404,
                            headers: { 'Access-Control-Allow-Origin': `http://127.0.0.1:${port}` },
                            contentType: 'application/json',
                            body: JSON.stringify({ error: 'Unknown gateway route.' }),
                        });
                        return;
                    }
                    const response = await legacyGateway.request(
                        pathname,
                        request.method(),
                        request.postData() ? request.postDataJSON() : undefined,
                    );
                    await route.fulfill({
                        status: response.status,
                        headers: Object.fromEntries(response.headers),
                        body: await response.text(),
                    });
                });
            await page.getByRole('button', { name: 'Connect device', exact: true }).first().click();
            const modal = page.getByRole('dialog');
            await modal
                .getByLabel('Gateway HTTPS address')
                .fill(stockGateway?.url ?? 'https://clock-gateway.test');
            await modal.getByLabel('Gateway access token').fill(gateway.token);
            await modal.getByLabel('Hostname or IP address').fill(gateway.options.host);
            await modal.getByLabel('Port', { exact: true }).fill(String(gateway.options.port));
            await modal.getByLabel('SSH username').fill(gateway.options.username);
            await modal.getByLabel('Password', { exact: true }).fill(gateway.options.password);
            await modal.getByRole('button', { name: 'Read fingerprint' }).click();
            await expect(modal.locator('.fingerprint-panel code')).toHaveText(gateway.pinned);
            await modal.getByLabel('I verified this fingerprint with a trusted source.').check();
            // Authentication is followed by the real SSH probe batch and history preparation.
            // Match the existing real-gateway test's bounded 20 s first-collection allowance.
            const connected = page.waitForResponse(
                (response) =>
                    new URL(response.url()).pathname === '/api/sessions' &&
                    response.request().method() === 'POST',
                { timeout: 20_000 },
            );
            const collected = page.waitForResponse(
                (response) =>
                    /^\/api\/sessions\/[^/]+\/snapshot$/.test(new URL(response.url()).pathname) &&
                    response.request().method() === 'POST',
                { timeout: 20_000 },
            );
            const [sessionResponse, snapshotResponse] = await Promise.all([
                connected,
                collected,
                modal.getByRole('button', { name: 'Connect via SSH' }).click(),
            ]);
            expect(sessionResponse.status()).toBe(201);
            expect(snapshotResponse.status()).toBe(200);
            await expect(modal).not.toBeVisible({ timeout: 20_000 });
            expect(gateway.probeExecutions()).toBeGreaterThan(0);
            const newDownload = page.waitForEvent('download');
            await page.getByRole('button', { name: 'Export report', exact: true }).click();
            const stream = await (await newDownload).createReadStream();
            const chunks: Buffer[] = [];
            for await (const chunk of stream!) chunks.push(chunk);
            const connectedReport = JSON.parse(Buffer.concat(chunks).toString());
            expect(connectedReport.mode).toBe('ssh');
            expect(connectedReport.endpoint).toBe(
                `${gateway.options.host}:${gateway.options.port}`,
            );
            await expect(
                page.getByRole('region', { name: 'Device time', exact: true }),
            ).toContainText(stockGateway ? 'CST · UTC+08:00' : 'Device time unavailable');
            await page.getByRole('button', { name: 'Terminal', exact: true }).click();
            const terminal = page.getByRole('region', { name: 'Connected device terminal' });
            if (stockGateway) {
                await expect(terminal.getByText('Ready', { exact: true })).toBeVisible();
                const input = terminal.locator('.xterm-helper-textarea');
                await input.focus();
                await page.keyboard.type('pwd');
                await page.keyboard.press('Enter');
                await expect
                    .poll(() => Buffer.concat(stockGateway.terminal.inputs).toString())
                    .toContain('pwd');
                expect(stockGateway.terminal.opens).toBe(1);
            } else await expect(terminal).toContainText('This gateway does not support Terminal');
            if (stockGateway) {
                await page.setViewportSize({ width: 1200, height: 900 });
                storedAutomation = await exercisePackagedAutomation(
                    page,
                    async (_name, action) => {
                        const [download] = await Promise.all([
                            page.waitForEvent('download'),
                            action(),
                        ]);
                        return readFile((await download.path())!);
                    },
                    automation.count,
                );
                await checkpoint('stored-automation-and-viewer-exported');
                await page.getByRole('button', { name: 'Terminal', exact: true }).click();
                await page.setViewportSize({ width: 390, height: 844 });
            }
            await expect(page.getByText('SSH SESSION', { exact: true })).toBeVisible();
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
            ).toBe(true);
            await page.getByRole('button', { name: 'Disconnect device', exact: true }).click();
            await expect(
                page.getByRole('region', { name: 'Device time', exact: true }),
            ).toContainText('SSH disconnected');
            await checkpoint('gateway-session-disconnected');
            if (stockGateway) {
                await expect.poll(stockGateway.connectedSessions).toBe(0);
                await expect.poll(() => stockGateway.terminal.closes).toBe(1);
                await page.goto('about:blank');
                gatewayCheckpoint = await stockGateway.checkpoint();
            }
        } finally {
            await page.goto('about:blank').catch(() => {});
            gatewayClosure = await gateway.close();
        }
        await page.goto(`http://127.0.0.1:${port}${prefix}`);
        await expect(
            page.locator('.primary-nav').getByRole('button', { name: 'Tests', exact: true }),
        ).toHaveCount(0);
        expect(errors).toEqual([]);
        expect(hash(await readFile(path.join('release', asset)))).toBe(archive.sha256);
        assert.deepEqual(
            gcCheckpoints,
            gcMode === 'forced'
                ? [
                      'imported-report-exported',
                      ...(usePackagedGateway ? ['stored-automation-and-viewer-exported'] : []),
                      'gateway-session-disconnected',
                  ]
                : [],
        );
        await testInfo.attach('portable-web-archive', {
            contentType: 'application/json',
            body: JSON.stringify({ archive, browser: browserName, version: browser.version() }),
        });
        await testInfo.attach('shipped-web-functional-gc', {
            contentType: 'application/json',
            body: JSON.stringify({
                kind: 'shipped-web-functional-gc',
                archive,
                browser: browserName,
                version: browser.version(),
                gcMode,
                gcCheckpoints,
                ...(stockGateway && {
                    gateway: {
                        archive: stockGateway.archive,
                        storedAutomation,
                        runtime: stockGateway.runtime,
                        initial: stockGateway.initial,
                        disconnected: gatewayCheckpoint,
                        closure: gatewayClosure,
                    },
                }),
                releaseAcceptance: false,
            }),
        });
    } finally {
        await new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
        );
        contents.releaseBytes();
    }
});
