/** Harness for a separately compiled desktop diagnostic entry. Do not add this to stock main. */
import assert from 'node:assert/strict';
import { realpathSync, statSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { NativeCaptureHost } from '../../electron/capture-host';
import { CaptureWriter } from '../../shared/capture-writer';

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => { resolve = done; });
    return { promise, resolve };
}

export function createMainQuitFixture(profile: string) {
    if (process.platform !== 'darwin' || process.arch !== 'arm64' ||
        process.versions.electron !== '44.5.1')
        throw Error('HUB_DIAGNOSTIC_WRONG_PLATFORM');
    const runner = realpathSync(process.env.RUNNER_TEMP ?? '');
    const root = realpathSync(process.env.HUB_PRIVATE_MAIN_QUIT_SMOKE ?? '');
    const owned = statSync(root);
    if (
        path.dirname(root) !== runner ||
        !/^\.hub-main-quit-[A-Za-z0-9]+$/.test(path.basename(root)) ||
        owned.uid !== process.getuid?.() || (owned.mode & 0o777) !== 0o700 ||
        realpathSync(profile) !== path.join(root, 'profile')
    ) throw Error('HUB_DIAGNOSTIC_PROFILE_NOT_ISOLATED');
    const entered = deferred(), proceed = deferred(), target = path.join(root, 'original.json');
    let selected = false;
    return {
        entered: entered.promise,
        async seed(host: NativeCaptureHost) {
            await writeFile(target, 'original', { flag: 'wx', mode: 0o600 });
            const store = (host as unknown as { store: Parameters<typeof CaptureWriter.begin>[0] }).store;
            const stamp = '2026-12-22T00:00:00.000Z';
            const writer = await CaptureWriter.begin(store, {
                transport: 'serial', receiveTimeSource: 'local-client', runId: 'fixture', stepId: 'one',
                name: 'Synthetic result', command: 'fixture', startedAt: stamp,
            });
            await writer.append(Buffer.from('fixture bytes'), stamp, 'serial');
            return (await writer.finish('prompt-observed')).id;
        },
        async destination() {
            if (selected) throw Error('HUB_DIAGNOSTIC_DUPLICATE_DESTINATION');
            selected = true;
            entered.resolve();
            await proceed.promise;
            return target;
        },
        releaseDestination() {
            if (!selected) throw Error('HUB_DIAGNOSTIC_DESTINATION_NOT_REACHED');
            proceed.resolve();
        },
        async assertOriginal() {
            assert.equal(await readFile(target, 'utf8'), 'original');
        },
    };
}
