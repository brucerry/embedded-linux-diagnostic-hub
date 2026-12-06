/** Actual App UI only. This helper never creates a stored capture or supplies owner counts. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import { expect, type Download, type Locator, type Page } from '@playwright/test';
import {
    CAPTURE_STORAGE,
    CaptureStorageError,
    captureVerifier,
    storedCapture,
    type CaptureFrame,
    type StoredCapture,
} from '../../shared/capture-store';
import type { CaptureReportFormat } from '../../shared/capture-report';
import type {} from './memory-product-app';
import type { ProductViewerDownload } from './memory-product-ui';
import type { NativeSaveFaultMode, runNativeSaveFault } from './memory-product-native-save-fault';

type Stream = CaptureFrame['stream'];
export interface ResultsCapture {
    id: string;
    sequence: number;
    transport: 'serial' | 'ssh';
    command: string;
    name?: string;
    state: 'complete' | 'incomplete';
    committedBytes: number;
    completion?: string | null;
    exitCode?: number | null;
    /** Caller derives these from the actual producer's known bytes, not from the exported file. */
    streams?: Partial<Record<Stream, { bytes: number; sha256: string }>>;
    /** Independently producer-derived complete UTF-8 projection, not inferred from report bytes. */
    readableOutput?: { bytes: number; sha256: string };
    readableTokens?: readonly string[];
}
export interface ResultsCatalogEvolution {
    mode: 'constant' | 'bounded-growing';
    previousIds: readonly string[];
    expectedAddedIds: readonly string[];
    bound: number;
}
export interface ResultsExportReadFault {
    realm: 'service-worker' | 'native-main';
    quotaMessage: string;
    arm(action: 'hold' | 'quota'): Promise<void>;
    status(): Promise<{
        method: 'read';
        action: 'hold' | 'quota';
        entered: boolean;
        released: boolean;
    }>;
    release(): Promise<void>;
    clear(): Promise<void>;
    /** Raw actual probes only; this helper makes no SW-owner verdict or zero-filled map. */
    snapshot?(): Promise<unknown>;
}
export interface ProductResultsOptions {
    timingMark?(label: string): void;
    transport: 'serial' | 'ssh';
    /** Complete actual catalog, including other-transport captures that must be preserved. */
    catalog: readonly ResultsCapture[];
    selection: readonly ResultsCapture[];
    search: { query: string; expectedIds: readonly string[] };
    evidenceDirectory: string;
    /** Explicit bounded semantic-fixture budget. Oversized downloads fail; they are never truncated. */
    maxDownloadBytes: number;
    requireCrossPage: boolean;
    clear: 'selected' | 'all-transport' | 'none';
    /** Replaces the actual page realm; schedule outside any same-realm memory/ledger baseline. */
    reopen: 'reload' | 'none';
    evolution?: ResultsCatalogEvolution;
    exportReadFault?: ResultsExportReadFault;
    nativeDownload?: ProductViewerDownload;
    hashOnlyNativeEvidence?: boolean;
    nativeEmptyRefusal?: (action: () => Promise<void>) => Promise<void>;
    nativeWriteFault?: (
        mode: NativeSaveFaultMode,
        ui: {
            invoke(): Promise<void>;
            cancel(): Promise<void>;
            expectResult(): Promise<void>;
        },
    ) => ReturnType<typeof runNativeSaveFault>;
    browserDownloads?: { count(): number };
}
const sha = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex');
const streams: Stream[] = ['serial', 'stdout', 'stderr'];
const sorted = (values: readonly string[]) => [...values].sort();
function exactIds(actual: readonly string[], expected: readonly string[]) {
    assert.equal(new Set(actual).size, actual.length, 'Duplicate capture membership.');
    assert.deepEqual(
        sorted(actual),
        sorted(expected),
        'Missing or substituted capture membership.',
    );
}
function record(value: unknown): Record<string, any> {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    return value as Record<string, any>;
}
function outcome(actual: unknown, expected: ResultsCapture) {
    if (expected.completion === undefined) return;
    if (expected.completion === null) return assert.equal(actual, null);
    const value = record(actual);
    assert.equal(value.completion, expected.completion);
    assert.equal(value.exitCode, expected.exitCode);
}
// Node-only verifier: canonical re-encoding rejects every non-alphabet/padding variation
// that Buffer would otherwise tolerate. Keep the same encoded and decoded frame bounds.
export function reportBase64Bytes(value: string): Uint8Array {
    if (typeof value !== 'string' || value.length > Math.ceil(CAPTURE_STORAGE.frameBytes / 3) * 4)
        throw new CaptureStorageError('integrity', 'Invalid stored raw byte encoding.');
    const bytes = Buffer.from(value, 'base64');
    if (bytes.length > CAPTURE_STORAGE.frameBytes || bytes.toString('base64') !== value)
        throw new CaptureStorageError('integrity', 'Noncanonical stored raw encoding.');
    return bytes;
}
function streamAccumulator() {
    const values = new Map<Stream, { bytes: number; hash: ReturnType<typeof createHash> }>();
    return {
        add(stream: Stream, bytes: Uint8Array) {
            assert.ok(streams.includes(stream), 'Unknown report stream.');
            let value = values.get(stream);
            if (!value) values.set(stream, (value = { bytes: 0, hash: createHash('sha256') }));
            value.bytes += bytes.length;
            value.hash.update(bytes);
        },
        finish(expected: ResultsCapture) {
            const summary = streams.map((stream) => {
                const value = values.get(stream);
                return {
                    stream,
                    bytes: value?.bytes ?? 0,
                    sha256: value ? value.hash.digest('hex') : sha(''),
                };
            });
            assert.equal(
                summary.reduce((sum, value) => sum + value.bytes, 0),
                expected.committedBytes,
            );
            if (expected.streams) {
                for (const actual of summary) {
                    const wanted: { bytes: number; sha256: string } = expected.streams[
                        actual.stream
                    ] ?? { bytes: 0, sha256: sha('') };
                    assert.equal(actual.bytes, wanted.bytes, 'Exact stream byte count differs.');
                    assert.equal(actual.sha256, wanted.sha256, 'Exact stream bytes differ.');
                }
            }
            return summary;
        },
    };
}

function assertReadableOutput(actual: string | Uint8Array | undefined, expected: ResultsCapture) {
    const wanted = expected.readableOutput;
    assert.ok(
        wanted,
        'Full readable output expectation is required; tokens cannot attest completeness.',
    );
    assert.ok(Number.isSafeInteger(wanted.bytes) && wanted.bytes >= 0);
    assert.match(wanted.sha256, /^[a-f0-9]{64}$/);
    assert.notEqual(actual, undefined, 'Readable output body is missing.');
    assert.equal(
        typeof actual === 'string' ? Buffer.byteLength(actual) : actual!.byteLength,
        wanted.bytes,
        'Complete readable output byte count differs.',
    );
    assert.equal(sha(actual!), wanted.sha256, 'Complete readable output body differs.');
}

/** Strict CSV parser supports quoted CR/LF and escaped quotes; never splits physical lines as rows. */
export function parseResultsCsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [],
        field = '',
        quoted = false,
        afterQuote = false,
        atStart = true;
    const unquotedSpan = /[^",\r\n]+/y;
    for (let index = 0; index < text.length; index++) {
        const c = text[index];
        if (quoted) {
            if (c === '"') {
                if (text[index + 1] === '"') {
                    field += '"';
                    index++;
                } else {
                    quoted = false;
                    afterQuote = true;
                }
            } else {
                const next = text.indexOf('"', index);
                assert.ok(next !== -1, 'Truncated quoted CSV field.');
                field += text.slice(index, next);
                index = next - 1;
            }
            continue;
        }
        if (c === '"') {
            assert.ok(atStart && !afterQuote, 'Unexpected CSV quote.');
            quoted = true;
            atStart = false;
            continue;
        }
        if (c === ',' || c === '\r' || c === '\n') {
            row.push(field);
            field = '';
            atStart = true;
            afterQuote = false;
            if (c !== ',') {
                if (c === '\r') {
                    assert.equal(text[index + 1], '\n', 'Bare CSV CR.');
                    index++;
                }
                rows.push(row);
                row = [];
            }
        } else {
            assert.ok(!afterQuote, 'Text after closing CSV quote.');
            unquotedSpan.lastIndex = index;
            const chunk = unquotedSpan.exec(text);
            assert.ok(chunk);
            field += chunk[0];
            index = unquotedSpan.lastIndex - 1;
            atStart = false;
        }
    }
    assert.equal(quoted, false, 'Truncated quoted CSV field.');
    if (field || row.length || !atStart || afterQuote) {
        row.push(field);
        rows.push(row);
    }
    return rows;
}

/** Parse only metadata outside the product's variable-length tilde fences. */
export function markdownResultsSections(text: string) {
    const sections: { id: string; command?: string; output?: string; outcome?: unknown }[] = [];
    let current: (typeof sections)[number] | undefined;
    let fence: { length: number; language: string; body: string[] } | undefined;
    for (const line of text.split('\n')) {
        if (fence) {
            if (line === '~'.repeat(fence.length)) {
                if (current && fence.language === 'sh') {
                    assert.equal(current.command, undefined);
                    current.command = fence.body.join('\n');
                }
                if (current && fence.language === 'text') {
                    assert.equal(current.output, undefined);
                    current.output = fence.body.join('\n');
                }
                if (current && fence.language === 'json') {
                    assert.equal(current.outcome, undefined);
                    current.outcome = JSON.parse(fence.body.join('\n'));
                }
                fence = undefined;
            } else fence.body.push(line);
            continue;
        }
        const open = /^(~{3,})([a-z]*)$/.exec(line);
        if (open) {
            fence = { length: open[1].length, language: open[2], body: [] };
            continue;
        }
        const id = /^\*\*Capture ID:\*\* ([a-f0-9-]{36})(?:\s|$)/.exec(line);
        if (id) {
            current = { id: id[1] };
            sections.push(current);
        }
    }
    assert.equal(fence, undefined, 'Truncated Markdown code fence.');
    return sections;
}

export function assertResultsCatalogEvolution(
    currentIds: readonly string[],
    evolution: ResultsCatalogEvolution,
) {
    assert.ok(
        Number.isSafeInteger(evolution.bound) && evolution.bound > 0 && evolution.bound <= 500,
    );
    assert.ok(
        currentIds.length <= evolution.bound,
        'Actual catalog exceeds its explicit test profile bound.',
    );
    exactIds(evolution.previousIds, [...new Set(evolution.previousIds)]);
    const old = new Set(evolution.previousIds),
        current = new Set(currentIds);
    assert.equal(current.size, currentIds.length);
    const added = currentIds.filter((id) => !old.has(id));
    const removed = evolution.previousIds.filter((id) => !current.has(id));
    assert.deepEqual(removed, [], 'A removed catalog item cannot hide a newly retained capture.');
    exactIds(added, evolution.expectedAddedIds);
    if (evolution.mode === 'constant')
        assert.deepEqual(added, [], 'Constant catalog membership grew.');
    else assert.equal(evolution.mode, 'bounded-growing');
    return {
        mode: evolution.mode,
        count: currentIds.length,
        addedIds: added,
        removedIds: removed,
        bound: evolution.bound,
    };
}

/** Semantic validation of actual downloaded bytes. Does not fetch or manufacture capture data. */
export function inspectProductResultsReport(
    format: CaptureReportFormat,
    bytes: Uint8Array,
    expected: readonly ResultsCapture[],
) {
    assert.ok(expected.length > 0);
    exactIds(
        expected.map((value) => value.id),
        [...new Set(expected.map((value) => value.id))],
    );
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const byId = new Map(expected.map((value) => [value.id, value]));
    if (format === 'json') {
        const value = record(JSON.parse(text));
        assert.equal(value.schemaVersion, 3);
        assert.ok(Array.isArray(value.captures));
        assert.ok(
            Number.isSafeInteger(value.throughSequence) &&
                value.throughSequence >= Math.max(...expected.map((item) => item.sequence)),
            'Pinned report sequence differs.',
        );
        exactIds(
            value.captures.map((row: any) => row.capture.id),
            [...byId.keys()],
        );
        let total = 0,
            complete = 0;
        for (const input of value.captures) {
            const row = record(input),
                capture = storedCapture(row.capture as StoredCapture),
                wanted = byId.get(capture.id)!;
            assert.equal(row.schemaVersion, 3);
            assert.equal(capture.header.command, wanted.command);
            assert.equal(capture.header.transport, wanted.transport);
            assert.equal(capture.sequence, wanted.sequence);
            if (wanted.name !== undefined) assert.equal(capture.header.name, wanted.name);
            assert.equal(capture.state, wanted.state);
            assert.equal(capture.committedBytes, wanted.committedBytes);
            assert.equal(row.captureComplete, wanted.state === 'complete');
            assert.equal(row.verifiedCommittedBytes, wanted.committedBytes);
            outcome(row.outcome, wanted);
            const verify = captureVerifier(capture),
                raw = streamAccumulator();
            assert.ok(Array.isArray(row.rawObservations));
            for (const encoded of row.rawObservations) {
                const { base64, ...provenance } = record(encoded),
                    frame = { ...provenance, bytes: reportBase64Bytes(base64) } as CaptureFrame;
                verify.append(frame);
                raw.add(frame.stream, frame.bytes);
            }
            verify.finish();
            raw.finish(wanted);
            total += wanted.committedBytes;
            if (wanted.state === 'complete') complete++;
        }
        assert.deepEqual(value.summary, {
            captures: expected.length,
            complete,
            incomplete: expected.length - complete,
            verifiedCommittedBytes: total,
        });
        return {
            format,
            captures: expected.length,
            captureIds: [...byId.keys()],
            identityAttested: true,
            bytes: bytes.length,
            sha256: sha(bytes),
        };
    }
    if (format === 'csv') {
        const [header, ...rows] = parseResultsCsv(text);
        const required = [
            'capture_id',
            'sequence',
            'name',
            'command',
            'capture_state',
            'reason',
            'committed_bytes',
            'observed_bytes',
            'completed_observations',
            'partial_observation',
            'receive_clock',
            'record_started_utc',
            'finalized_or_recovered_utc',
            'observation',
            'received_utc',
            'stream',
            'observation_offset',
            'observation_bytes',
            'raw_base64_prefixed',
            'transformedFields',
            'outcome_json_base64_prefixed',
            'export_scope',
        ];
        assert.deepEqual(header, required, 'Actual CSV schema changed.');
        const seen = new Set<string>(),
            raw = new Map<string, ReturnType<typeof streamAccumulator>>();
        for (const cells of rows) {
            assert.equal(cells.length, header.length, 'CSV cell count differs.');
            const row = Object.fromEntries(header.map((name, index) => [name, cells[index]])),
                wanted = byId.get(row.capture_id);
            assert.ok(wanted, 'Unexpected CSV capture.');
            seen.add(wanted.id);
            let accumulator = raw.get(wanted.id);
            if (!accumulator) raw.set(wanted.id, (accumulator = streamAccumulator()));
            const transformed = new Set(row.transformedFields.split(';').filter(Boolean));
            const original = (name: string) =>
                transformed.has(name)
                    ? (assert.ok(row[name].startsWith("'")), row[name].slice(1))
                    : row[name];
            assert.equal(original('command'), wanted.command);
            if (wanted.name !== undefined) assert.equal(original('name'), wanted.name);
            assert.equal(Number(row.sequence), wanted.sequence);
            assert.equal(row.capture_state, wanted.state);
            assert.equal(Number(row.committed_bytes), wanted.committedBytes);
            if (row.stream) {
                assert.ok(row.raw_base64_prefixed.startsWith('base64:'));
                accumulator.add(
                    row.stream as Stream,
                    reportBase64Bytes(row.raw_base64_prefixed.slice(7)),
                );
            } else assert.equal(row.raw_base64_prefixed, 'base64:');
            if (wanted.completion !== undefined) {
                if (wanted.completion === null) assert.equal(row.outcome_json_base64_prefixed, '');
                else {
                    assert.ok(row.outcome_json_base64_prefixed.startsWith('base64:'));
                    outcome(
                        JSON.parse(
                            Buffer.from(
                                row.outcome_json_base64_prefixed.slice(7),
                                'base64',
                            ).toString('utf8'),
                        ),
                        wanted,
                    );
                }
            }
        }
        exactIds([...seen], [...byId.keys()]);
        for (const wanted of expected) raw.get(wanted.id)!.finish(wanted);
        return {
            format,
            captures: seen.size,
            captureIds: [...seen],
            identityAttested: true,
            bytes: bytes.length,
            sha256: sha(bytes),
        };
    }
    if (format === 'markdown') {
        const sections = markdownResultsSections(text);
        exactIds(
            sections.map((value) => value.id),
            [...byId.keys()],
        );
        for (const section of sections) {
            const wanted = byId.get(section.id)!;
            assert.equal(section.command, wanted.command);
            outcome(section.outcome ?? null, wanted);
            assertReadableOutput(section.output, wanted);
            for (const token of wanted.readableTokens ?? [])
                assert.ok(
                    section.output?.includes(token),
                    'Readable Markdown output omitted expected content.',
                );
        }
        assert.ok(text.includes('**Export integrity:** all ' + expected.length + ' captures'));
        return {
            format,
            captures: expected.length,
            captureIds: sections.map((value) => value.id),
            identityAttested: true,
            readableOutputAttested: true,
            bytes: bytes.length,
            sha256: sha(bytes),
        };
    }
    assert.equal(format, 'text');
    assert.ok(text.includes('\nCaptures: ' + expected.length + ';'), 'Text report count differs.');
    const raw = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let cursor = 0;
    for (const wanted of [...expected].sort((a, b) => a.sequence - b.sequence)) {
        assert.ok(
            wanted.readableOutput,
            'Full readable output expectation is required; tokens cannot attest completeness.',
        );
        const marker = Buffer.from(
            '\nCommand:\n' + wanted.command + '\nReceived output (UTF-8 projection):\n',
        );
        const position = raw.indexOf(marker, cursor);
        assert.ok(position >= cursor, 'Text command omitted.');
        const begin = position + marker.length,
            end = begin + wanted.readableOutput.bytes;
        assertReadableOutput(raw.subarray(begin, end), wanted);
        assert.equal(raw[end], 10, 'Text output/schema separator is missing.');
        cursor = end + 1;
        for (const token of wanted.readableTokens ?? [])
            assert.ok(text.includes(token), 'Readable text output omitted expected content.');
    }
    assert.equal(cursor, raw.length, 'Text report has trailing or substituted output sections.');
    return {
        format,
        captures: expected.length,
        captureIds: null,
        identityAttested: false,
        readableOutputAttested: true,
        bytes: bytes.length,
        sha256: sha(bytes),
        limitation:
            'Text schema omits capture IDs; count/command/output semantics do not independently prove ID membership.',
    };
}

async function actualCatalog(page: Page) {
    return page.evaluate(() => window.memoryProduct.catalog());
}
function assertCatalog(
    rows: Awaited<ReturnType<typeof actualCatalog>>,
    expected: readonly ResultsCapture[],
) {
    exactIds(
        rows.map((row) => row.id),
        expected.map((row) => row.id),
    );
    for (const wanted of expected) {
        const row = rows.find((value) => value.id === wanted.id)!;
        assert.equal(row.command, wanted.command);
        assert.equal(row.sequence, wanted.sequence);
        assert.equal(row.state, wanted.state);
        assert.equal(row.committedBytes, wanted.committedBytes);
    }
}
async function resultsView(page: Page, transport: 'serial' | 'ssh') {
    await page.getByRole('button', { name: 'Automation', exact: true }).click();
    const flow = page.getByRole('region', { name: 'Automation', exact: true });
    await flow
        .getByRole('navigation', { name: 'Automation setup steps' })
        .getByRole('button', { name: /Connection/ })
        .click();
    await flow.getByLabel('Automation transport', { exact: true }).selectOption(transport);
    if (transport === 'ssh')
        await flow
            .getByLabel('SSH execution mode', { exact: true })
            .selectOption('independent-script');
    const view = flow.locator(
        '[aria-label="Stored ' + (transport === 'serial' ? 'Serial' : 'SSH') + ' captures"]',
    );
    await expect(view).toBeVisible();
    await expect(
        view.getByRole('button', { name: 'Refresh stored results', exact: true }),
    ).toBeEnabled();
    return view;
}
const visibleIds = (view: Locator) =>
    view
        .locator('tbody tr[data-capture-id]')
        .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-capture-id')!));
async function ready(view: Locator) {
    await expect(view.locator('.automation-results')).toHaveAttribute('aria-busy', 'false');
    await expect(
        view.getByRole('button', { name: 'Refresh stored results', exact: true }),
    ).toBeEnabled();
}
async function resetFilters(view: Locator) {
    await view.getByLabel('Search automation results', { exact: true }).fill('');
    await view.getByLabel('Result command filter', { exact: true }).fill('');
    await view.getByLabel('Result completion filter', { exact: true }).selectOption('');
    await view.getByRole('button', { name: 'Refresh stored results', exact: true }).click();
    const first = view.getByRole('button', { name: 'First page', exact: true });
    if (await first.isEnabled()) await first.click();
}
async function waitFirstPage(view: Locator, ids: readonly string[]) {
    await expect
        .poll(async () => {
            const actual = await visibleIds(view),
                next = await view
                    .getByRole('button', { name: 'Next page', exact: true })
                    .isEnabled();
            return (
                actual.length <= 20 &&
                actual.every((id, index) => id === ids[index]) &&
                (ids.length ? actual.length > 0 : actual.length === 0) &&
                (next ? actual.length < ids.length : actual.length === ids.length)
            );
        })
        .toBe(true);
    await ready(view);
}
async function boundedDownload(
    page: Page,
    view: Locator,
    format: CaptureReportFormat,
    expected: readonly ResultsCapture[],
    directory: string,
    limit: number,
    nativeDownload?: ProductViewerDownload,
    browserDownloads?: { count(): number },
    hashOnlyNativeEvidence = false,
) {
    await view.getByLabel('Export format', { exact: true }).selectOption(format);
    if (nativeDownload) {
        const extension = { markdown: 'md', text: 'txt', json: 'json', csv: 'csv' }[format];
        const bytes = await nativeDownload(extension, () =>
            view.getByRole('button', { name: 'Download QA results', exact: true }).click(),
        );
        assert.ok(bytes.length > 0 && bytes.length <= limit);
        const destination = hashOnlyNativeEvidence
            ? null
            : path.join(directory, randomUUID() + '.' + extension);
        if (destination !== null) await fs.writeFile(destination, bytes, { flag: 'wx' });
        const result = inspectProductResultsReport(format, bytes, expected);
        await expect(
            view.getByRole('button', { name: 'Download QA results', exact: true }),
        ).toBeEnabled();
        return {
            ...result,
            path: destination,
            suggestedFilename: null,
            ...(browserDownloads
                ? {
                      browserAttestation:
                          'Actual CDP download begin/progress/completed-file receipt is emitted by the supplied browser host.',
                  }
                : {
                      nativeAttestation:
                          'Actual Electron will-download/done receipt is emitted by the supplied native host.',
                  }),
        };
    }
    let observed: Download | undefined,
        duplicate = false;
    const listener = (file: Download) => {
        if (observed) duplicate = true;
        else observed = file;
    };
    page.on('download', listener);
    try {
        await view.getByRole('button', { name: 'Download QA results', exact: true }).click();
        await expect.poll(() => Boolean(observed)).toBe(true);
        const download = observed!;
        assert.equal(await download.failure(), null);
        const destination = path.join(
            directory,
            randomUUID() + '.' + { markdown: 'md', text: 'txt', json: 'json', csv: 'csv' }[format],
        );
        await download.saveAs(destination);
        const before = await fs.lstat(destination);
        assert.ok(
            before.isFile() && !before.isSymbolicLink() && before.size > 0 && before.size <= limit,
            'Actual report exceeds the explicitly bounded semantic fixture budget.',
        );
        const chunks: Buffer[] = [];
        let length = 0;
        for await (const chunk of createReadStream(destination)) {
            length += chunk.length;
            assert.ok(length <= limit);
            chunks.push(chunk);
        }
        const bytes = Buffer.concat(chunks),
            result = inspectProductResultsReport(format, bytes, expected);
        assert.equal(duplicate, false);
        await expect(
            view.getByRole('button', { name: 'Download QA results', exact: true }),
        ).toBeEnabled();
        return { ...result, path: destination, suggestedFilename: download.suggestedFilename() };
    } finally {
        page.off('download', listener);
    }
}
async function assertFailedDownloads(downloads: readonly Download[]) {
    for (const file of downloads)
        assert.ok(
            await file.failure(),
            'A failed/cancelled export produced an acknowledged successful file.',
        );
}

export async function exerciseProductResultsReadFault(
    page: Page,
    view: Locator,
    hook: ResultsExportReadFault,
    action: 'hold' | 'quota',
    browserDownloads?: { count(): number },
) {
    assert.ok(['service-worker', 'native-main'].includes(hook.realm));
    assert.ok(hook.quotaMessage.length > 0);
    const downloads: Download[] = [],
        listener = (file: Download) => downloads.push(file);
    page.on('download', listener);
    const browserDownloadBaseline = browserDownloads?.count();
    let armed = false;
    try {
        await hook.arm(action);
        armed = true;
        await view.getByLabel('Export format', { exact: true }).selectOption('json');
        await view.getByRole('button', { name: 'Download QA results', exact: true }).click();
        await expect.poll(async () => (await hook.status()).entered).toBe(true);
        const entered = await hook.status();
        assert.equal(entered.method, 'read');
        assert.equal(entered.action, action);
        let heldSnapshot: unknown;
        if (action === 'hold') {
            assert.equal(entered.released, false);
            await expect(
                view.getByRole('button', { name: 'Cancel export', exact: true }),
            ).toBeVisible();
            await view.getByRole('button', { name: 'Cancel export', exact: true }).click();
            await expect(
                view.getByRole('button', { name: 'Download QA results', exact: true }),
            ).toBeDisabled();
            heldSnapshot = await hook.snapshot?.();
            await hook.release();
        }
        await expect(view.getByRole('alert')).toContainText(
            action === 'hold' ? 'Export cancelled.' : hook.quotaMessage,
        );
        await expect(
            view.getByRole('button', { name: 'Download QA results', exact: true }),
        ).toBeEnabled();
        await assertFailedDownloads(downloads);
        if (browserDownloads)
            assert.equal(
                browserDownloads.count(),
                browserDownloadBaseline,
                'Failed/cancelled Results export started an actual browser download.',
            );
        return {
            action,
            actualStatus: await hook.status(),
            heldSnapshot,
            quiescentSnapshot: await hook.snapshot?.(),
            ownershipVerdict:
                'unassessed; raw probe snapshots require the primary adapter' as const,
        };
    } finally {
        page.off('download', listener);
        if (armed) {
            const state = await hook.status();
            if (state.entered && !state.released && state.action === 'hold') await hook.release();
            await hook.clear();
        }
    }
}

/** Caller provides only real produced IDs/bytes; no fixture seed or ownership fake is implemented. */
export async function exerciseProductResults(page: Page, input: ProductResultsOptions) {
    assert.ok(path.isAbsolute(input.evidenceDirectory));
    assert.ok(Number.isSafeInteger(input.maxDownloadBytes) && input.maxDownloadBytes > 0);
    assert.ok(input.catalog.length <= 500 && input.selection.length > 0);
    assert.ok(
        input.search.query.length > 0 &&
            input.search.query.length <= 256 &&
            input.search.expectedIds.length <= 20 &&
            input.search.expectedIds.length > 0,
    );
    const all = [...input.catalog].sort((a, b) => a.sequence - b.sequence),
        byId = new Map(all.map((value) => [value.id, value]));
    for (const item of input.selection) {
        assert.equal(item.transport, input.transport);
        const catalogItem = byId.get(item.id);
        assert.ok(catalogItem);
        for (const key of [
            'id',
            'sequence',
            'transport',
            'command',
            'state',
            'committedBytes',
        ] as const)
            assert.equal(catalogItem[key], item[key]);
        assert.ok(
            item.streams && item.completion !== undefined,
            'Selected semantic fixtures need independent expected stream hashes and outcome semantics.',
        );
        byId.set(item.id, item);
    }
    const scoped = all
        .filter((value) => value.transport === input.transport)
        .map((value) => byId.get(value.id)!);
    input.timingMark?.('results-catalog-and-selection');
    assertCatalog(await actualCatalog(page), all);
    const evolution = input.evolution
        ? assertResultsCatalogEvolution(
              all.map((value) => value.id),
              input.evolution,
          )
        : null;
    if (input.hashOnlyNativeEvidence)
        assert.ok(
            input.nativeDownload && !input.browserDownloads,
            'Raw output copy may be skipped only by the bounded native evidence consumer.',
        );
    const directory = input.hashOnlyNativeEvidence
        ? input.evidenceDirectory
        : await (async () => {
              await fs.mkdir(input.evidenceDirectory, { recursive: true });
              const target = path.join(
                  await fs.realpath(input.evidenceDirectory),
                  'results-' + randomUUID(),
              );
              await fs.mkdir(target);
              return target;
          })();
    let view = await resultsView(page, input.transport);
    await resetFilters(view);
    await waitFirstPage(
        view,
        scoped.map((value) => value.id),
    );
    const clearSelection = view.getByRole('button', { name: 'Clear selection', exact: true });
    if (await clearSelection.isEnabled()) await clearSelection.click();
    const selected = new Set(input.selection.map((value) => value.id)),
        pages: string[][] = [],
        selectedPages = new Set<number>();
    let previous: string[] = [];
    while (true) {
        await ready(view);
        const ids = await visibleIds(view);
        assert.ok(ids.length <= 20);
        if (pages.length) assert.notDeepEqual(ids, previous, 'Next page did not advance.');
        assert.deepEqual(
            ids,
            scoped
                .slice(pages.flat().length, pages.flat().length + ids.length)
                .map((value) => value.id),
        );
        for (const id of ids)
            if (selected.has(id)) {
                await view.locator('tr[data-capture-id="' + id + '"] input[type=checkbox]').check();
                selectedPages.add(pages.length);
            }
        pages.push(ids);
        previous = ids;
        assert.ok(pages.length <= 500, 'Actual catalog traversal did not terminate.');
        const next = view.getByRole('button', { name: 'Next page', exact: true });
        if (!(await next.isEnabled())) break;
        await next.click();
        await expect.poll(() => visibleIds(view)).not.toEqual(previous);
    }
    exactIds(
        pages.flat(),
        scoped.map((value) => value.id),
    );
    if (input.requireCrossPage) {
        assert.ok(
            pages.length > 1 && selectedPages.size > 1,
            'Produce/select actual captures on different pages; a small catalog cannot qualify pagination.',
        );
    }
    const covered = ['stored-results-bounded-pages'];
    if (selectedPages.size > 1) covered.push('stored-results-cross-page-selection');
    await view.getByLabel('Export scope', { exact: true }).selectOption('selected');
    const exports = [];
    for (const format of ['json', 'csv', 'markdown', 'text'] as const) {
        input.timingMark?.('selected-' + format);
        exports.push(
            await boundedDownload(
                page,
                view,
                format,
                input.selection,
                directory,
                input.maxDownloadBytes,
                input.nativeDownload,
                input.browserDownloads,
                input.hashOnlyNativeEvidence,
            ),
        );
        covered.push('stored-results-' + format + '-download-semantics');
    }
    input.timingMark?.('results-filter-search');
    const searchExpected = input.search.expectedIds
        .map((id) => {
            const value = byId.get(id);
            assert.ok(value && value.transport === input.transport);
            return value;
        })
        .sort((a, b) => a.sequence - b.sequence);
    await view.getByLabel('Search automation results', { exact: true }).fill(input.search.query);
    await expect.poll(() => visibleIds(view)).toEqual(searchExpected.map((value) => value.id));
    await ready(view);
    input.timingMark?.('results-filtered-export');
    await view.getByLabel('Export scope', { exact: true }).selectOption('filtered');
    exports.push(
        await boundedDownload(
            page,
            view,
            'json',
            searchExpected,
            directory,
            input.maxDownloadBytes,
            input.nativeDownload,
            input.browserDownloads,
            input.hashOnlyNativeEvidence,
        ),
    );
    covered.push('stored-results-search-filtered-export');
    input.timingMark?.('results-reset-filters');
    await resetFilters(view);
    await waitFirstPage(
        view,
        scoped.map((value) => value.id),
    );
    input.timingMark?.('results-all-export');
    await view.getByLabel('Export scope', { exact: true }).selectOption('all');
    exports.push(
        await boundedDownload(
            page,
            view,
            'json',
            scoped,
            directory,
            input.maxDownloadBytes,
            input.nativeDownload,
            input.browserDownloads,
            input.hashOnlyNativeEvidence,
        ),
    );
    covered.push('stored-results-all-export-membership');
    input.timingMark?.('results-faults-and-finalize');
    const nativeWriteFaults = [];
    if (input.nativeWriteFault) {
        assert.ok(input.nativeDownload && !input.browserDownloads);
        await view.getByLabel('Export scope', { exact: true }).selectOption('selected');
        await view.getByLabel('Export format', { exact: true }).selectOption('json');
        const download = view.getByRole('button', { name: 'Download QA results', exact: true });
        const invoke = () => download.click();
        for (const mode of ['cancel', 'enospc'] as const) {
            const receipt = await input.nativeWriteFault(mode, {
                invoke,
                async cancel() {
                    await view.getByRole('button', { name: 'Cancel export', exact: true }).click();
                    await expect(
                        view.getByText('Waiting for export cleanup…', { exact: true }),
                    ).toBeVisible();
                    await expect(download).toBeDisabled();
                },
                async expectResult() {
                    if (mode === 'cancel') {
                        await expect(
                            view.getByText('Export cancelled.', { exact: true }),
                        ).toBeVisible();
                    } else {
                        await expect(
                            view.getByText(
                                'Export did not complete; stored captures are retained.',
                                { exact: true },
                            ),
                        ).toBeVisible();
                        await expect(view.getByRole('alert')).toContainText('ENOSPC');
                        await expect(
                            view.getByText('Export cancelled.', { exact: true }),
                        ).toHaveCount(0);
                    }
                    await expect(download).toBeEnabled();
                },
            });
            assert.equal(receipt.mode, mode);
            assert.equal(receipt.writerJoined, true);
            assert.equal(receipt.temporaryAbsent, true);
            assertCatalog(await actualCatalog(page), all);
            const bytes = await input.nativeDownload('json', invoke);
            assert.ok(bytes.length > 0 && bytes.length <= input.maxDownloadBytes);
            const retry = inspectProductResultsReport('json', bytes, input.selection);
            await expect(view.getByText('Export saved.', { exact: true })).toBeVisible();
            assertCatalog(await actualCatalog(page), all);
            nativeWriteFaults.push({ ...receipt, retry });
        }
    }
    const faultResults = [];
    if (input.exportReadFault) {
        await view.getByLabel('Export scope', { exact: true }).selectOption('selected');
        for (const action of ['hold', 'quota'] as const) {
            faultResults.push(
                await exerciseProductResultsReadFault(
                    page,
                    view,
                    input.exportReadFault,
                    action,
                    input.browserDownloads,
                ),
            );
            assertCatalog(await actualCatalog(page), all);
            covered.push(
                action === 'hold'
                    ? 'stored-results-cancel-held-read'
                    : 'stored-results-read-failure-preserves-catalog',
            );
        }
    }
    await view.getByLabel('Export scope', { exact: true }).selectOption('filtered');
    await view
        .getByLabel('Search automation results', { exact: true })
        .fill('__no_results_' + randomUUID());
    await expect.poll(() => visibleIds(view)).toEqual([]);
    await ready(view);
    const refusedDownloads: Download[] = [],
        refusalListener = (file: Download) => refusedDownloads.push(file);
    page.on('download', refusalListener);
    const browserRefusalBaseline = input.browserDownloads?.count();
    try {
        const attempt = async () => {
            await view.getByRole('button', { name: 'Download QA results', exact: true }).click();
            await expect(view.getByRole('alert')).toContainText(
                'No stored captures match this export.',
            );
            await expect(
                view.getByRole('button', { name: 'Download QA results', exact: true }),
            ).toBeEnabled();
        };
        if (input.nativeEmptyRefusal) {
            assert.ok(input.nativeDownload && !input.browserDownloads);
            await input.nativeEmptyRefusal(attempt);
        } else {
            await attempt();
        }
        await assertFailedDownloads(refusedDownloads);
        if (input.browserDownloads)
            assert.equal(
                input.browserDownloads.count(),
                browserRefusalBaseline,
                'Empty Results refusal started an actual browser download.',
            );
    } finally {
        page.off('download', refusalListener);
    }
    assertCatalog(await actualCatalog(page), all);
    covered.push('stored-results-empty-export-refusal');
    await resetFilters(view);
    await waitFirstPage(
        view,
        scoped.map((value) => value.id),
    );
    await view.getByRole('button', { name: 'Clear retained results', exact: true }).click();
    await expect(
        view.getByRole('group', { name: 'Confirm stored capture deletion', exact: true }),
    ).toBeVisible();
    await view.getByRole('button', { name: 'Keep captures', exact: true }).click();
    assertCatalog(await actualCatalog(page), all);
    covered.push('stored-results-clear-refusal-preserves-catalog');
    let remaining = all;
    if (input.clear !== 'none') {
        if (input.clear === 'selected') {
            await view
                .getByRole('button', { name: 'Delete selected captures', exact: true })
                .click();
            remaining = all.filter((value) => !selected.has(value.id));
        } else {
            await view.getByRole('button', { name: 'Clear retained results', exact: true }).click();
            await view
                .getByRole('button', {
                    name:
                        'Delete all stored ' +
                        (input.transport === 'serial' ? 'Serial' : 'SSH') +
                        ' captures',
                    exact: true,
                })
                .click();
            remaining = all.filter((value) => value.transport !== input.transport);
        }
        await expect
            .poll(async () => (await actualCatalog(page)).map((value) => value.id).sort())
            .toEqual(remaining.map((value) => value.id).sort());
        assertCatalog(await actualCatalog(page), remaining);
        covered.push('stored-results-clear-' + input.clear + '-exact-membership');
    }
    let reopenSnapshot: unknown;
    if (input.reopen === 'reload') {
        await page.evaluate(async () => {
            const state = window.memoryProduct.serial.snapshot();
            if (
                state.opens !== state.closes ||
                state.readerActive ||
                state.writerActive ||
                state.pumping ||
                window.memoryProduct.runnerState().busy
            )
                throw Error(
                    'Actual producers must be quiescent before replacing the Results page realm.',
                );
            window.memoryProduct.unmount();
            await window.memoryProduct.closeRepository();
        });
        await page.reload();
        await page.waitForFunction(() => Boolean(window.memoryProduct));
        reopenSnapshot = await page.evaluate(() => window.memoryProduct.serial.snapshot());
        const actual = reopenSnapshot as { opens: number; sent: number };
        assert.equal(actual.opens, 0);
        assert.equal(actual.sent, 0);
        assertCatalog(await actualCatalog(page), remaining);
        view = await resultsView(page, input.transport);
        await resetFilters(view);
        await waitFirstPage(
            view,
            remaining
                .filter((value) => value.transport === input.transport)
                .map((value) => value.id),
        );
        covered.push('stored-results-real-profile-reopen-after-page-reload');
    }
    return {
        covered,
        pages,
        exports,
        faultResults,
        nativeWriteFaults,
        evolution,
        remainingIds: remaining.map((value) => value.id),
        reopenSnapshot,
        capabilities: {
            fullOutputSearchOrigin: {
                status: 'unassessed',
                reason: 'Matched IDs and filtered export are checked; the actual producer must bind an output-only search token beyond the real preview boundary.',
            },
            exportReadFaults: input.exportReadFault
                ? {
                      status: 'exercised-actual-hook',
                      reason: 'Actual UI outcomes checked; raw owner probes still need primary assessment.',
                  }
                : {
                      status: 'unsupported',
                      reason: 'Page begin/append/seal/record hooks do not hold/fail the service-worker read generator; supply a real SW adapter.',
                  },
            serviceWorkerOwners: {
                status: 'unsupported',
                reason: 'This helper has no independently verified broker/worker/IDB ownership adapter and fills no counts with zero.',
            },
            consoleJournal: {
                status: 'unsupported',
                reason: 'Persistent-console journal has a separate catalog/report schema; current memoryProduct.catalog is the command capture repository.',
            },
            textIdentity: {
                status: 'unsupported',
                reason: 'Text schema has no capture IDs; only its command/output/count semantics are attested.',
            },
            pagination:
                selectedPages.size > 1
                    ? {
                          status: 'exercised',
                          reason: 'Actual selection identities spanned rendered pages.',
                      }
                    : { status: 'unsupported', reason: 'No actual cross-page selection occurred.' },
            memoryQualification: {
                status: 'unassessed',
                reason: 'UI/catalog semantics are not GC, backing-store, slope/policy, native-process or release qualification.',
            },
        },
    };
}
