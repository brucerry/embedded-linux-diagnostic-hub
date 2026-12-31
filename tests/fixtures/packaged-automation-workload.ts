import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { ServerChannel } from 'ssh2';
import { expect, type Page } from '@playwright/test';

const command = 'fixture automation capture\nUnicode € evidence';
const name = 'Stored Automation capture';
const stdout = Buffer.from('capture stdout €\0tail\n');
const stderr = Buffer.from('capture stderr\n');
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

type ReadDownload = (name: string, action: () => Promise<void>) => Promise<Buffer>;

export function automationCaptureTarget() {
    let calls = 0;
    return {
        count: () => calls,
        exec(request: string, channel: ServerChannel) {
            if (request !== command) return false;
            calls++;
            channel.write(stdout);
            channel.stderr.write(stderr);
            channel.exit(7);
            channel.end();
            return true;
        },
    };
}

export async function exercisePackagedAutomation(
    page: Page,
    download: ReadDownload,
    calls: () => number,
    viewerFormats: ReadonlyArray<'svg' | 'png' | 'pdf'> = ['svg', 'png', 'pdf'],
) {
    await page.getByRole('button', { name: 'Automation', exact: true }).click();
    const flow = page.getByRole('region', { name: 'Automation', exact: true });
    const stages = flow.getByRole('navigation', { name: 'Automation setup steps' });
    await stages.getByRole('button', { name: /Commands/ }).click();
    await flow.getByLabel('Step 1 name (optional)').fill(name);
    await flow.getByLabel('Command 1 script').fill(command);
    await stages.getByRole('button', { name: /Review/ }).click();
    const before = calls();
    await flow.getByRole('button', { name: 'Run once', exact: true }).click();
    await expect.poll(calls, { timeout: 12000 }).toBe(before + 1);
    await expect(flow.getByRole('status').filter({ hasText: 'Flow finished' })).toBeVisible();
    const results = flow.locator('[aria-label="Stored SSH captures"]');
    await expect(results.getByRole('heading', { name: 'Stored SSH results' })).toBeVisible();
    await expect(results.getByRole('row').filter({ hasText: name })).toBeVisible();
    const report = await download('capture.json', () =>
        results.getByRole('button', { name: 'Download QA results' }).click(),
    );
    const json = JSON.parse(report.toString('utf8'));
    assert.equal(json.schemaVersion, 3);
    assert.equal(json.captures.length, 1);
    const [saved] = json.captures;
    assert.equal(saved.capture.header.command, command);
    assert.equal(saved.capture.header.transport, 'ssh');
    assert.equal(saved.captureComplete, true);
    assert.equal(saved.outcome.completion, 'exit');
    assert.equal(saved.outcome.exitCode, 7);
    assert.equal(saved.verifiedCommittedBytes, stdout.length + stderr.length);
    for (const [stream, expected] of [
        ['stdout', stdout],
        ['stderr', stderr],
    ] as const) {
        const decoded = Buffer.concat(
            saved.rawObservations
                .filter((frame: { stream: string }) => frame.stream === stream)
                .map((frame: { base64: string }) => Buffer.from(frame.base64, 'base64')),
        );
        assert.deepEqual(decoded, expected);
    }

    await stages.getByRole('button', { name: /Commands/ }).click();
    await flow.getByRole('button', { name: 'Show flow', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Automation flow', exact: true });
    const exports = [];
    for (const extension of viewerFormats) {
        const format = extension.toUpperCase();
        const bytes = await download(`viewer.${extension}`, () =>
            dialog.getByRole('button', { name: `Export ${format}`, exact: true }).click(),
        );
        await expect(dialog.getByRole('status', { name: 'Flow export status' })).toContainText(
            `${format} exported`,
        );
        if (extension === 'svg') {
            const text = bytes.toString('utf8');
            assert.match(text, /<svg\b/);
            assert.match(text, /Unicode € evidence/);
        } else if (extension === 'png') {
            assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
            assert.ok(bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0);
        } else assert.equal(bytes.subarray(0, 8).toString(), '%PDF-1.4');
        exports.push({ format, bytes: bytes.length, sha256: hash(bytes) });
    }
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(flow.getByLabel('Command 1 script')).toHaveValue(command);
    assert.equal(calls(), before + 1);
    return {
        capture: { bytes: report.length, sha256: hash(report), exitCode: 7 },
        viewerExports: exports,
    };
}
