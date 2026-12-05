import { expect, test, type Page } from '@playwright/test';
import { installDesktop } from './fixtures/desktop';
import { installSerial } from './fixtures/serial';
import { installActivityReleaseRetry } from './fixtures/activity-release-retry';

async function observation(page: Page) {

    // Read from the real, release-source queue, not the synthetic bridge.
    return page.evaluate(() => {
        const state = window.activityReleaseRetryTest;
        return {
            acquireRequests: state.acquireRequests,
            grants: [...state.grants],
            releaseRequests: [...state.releaseRequests],
            acknowledged: [...state.acknowledged],
            hostEffects: state.hostEffects,
            hostLease: state.hostLease,
            grantPending: state.grantPending,
            retryPending: state.retryPending,
            opens: window.serialTest.opens,
            closes: window.serialTest.closes,
            writes: window.serialTest.writes.length,
            sshConnects: window.desktopTest.connects,
        };
    });
}
async function queueCounts(page: Page) {
    return page.evaluate(() => (window as unknown as {
        __hubPrivateReleaseCounts: () => { owned: number; pending: number; failed: number; unacknowledged: number }
    }).__hubPrivateReleaseCounts());
}
const idle = { owned: 0, pending: 0, failed: 0, unacknowledged: 0 };

test('cancelled Serial pre-arm release failure stays recoverable until explicit retry acknowledgement', async ({
    page,
}) => {
    await installDesktop(page);
    await installSerial(page);
    const nav = await page.goto('/');
    expect(nav?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe('/');
    const moduleSrc = await page.locator('script[type="module"][src]').first().getAttribute('src');
    expect(moduleSrc).toMatch(/^\/assets\/.+\.js$/);
    const entry = await page.request.get(moduleSrc!);
    expect(entry.status()).toBe(200);
    expect(entry.headers()['content-type']).toMatch(/^text\/javascript/);
    await installActivityReleaseRetry(page);
    // This pre-arm test must never capture data. The upstream desktop fixture serves
    // capture modules through Vite development-only URLs, unavailable in a built preview.
    // Model only the empty repository operations used before host admission.
    await page.evaluate(() => {
        const bridge = window.diagnosticHub;
        if (!bridge?.captureStorage) throw Error('Synthetic desktop bridge was not installed.');
        bridge.captureStorage = async (request) => {
            if (request.op === 'info') return { ok: true, value: { schema: 1 } };
            if (request.op === 'page') return { ok: true, value: { records: [], next: null } };
            throw Error('Unexpected capture operation during synthetic pre-arm cleanup.');
        };
    });
    const capturePreflight = await page.evaluate(async () => {
        const read = window.diagnosticHub!.captureStorage!;
        return { info: await read({op: 'info'}), page: await read({op: 'page', after: 0, limit: 1, through: Number.MAX_SAFE_INTEGER}) };
    });
    expect(capturePreflight).toEqual({
        info: {ok: true, value: {schema: 1}},
        page: {ok: true, value: {records: [], next: null}},
    });
    const a = '10000000-0000-4000-8000-000000000217';
    const b = '20000000-0000-4000-8000-000000000217';
    {
        await page.getByRole('button', { name: 'Serial', exact: true }).click();
        const serial = page.getByRole('region', { name: 'Local serial terminal' });
        await serial.getByLabel('Local serial port', { exact: true }).selectOption('0');
        await serial.getByRole('button', { name: 'Connect', exact: true }).click();
        await expect(serial.getByText('Ready', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Automation', exact: true }).click();
        const flow = page.getByRole('region', { name: 'Automation', exact: true });
        const navigation = flow.getByRole('navigation', { name: 'Automation setup steps' });
        await expect(navigation).toBeVisible();
        expect(await queueCounts(page)).toEqual(idle);
        await flow.getByLabel('Automation transport').selectOption('serial');
        await flow.getByLabel('Serial completion prompt').fill('memory# ');
        await navigation.getByRole('button', { name: /Commands/ }).click();
        await flow.getByLabel('Command 1 script').fill('NEVER_SEND');
        await navigation.getByRole('button', { name: /Review/ }).click();
        const start = flow.getByRole('button', { name: 'Start flow', exact: true });
        const cancel = flow.getByRole('button', { name: 'Cancel run', exact: true });
        const status = flow.getByRole('status');
        await start.click();
        await expect.poll(async () => (await observation(page)).acquireRequests).toBe(1);
        await expect(cancel).toBeVisible();
        await cancel.click();
        await expect(status).toContainText('Flow cancelled before arming.');
        await expect(start).toBeEnabled();
        // A cancelled acquisition still owns the real header admission fence.
        await start.click();
        await expect(
            flow.getByText('Wait for the current clock reader admission.', { exact: true }),
        ).toBeVisible();
        expect((await observation(page)).acquireRequests).toBe(1);
        await page.evaluate(() => window.activityReleaseRetryTest.grant());
        const retry = flow.getByRole('button', { name: 'Retry cleanup', exact: true });
        await expect(retry).toBeVisible();
        await expect(status).toContainText('Background execution cleanup remains pending:');
        await expect(status).toContainText('Synthetic host release reply lost after effect.');
        await expect(status).toContainText('Previous flow: Flow cancelled before arming.');
        expect(await queueCounts(page)).toEqual({ owned: 1, pending: 0, failed: 1, unacknowledged: 1 });
        await expect(start).toBeDisabled();
        expect(await observation(page)).toMatchObject({
            acquireRequests: 1,
            grants: [a],

            releaseRequests: [a],
            acknowledged: [],
            hostEffects: 1,
            hostLease: null,
            grantPending: false,
            retryPending: false,
            opens: 1,
            closes: 0,
            writes: 0,
            sshConnects: 0,
        });
        await retry.click();
        await expect.poll(async () => (await observation(page)).retryPending).toBe(true);
        expect(await queueCounts(page)).toEqual({ owned: 1, pending: 1, failed: 1, unacknowledged: 1 });
        await retry.click();
        await expect(start).toBeDisabled();
        await expect(status).toContainText('Synthetic host release reply lost after effect.');
        expect(await observation(page)).toMatchObject({
            acquireRequests: 1,
            releaseRequests: [a, a],
            acknowledged: [],
            hostEffects: 1,
            retryPending: true,
            writes: 0,
        });
        await page.evaluate(() => window.activityReleaseRetryTest.acknowledgeRetry());
        await expect(retry).toHaveCount(0);
        await expect(start).toBeEnabled();
        await expect(status).not.toContainText('Background execution cleanup remains pending:');
        expect((await observation(page)).acknowledged).toEqual([a]);
        expect(await queueCounts(page)).toEqual(idle);
        // New acquisition, not a disconnected header read, is positive readmission evidence.
        await start.click();
        await expect.poll(async () => (await observation(page)).acquireRequests).toBe(2);
        await expect(cancel).toBeVisible();
        await cancel.click();
        await page.evaluate(() => window.activityReleaseRetryTest.grant());
        await expect.poll(async () => (await observation(page)).acknowledged).toEqual([a, b]);
        await expect(start).toBeEnabled();
        await expect(flow.locator('.automation-results tbody tr')).toHaveCount(0);
        await page.getByRole('button', { name: 'Serial', exact: true }).click();
        await serial.getByRole('button', { name: 'Disconnect', exact: true }).click();
        await expect(serial.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled();
        expect(await observation(page)).toEqual({
            acquireRequests: 2,
            grants: [a, b],
            releaseRequests: [a, a, b],
            acknowledged: [a, b],
            hostEffects: 2,
            hostLease: null,
            grantPending: false,
            retryPending: false,
            opens: 1,
            closes: 1,
            writes: 0,
            sshConnects: 0,
        });
    }
});
