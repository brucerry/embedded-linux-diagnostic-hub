import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { expect, type Page, type Request, type Response } from '@playwright/test';
import { exactWebGatewayLoopbackOrigin } from '../../scripts/lib/diagnostic-gateway-http.mjs';
import { exactPairHttpsOrigin } from '../../scripts/lib/web-gateway-pair-phase.mjs';
import { startGatewayBrowserSessionDiagnostic } from '../../scripts/lib/diagnostic-gateway-runtime.mjs';
import { assertShippingGatewaySshFixture } from './shipping-gateway-ssh.ts';

const hash = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const retained = new Set<object>();
const deadline = 12000;
const reportMaximum = 512 * 1024;
type Probe = {
    id: string;
    status: string;
    exitCode: number;
    stdoutSHA256: string;
    stderrSHA256: string;
};

export function verifyBrowserGatewayExport(
    bytes: Buffer,
    target: { host: string; port: number; username: string; password: string },
    token: string,
    probes: Probe[],
) {
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= reportMaximum);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    assert.ok(!text.includes(target.password) && !text.includes(token));
    const value = JSON.parse(text);
    assert.equal(value.application, 'Diagnostic Hub');
    assert.equal(value.mode, 'ssh');
    assert.equal(value.endpoint, target.host + ':' + target.port);
    assert.equal(value.username, target.username);
    assert.ok(Array.isArray(probes) && probes.length > 0);
    for (const key of ['results', 'diagnostics']) {
        assert.ok(Array.isArray(value[key]) && value[key].length === probes.length);
        for (const [index, expected] of probes.entries()) {
            const row = value[key][index];
            assert.equal(row.id, expected.id);
            assert.equal(row.status, expected.status);
            assert.equal(row.exitCode, expected.exitCode);
            assert.equal(hash(row.stdout), expected.stdoutSHA256);
            assert.equal(hash(row.stderr), expected.stderrSHA256);
            assert.equal(row.truncated, false);
        }
    }
    return { bytes: bytes.length, sha256: hash(bytes), verifiedProbes: probes.length };
}

/** Use only the shipping page, installed Gateway child and issued native SSH fixture.
 * The caller owns archive identity, spatial namespace custody and the browser close. */
export async function observeStockBrowserGatewaySession(
    page: Page,
    inputs: { installRoot: string; nodePath: string },
    ports: any,
    fixture: any,
    trace: ReturnType<
        typeof import('../../scripts/lib/web-gateway-pair-phase.mjs').createWebGatewayPairTrace
    >,
    gatewayInput: string,
    terminalReady: Promise<boolean>,
) {
    assertShippingGatewaySshFixture(fixture);
    const origin = exactWebGatewayLoopbackOrigin(new URL(page.url()).origin);
    assert.equal(await page.evaluate(() => typeof window.diagnosticHub), 'undefined');
    const lease = { fixture, runtime: null as any, closeSubmitted: false };
    retained.add(lease);
    const gateway = exactPairHttpsOrigin(gatewayInput);
    const token = randomBytes(32).toString('hex');
    let exported: ReturnType<typeof verifyBrowserGatewayExport> | undefined;
    const receiptResponse = (response: Response) =>
        trace.response(response.request().method(), response.url(), response.status());
    const receiptRequest = (request: Request) =>
        trace.fingerprintRequest(request.method(), request.url());
    const receiptRequestFailed = (request: Request) =>
        trace.fingerprintRequest(request.method(), request.url(), true);
    page.on('response', receiptResponse);
    page.on('request', receiptRequest);
    page.on('requestfailed', receiptRequestFailed);
    try {
        trace.mark('peer-start');
        await fixture.start();
        const { target, expectedProbes } = fixture.sessionInput(randomBytes(16).toString('hex'));
        assert.equal(target.host, '127.0.0.1');
        trace.mark('gateway-ready-or-health');
        lease.runtime = startGatewayBrowserSessionDiagnostic(
            {
                root: inputs.installRoot,
                nodePath: inputs.nodePath,
                token,
                version: '0.6.0',
                port: 58731,
                target: { host: target.host, port: target.port, fingerprint: target.fingerprint },
            },
            ports,
            origin,
            async () => {
                trace.mark('browser-open-connection');
                await page
                    .getByRole('button', { name: 'Connect device', exact: true })
                    .click({ timeout: deadline });
                const modal = page.getByRole('dialog');
                trace.mark('browser-fill-connection');
                for (const [label, value] of [
                    ['Gateway HTTPS address', gateway],
                    ['Gateway access token', token],
                    ['Hostname or IP address', target.host],
                    ['Port', String(target.port)],
                    ['SSH username', target.username],
                    ['Password', target.password],
                ])
                    await modal
                        .getByLabel(label, { exact: true })
                        .fill(value, { timeout: deadline });
                const connect = modal.getByRole('button', { name: 'Connect via SSH' });
                await expect(connect).toBeDisabled({ timeout: deadline });
                trace.mark('browser-fingerprint-click');
                await modal
                    .getByRole('button', { name: 'Read fingerprint' })
                    .click({ timeout: deadline });
                trace.mark('browser-fingerprint-http-or-dom');
                await expect(modal.locator('.fingerprint-panel code')).toHaveText(
                    target.fingerprint,
                    { timeout: deadline },
                );
                assert.equal(fixture.snapshot().counts.passwordAttempts, 0);
                trace.mark('browser-fingerprint-consent');
                await modal
                    .getByLabel('I verified this fingerprint with a trusted source.')
                    .check({ timeout: deadline });
                trace.mark('browser-session-and-work');
                const terminalHTTP = page.waitForResponse(
                    (response) =>
                        response.request().method() === 'POST' &&
                        new URL(response.url()).origin === gateway &&
                        /^\/api\/sessions\/[A-Za-z0-9_-]{32}\/terminal$/.test(
                            new URL(response.url()).pathname,
                        ),
                    { timeout: deadline },
                );
                void terminalHTTP.catch(() => {});
                const waits = [
                    { suffix: 'snapshot', method: 'POST' },
                    { suffix: 'clock', method: 'POST' },
                ].map(({ suffix, method }) =>
                    page.waitForResponse(
                        (response) =>
                            response.request().method() === method &&
                            new URL(response.url()).origin === gateway &&
                            new RegExp('^/api/sessions/[A-Za-z0-9_-]{32}/' + suffix + '$').test(
                                new URL(response.url()).pathname,
                            ),
                        { timeout: deadline },
                    ),
                );
                void Promise.all(waits).catch(() => {});
                await connect.click({ timeout: deadline });
                const [snapshot, clock] = await Promise.all(waits);
                trace.mark('browser-check-collection');
                assert.equal(snapshot.status(), 200);
                assert.equal(clock.status(), 200);
                assert.deepEqual(await clock.json(), {
                    status: 'unavailable',
                    reason: 'unsupported',
                });
                await expect(modal).toBeHidden({ timeout: deadline });
                await expect(page.getByText('SSH SESSION', { exact: true })).toBeVisible({
                    timeout: deadline,
                });
                trace.mark('browser-automatic-terminal');
                const terminal = await terminalHTTP;
                assert.equal(terminal.status(), 200);
                assert.equal(terminal.headers()['content-type'], 'application/x-ndjson');
                await expect(page.locator('.terminal-panel .terminal-state')).toHaveText('Ready', {
                    timeout: deadline,
                });
                let terminalDeadline: ReturnType<typeof setTimeout> | undefined;
                try {
                    assert.equal(
                        await Promise.race([
                            terminalReady,
                            new Promise((_, reject) => {
                                terminalDeadline = setTimeout(
                                    () =>
                                        reject(
                                            Error(
                                                'Exact stock terminal marker remains unobserved.',
                                            ),
                                        ),
                                    deadline,
                                );
                            }),
                        ]),
                        true,
                    );
                } finally {
                    clearTimeout(terminalDeadline);
                }
                trace.mark('browser-export');
                const [download] = await Promise.all([
                    page.waitForEvent('download', { timeout: deadline }),
                    page
                        .getByRole('button', { name: 'Export report', exact: true })
                        .click({ timeout: deadline }),
                ]);
                const stream = await download.createReadStream();
                assert.ok(stream);
                const chunks: Buffer[] = [];
                let size = 0;
                for await (const chunk of stream) {
                    size += chunk.length;
                    assert.ok(size <= reportMaximum);
                    chunks.push(Buffer.from(chunk));
                }
                exported = verifyBrowserGatewayExport(
                    Buffer.concat(chunks),
                    target,
                    token,
                    expectedProbes,
                );
                assert.equal(await download.failure(), null);
                await download.delete();
                trace.mark('browser-disconnect');
                fixture.authorizeTerminalDisconnect();
                const [disconnect] = await Promise.all([
                    page.waitForResponse(
                        (response) =>
                            response.request().method() === 'DELETE' &&
                            new URL(response.url()).origin === gateway &&
                            /^\/api\/sessions\/[A-Za-z0-9_-]{32}$/.test(
                                new URL(response.url()).pathname,
                            ),
                        { timeout: deadline },
                    ),
                    page
                        .getByRole('button', { name: 'Disconnect device', exact: true })
                        .click({ timeout: deadline }),
                ]);
                assert.equal(disconnect.status(), 200);
                assert.deepEqual(await disconnect.json(), { disconnected: true });
                await expect(page.getByText('SAVED SNAPSHOT', { exact: true })).toBeVisible({
                    timeout: deadline,
                });
                assert.equal(new URL(page.url()).origin, origin);
                trace.mark('gateway-ordinary-close');
            },
        );
        const runtime: any = await Promise.race([lease.runtime.result, fixture.failure]);
        await lease.runtime.closed;
        const ownership = ports.observer.snapshot();
        assert.equal(ownership.pendingIO + ownership.descriptors + ownership.listenersHeld, 0);
        trace.mark('peer-ordinary-close');
        lease.closeSubmitted = true;
        await fixture.close();
        await fixture.closed;
        trace.mark('peer-verify-complete');
        const peer = fixture.verifyComplete();
        trace.mark('pair-literal-checks');
        assert.equal(peer.counts.execs, 42);
        assert.equal(peer.counts.sessions, 43);
        assert.equal(peer.terminalPtyRequests, 1);
        assert.equal(peer.terminalShells, 1);
        assert.equal(peer.terminalRetired, true);
        assert.ok(exported);
        retained.delete(lease);
        return {
            schema: 'stock-browser-gateway-ssh-snapshot-diagnostic/v1',
            exported,
            peer,
            gateway: runtime.receipt,
            browserClock: 'actual-call-unsupported-by-test-peer',
            artifactAuthority: null,
            releaseAcceptance: false,
        };
    } catch (error) {
        const peer = fixture.snapshot();
        if (peer.failed) trace.peerFailure(peer.code);
        trace.noteWorkFailure();
        if (!lease.closeSubmitted) {
            if (lease.runtime) await lease.runtime.closed;
            lease.closeSubmitted = true;
            await fixture.close();
            await fixture.closed;
        }
        throw error;
    } finally {
        page.off('response', receiptResponse);
        page.off('request', receiptRequest);
        page.off('requestfailed', receiptRequestFailed);
    }
}
