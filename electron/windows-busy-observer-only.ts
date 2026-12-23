import type { App } from 'electron';
import path from 'node:path';
import { physicalFS } from './physical-fs';
import { assertPlainAncestors } from './setup-paths';
import { diagnosticWin32BusyControls } from './windows-diagnostic-identity';

declare const HUB_DIAGNOSTIC_IDENTITY_SHA: string | undefined;
declare const HUB_DIAGNOSTIC_NATIVE_BUSY_ONLY: boolean | undefined;

export const busyObserverArg = '--diagnostic-hub-setup-busy-observer';
const positiveMarker = 'HUB_PACKAGED_WIN32_BUSY_OBSERVER positive=owned negative=unseen releaseAcceptance=false';
const failureMarker = 'HUB_PACKAGED_WIN32_BUSY_OBSERVER_REFUSED releaseAcceptance=false';

async function writeMarker(line: string) {
    await new Promise<void>((resolve, reject) => {
        process.stdout.write(line + '\n', 'ascii', (error) => error ? reject(error) : resolve());
    });
}

export async function observePackagedWin32BusyOnly(app: App) {
    const root = app.commandLine.getSwitchValue('user-data-dir');
    let outcome = false;
    try {
        if (typeof HUB_DIAGNOSTIC_NATIVE_BUSY_ONLY !== 'boolean' ||
            HUB_DIAGNOSTIC_NATIVE_BUSY_ONLY !== true ||
            typeof HUB_DIAGNOSTIC_IDENTITY_SHA !== 'string' ||
            !/^[0-9a-f]{64}$/.test(HUB_DIAGNOSTIC_IDENTITY_SHA) ||
            process.platform !== 'win32' || process.arch !== 'x64' || !app.isPackaged ||
            !path.win32.isAbsolute(root) || path.win32.normalize(root) !== root ||
            path.win32.basename(root) !== 'hub-busy-worker-profile' ||
            root.length > 200 || app.commandLine.hasSwitch('no-sandbox'))
            throw Error('Native busy observer not admitted.');
        const negative = path.win32.join(root, 'Diagnostic Hub.exe');
        const check = async () => {
            const stat = await physicalFS.promises.lstat(root);
            if (!stat.isDirectory() || stat.isSymbolicLink() ||
                physicalFS.realpathSync.native(root).toLowerCase() !== root.toLowerCase())
                throw Error('Native busy observer not admitted.');
            await assertPlainAncestors(negative);
            try {
                await physicalFS.promises.lstat(negative);
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
                throw error;
            }
            throw Error('Negative control must be unoccupied.');
        };
        await check();
        await app.whenReady();
        await diagnosticWin32BusyControls(HUB_DIAGNOSTIC_IDENTITY_SHA, negative, () => {});
        await check();
        outcome = true;
    } catch {
        // Actual bytes, paths, private processes and error objects never print.
    }
    try {
        await writeMarker(outcome ? positiveMarker : failureMarker);
    } finally {
        if (!outcome) process.exitCode = 1;
    }
}
