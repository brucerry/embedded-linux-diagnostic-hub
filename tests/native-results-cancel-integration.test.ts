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
