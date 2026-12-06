import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { NativeCaptureHost } from '../electron/capture-host';
import { NativeCaptureStore } from '../electron/capture-store';
import { NativeCaptureRepository } from '../src/features/automation/capture/native-repository';
import { CaptureWriter } from '../shared/capture-writer';

function gate() {
    let open!: () => void;
    const promise = new Promise<void>((r) => {
        open = r;
    });
    return { promise, open };
}
async function fixture(t: TestContext, choose?: (file: string) => Promise<string | null>) {
    const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'hub-results-owned-'));
    const file = path.join(dir, 'out.json');
    await fs.writeFile(file, 'old bytes');
    const host = await NativeCaptureHost.open(dir, { profileOwned: true }, () =>
        choose ? choose(file) : Promise.resolve(file),
    );
    t.after(async () => {
        await host.shutdown();
        await fs.rm(dir, { recursive: true, force: true });
    });
    const repo = await NativeCaptureRepository.open((request) => host.dispatch(request));
    const writer = await CaptureWriter.begin(repo, {
        transport: 'serial',
        receiveTimeSource: 'local-client',
        runId: 'owned-try',
        stepId: 'one',
        name: 'fixture',
        command: 'synthetic',
        startedAt: '2026-12-06T00:00:00.000Z',
    });
    await writer.append(
        new TextEncoder().encode('identical raw bytes'),
        '2026-12-06T00:00:00.000Z',
        'serial',
    );
    const cap = await writer.finish('prompt-observed');
    const prepare = async () => {
        const r = await host.dispatch({
            op: 'export-prepare',
            format: 'json',
            scope: { ids: [cap.id] },
        });
        assert.equal(r.ok, true);
        if (!r.ok) throw Error('prepare refused');
        assert.equal(typeof r.value, 'string');
        return r.value as string;
    };
    return { dir, file, host, repo, cap, prepare };
}
test(
    'explicit cancel joins the trusted picker and never overwrites the existing destination',
    { timeout: 10000 },
    async (t) => {
        const picking = gate(),
            release = gate();
        const { dir, file, host, repo, cap, prepare } = await fixture(t, async (name) => {
            picking.open();
            await release.promise;
            return name;
        });
        const attempt = await prepare(),
            writing = host.dispatch({ op: 'export-run', attempt });
        try {
            await picking.promise;
            let acknowledged = false;
            const cancelling = host.dispatch({ op: 'export-cancel', attempt });
            void cancelling.then(() => {
                acknowledged = true;
            });
            await new Promise<void>((r) => setImmediate(r));
            assert.equal(acknowledged, false);
            assert.equal(await fs.readFile(file, 'utf8'), 'old bytes');
            release.open();
            assert.deepEqual(await cancelling, { ok: true, value: false });
            assert.deepEqual(await writing, { ok: true, value: false });
            assert.equal(await fs.readFile(file, 'utf8'), 'old bytes');
            assert.equal((await fs.readdir(dir)).filter((x) => x.endsWith('.tmp')).length, 0);
            await repo.delete(cap.id);
        } finally {
            release.open();
            await writing;
        }
    },
);
test(
    'cancel during streaming waits for actual reader close and removes temporary file',
    { timeout: 10000 },
    async (t) => {
        const { dir, file, host, repo, cap, prepare } = await fixture(t);
        const reading = gate(),
            release = gate(),
            original = NativeCaptureStore.prototype.read;
        let closed = false;
        t.mock.method(
            NativeCaptureStore.prototype,
            'read',
            async function* (this: NativeCaptureStore, id: string) {
                try {
                    for await (const e of original.call(this, id)) {
                        reading.open();
                        await release.promise;
                        yield e;
                    }
                } finally {
                    closed = true;
                }
            },
        );
        const attempt = await prepare(),
            writing = host.dispatch({ op: 'export-run', attempt });
        try {
            await reading.promise;
            assert.equal((await fs.readdir(dir)).filter((x) => x.endsWith('.tmp')).length, 1);
            const cancelling = host.dispatch({ op: 'export-cancel', attempt });
            let acknowledged = false;
            void cancelling.then(() => {
                acknowledged = true;
            });
            await new Promise<void>((r) => setImmediate(r));
            assert.equal(acknowledged, false);
            assert.equal(closed, false);
            release.open();
            assert.deepEqual(await cancelling, { ok: true, value: false });
            assert.equal(closed, true);
            assert.deepEqual(await writing, { ok: true, value: false });
            assert.equal(await fs.readFile(file, 'utf8'), 'old bytes');
            assert.equal((await fs.readdir(dir)).filter((x) => x.endsWith('.tmp')).length, 0);
            await repo.delete(cap.id);
        } finally {
            release.open();
            await writing;
        }
    },
);
test('old IDs and stale epochs cannot arm or cancel another save; finished files stay saved', async (t) => {
    const { file, host, prepare } = await fixture(t);
    const first = await prepare();
    assert.equal(
        (
            await host.dispatch({
                op: 'export-prepare',
                format: 'json',
                scope: {},
                destination: file,
            })
        ).ok,
        false,
    );
    await host.reset();
    assert.equal((await host.dispatch({ op: 'export-run', attempt: first })).ok, false);
    const second = await prepare();
    assert.notEqual(second, first);
    assert.deepEqual(await host.dispatch({ op: 'export-cancel', attempt: first }), {
        ok: true,
        value: null,
    });
    assert.deepEqual(await host.dispatch({ op: 'export-run', attempt: second }), {
        ok: true,
        value: true,
    });
    assert.deepEqual(await host.dispatch({ op: 'export-cancel', attempt: second }), {
        ok: true,
        value: null,
    });
    assert.equal((await host.dispatch({ op: 'export-run', attempt: second })).ok, false);
    const json = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(
        Buffer.from(json.captures[0].rawObservations[0].base64, 'base64').toString(),
        'identical raw bytes',
    );
});

import { physicalFS } from '../electron/physical-fs';
const gateModule = require('./fixtures/owned-results-export-gate.cjs');
for (const concurrentCancel of [false, true])
    test(
        'native Results preserves kernel ENOSPC' +
            (concurrentCancel ? ' during Cancel' : '') +
            ' then retries',
        { timeout: 10000 },
        async (t) => {
            const { dir, file, host, prepare } = await fixture(t);
            const owned = gateModule.attachHeldWriter(physicalFS, dir, { injectEnospc: true });
            const attempt = await prepare();
            const done = host.dispatch({ op: 'export-run', attempt });
            try {
                const until = Date.now() + 2000;
                do {
                    if (owned.state().entered) break;
                    await new Promise((r) => setTimeout(r, 10));
                } while (Date.now() < until);
                assert.equal(owned.state().entered, true);
                const cancel = concurrentCancel
                    ? host.dispatch({ op: 'export-cancel', attempt })
                    : undefined;
                await new Promise<void>((r) => setImmediate(r));
                owned.unblock();
                const result = await done;
                assert.equal(result.ok, false);
                if (!result.ok) assert.equal(result.error.code, 'quota');
                if (cancel) assert.deepEqual(await cancel, result);
                assert.equal(owned.failure(), 'ENOSPC');
                assert.equal(owned.state().joined, true);
                assert.equal(await fs.readFile(file, 'utf8'), 'old bytes');
                assert.equal(
                    (await fs.readdir(dir)).some((n) => n.startsWith('.diagnostic-hub-export-')),
                    false,
                );
            } finally {
                owned.restore();
                await done;
            }
            const retry = await prepare();
            assert.deepEqual(await host.dispatch({ op: 'export-run', attempt: retry }), {
                ok: true,
                value: true,
            });
            assert.equal(
                Buffer.from(
                    JSON.parse(await fs.readFile(file, 'utf8')).captures[0].rawObservations[0]
                        .base64,
                    'base64',
                ).toString(),
                'identical raw bytes',
            );
        },
    );

for (const fault of ['EINTR', 'EACCES', 'EACCES-with-cancel'] as const)
    test(
        'native Results reports the committed output truthfully after ' + fault,
        { timeout: 10000 },
        async (t) => {
            const { dir, file, host, prepare } = await fixture(t);
            await fs.unlink(file);
            const cleanupEntered = gate(),
                cleanupRelease = gate();
            const unlink = physicalFS.promises.unlink;
            let attempts = 0,
                name: string | undefined;
            const mock = t.mock.method(
                physicalFS.promises,
                'unlink',
                async (entry: Parameters<typeof unlink>[0]) => {
                    if (
                        typeof entry !== 'string' ||
                        path.dirname(entry) !== dir ||
                        !path.basename(entry).startsWith('.diagnostic-hub-export-')
                    )
                        return unlink(entry);
                    name = entry;
                    if (++attempts === 1) {
                        cleanupEntered.open();
                        await cleanupRelease.promise;
                    }
                    if (fault === 'EINTR' && attempts === 2) return unlink(entry);
                    throw Object.assign(new Error('injected cleanup failure'), {
                        code: fault === 'EINTR' ? 'EINTR' : 'EACCES',
                    });
                },
            );
            const attempt = await prepare();
            const pending = host.dispatch({ op: 'export-run', attempt });
            try {
                await Promise.race([
                    cleanupEntered.promise,
                    pending.then(() => assert.fail('publish did not reach temporary cleanup')),
                ]);
                const bytes = await fs.readFile(file);
                assert.equal(
                    Buffer.from(
                        JSON.parse(bytes.toString()).captures[0].rawObservations[0].base64,
                        'base64',
                    ).toString(),
                    'identical raw bytes',
                );
                const cancelling =
                    fault === 'EACCES-with-cancel'
                        ? host.dispatch({ op: 'export-cancel', attempt })
                        : undefined;
                cleanupRelease.open();
                const expected = {
                    ok: true,
                    value: fault === 'EINTR' ? true : 'saved-with-cleanup-warning',
                };
                assert.deepEqual(await pending, expected);
                if (cancelling) assert.deepEqual(await cancelling, expected);
                assert.deepEqual(await fs.readFile(file), bytes);
                assert.equal(attempts, fault === 'EINTR' ? 2 : 1);
                assert(name);
                if (fault === 'EINTR') await assert.rejects(fs.lstat(name), { code: 'ENOENT' });
                else assert.deepEqual(await fs.readFile(name), bytes);
            } finally {
                cleanupRelease.open();
                await pending;
                mock.mock.restore();
            }
        },
    );

test('empty native filtered export waits for trusted Save, then refuses without leaving a file', async (t) => {
    const entered = gate(),
        released = gate();
    const { dir, file, host, repo, cap } = await fixture(t, async (name) => {
        entered.open();
        await released.promise;
        return name;
    });
    await fs.unlink(file);
    const before = (await fs.readdir(dir)).sort();
    const armed = await host.dispatch({
        op: 'export-prepare',
        format: 'json',
        scope: { filter: { transport: 'serial', query: '__no_results_owned_fixture' } },
    });
    assert.ok(armed.ok && typeof armed.value === 'string');
    const pending = host.dispatch({ op: 'export-run', attempt: armed.value });
    try {
        await Promise.race([
            entered.promise,
            pending.then(() =>
                assert.fail('no-matches check did not reach the trusted Save selector'),
            ),
        ]);
        assert.deepEqual((await fs.readdir(dir)).sort(), before);
        released.open();
        const result = await pending;
        assert.equal(result.ok, false);
        if (!result.ok)
            assert.deepEqual(result.error, {
                code: 'invalid',
                message: 'No stored captures match this export.',
            });
        assert.deepEqual((await fs.readdir(dir)).sort(), before);
        const retained = await repo.page(0, 20);
        assert.deepEqual(
            retained.records.map((r) => r.id),
            [cap.id],
        );
    } finally {
        released.open();
        await pending;
    }
});
