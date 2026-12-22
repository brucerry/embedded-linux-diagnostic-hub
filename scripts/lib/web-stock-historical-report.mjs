import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const maximum = 512 * 1024;
const reports = ['A', 'B'].map((id) => {
    const time = '2026-11-20T08:42:13.000Z';
    return {
        schemaVersion: 1,
        mode: 'ssh',
        endpoint: 'stock-historical-' + id.toLowerCase() + '.invalid:2222',
        username: 'synthetic-historical-evidence',
        capturedAt: time,
        results: [
            {
                id: 'identity',
                status: 'collected',
                exitCode: 0,
                command: 'historical test evidence; not executed',
                stdout: 'Linux\nstock ' + id + '\n6.1.0\nx86_64\n',
                stderr: 'Non-secret historical report marker ' + id,
                durationMs: 1,
                collectedAt: time,
                truncated: false,
            },
        ],
    };
});

export function inspectHistoricalExport(raw, expected) {
    assert.ok(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= maximum);
    const report = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    assert.equal(report.application, 'Diagnostic Hub');
    for (const k of ['schemaVersion', 'mode', 'endpoint', 'username', 'capturedAt'])
        assert.equal(report[k], expected[k]);
    for (const field of ['results', 'diagnostics']) {
        assert.ok(Array.isArray(report[field]) && report[field].length > 0);
        const identities = report[field].filter((x) => x.id === 'identity');
        assert.equal(identities.length, 1);
        for (const key of Object.keys(expected.results[0]))
            assert.equal(identities[0][key], expected.results[0][key]);
    }
    return { sha256: hash(raw), bytes: raw.length };
}

/** Workload input is synthetic historical data; browser UI, built program, download and
 * direct-browser RSS are physical. Does not assert capture, IndexedDB, GC or whole-role memory. */
export async function observeWebStockHistoricalReport(page, sampleBrowser) {
    const timeout = 5000;
    const expectedOrigin = new URL(page.url()).origin;
    const checkpoints = [];
    const exports = [];
    const importInput = page.getByLabel('Import diagnostic report', { exact: true });
    const importBytes = async (buffer) =>
        importInput.setInputFiles(
            {
                name: 'historical-stock-report.json',
                mimeType: 'application/json',
                buffer,
            },
            { timeout },
        );
    const snapshot = (report) => page.getByText('Snapshot: ' + report.endpoint, { exact: true });
    const safe = async () => {
        assert.equal(new URL(page.url()).origin, expectedOrigin);
        assert.equal(await page.evaluate(() => typeof window.diagnosticHub), 'undefined');
    };
    const save = async (report) => {
        const button = page.getByRole('button', { name: 'Export report', exact: true });
        const [download] = await Promise.all([
            page.waitForEvent('download', { timeout }),
            button.click({ timeout }),
        ]);
        const stream = await download.createReadStream();
        assert.ok(stream);
        const chunks = [];
        let total = 0;
        for await (const chunk of stream) {
            total += chunk.length;
            assert.ok(total <= maximum);
            chunks.push(Buffer.from(chunk));
        }
        const saved = inspectHistoricalExport(Buffer.concat(chunks), report);
        assert.equal(await download.failure(), null);
        await download.delete();
        return saved;
    };
    await safe();
    checkpoints.push({ phase: 'initial-observation', ...(await sampleBrowser()) });
    for (const [i, report] of reports.entries()) {
        await importBytes(Buffer.from(JSON.stringify(report)));
        await snapshot(report).waitFor({ state: 'visible', timeout });
        if (i === 0) {
            await importBytes(Buffer.from('{not-json'));
            await page
                .getByRole('alert')
                .filter({ hasText: 'The selected file is not valid JSON.' })
                .waitFor({ state: 'visible', timeout });
            await snapshot(report).waitFor({ state: 'visible', timeout });
        } else await snapshot(reports[0]).waitFor({ state: 'hidden', timeout });
        exports.push(await save(report));
        await safe();
        checkpoints.push({
            phase: i === 0 ? 'after-rejected-replacement-export' : 'after-valid-replacement-export',
            ...(await sampleBrowser()),
        });
    }
    assert.notEqual(exports[0].sha256, exports[1].sha256);
    const originBeforeReload = page.url();
    await page.reload({ waitUntil: 'domcontentloaded', timeout });
    assert.equal(page.url(), originBeforeReload);
    await page
        .getByRole('heading', { name: 'Device overview', exact: true })
        .waitFor({ state: 'visible', timeout });
    await safe();
    checkpoints.push({ phase: 'after-ordinary-reload', ...(await sampleBrowser()) });
    return {
        kind: 'stock-web-historical-report-io',
        exports,
        checkpoints,
        acceptedReports: 2,
        rejectedReplacementPreserved: true,
        reloadObserved: true,
        transport: null,
        captureCatalog: null,
        indexedDBVersionchange: null,
        rendererAndWorkerMemory: null,
        gcMode: 'unforced-no-gc-command',
        fullMemorySoak: null,
        releaseAcceptance: false,
    };
}
