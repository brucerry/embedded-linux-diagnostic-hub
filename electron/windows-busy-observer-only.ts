import type { App } from 'electron';
import path from 'node:path';
import { physicalFS } from './physical-fs';
import { assertPlainAncestors } from './setup-paths';
import { diagnosticWin32BusyControls } from './windows-diagnostic-identity';

declare const HUB_DIAGNOSTIC_IDENTITY_SHA: string | undefined;
declare const HUB_DIAGNOSTIC_NATIVE_BUSY_ONLY: boolean | undefined;

export const busyObserverArg = '--diagnostic-hub-setup-busy-observer';
const witnessLeaf = 'hub-native-busy-witness.json';
const hex = /^[0-9a-f]{64}$/;

function exactSwitch(app: App, flag: string) {
    const value = app.commandLine.getSwitchValue(flag);
    const matching = process.argv.filter((arg) => arg === '--' + flag || arg.startsWith('--' + flag + '='));
    if (!hex.test(value) || matching.length !== 1 || matching[0] !== '--' + flag + '=' + value)
        throw Error('Native busy observer not admitted.');
    return value;
}

export async function observePackagedWin32BusyOnly(app: App) {
    const root = app.commandLine.getSwitchValue('user-data-dir');
    try {
        if (typeof HUB_DIAGNOSTIC_NATIVE_BUSY_ONLY !== 'boolean' ||
            HUB_DIAGNOSTIC_NATIVE_BUSY_ONLY !== true ||
            typeof HUB_DIAGNOSTIC_IDENTITY_SHA !== 'string' ||
            !/^[0-9a-f]{64}$/.test(HUB_DIAGNOSTIC_IDENTITY_SHA) ||
            process.platform !== 'win32' || process.arch !== 'x64' || !app.isPackaged ||
            process.versions.electron !== '44.5.1' ||
            !path.win32.isAbsolute(root) || path.win32.normalize(root) !== root ||
            path.win32.basename(root) !== 'hub-busy-worker-profile' ||
            root.length > 200 || app.commandLine.hasSwitch('no-sandbox'))
            throw Error('Native busy observer not admitted.');
        const nonce = exactSwitch(app, 'hub-busy-witness-nonce');
        const manifest = exactSwitch(app, 'hub-busy-witness-manifest');
        const target = path.win32.join(root, witnessLeaf);
        const negative = path.win32.join(root, 'Diagnostic Hub.exe');
        const pre = await physicalFS.promises.lstat(root, { bigint:true });
        if (!pre.isDirectory() || pre.isSymbolicLink() || pre.ino === 0n)
            throw Error('Native busy observer not admitted.');
        const check = async () => {
            const stat = await physicalFS.promises.lstat(root, { bigint:true });
            if (!stat.isDirectory() || stat.isSymbolicLink() || stat.dev !== pre.dev || stat.ino !== pre.ino ||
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
        const result = await diagnosticWin32BusyControls(HUB_DIAGNOSTIC_IDENTITY_SHA, negative, () => {});
        if (result.positiveObserved !== true || result.negativeUnseen !== true ||
            result.releaseAcceptance !== false || !Number.isInteger(process.pid) ||
            process.pid < 1 || process.pid > 0x7fffffff)
            throw Error('Native busy observer not admitted.');
        await check();
        const bytes = Buffer.from(JSON.stringify({ schemaVersion:1, nonce, manifest, workerPid:process.pid,
            positiveObserved:true, negativeUnseen:true, releaseAcceptance:false }) + '\n', 'ascii');
        const witness = await physicalFS.promises.open(target, 'wx', 0o600);
        const sameNamed = async (descriptor: Awaited<ReturnType<typeof preStat>>) => {
            const named = await physicalFS.promises.lstat(target, { bigint:true });
            if (!named.isFile() || named.isSymbolicLink() ||
                physicalFS.realpathSync.native(target).toLowerCase() !== target.toLowerCase())
                throw Error('Native busy observer not admitted.');
            for (const field of ['dev','ino','mode','nlink','size','mtimeNs','ctimeNs'] as const)
                if (named[field] !== descriptor[field]) throw Error('Native busy observer not admitted.');
        };
        const preStat = () => witness.stat({ bigint:true });
        const identityFields = ['dev','ino','mode','nlink'] as const;
        const stableFields = [...identityFields, 'size', 'mtimeNs', 'ctimeNs'] as const;
        let sealed: Awaited<ReturnType<typeof preStat>>;
        try {
            const created = await preStat();
            if (!created.isFile() || created.nlink !== 1n || created.ino === 0n ||
                created.dev !== pre.dev || created.size !== 0n)
                throw Error('Native busy observer not admitted.');
            await sameNamed(created);
            await witness.writeFile(bytes);
            await witness.sync();
            sealed = await preStat();
            if (!sealed.isFile() || sealed.size !== BigInt(bytes.length) ||
                identityFields.some((field) => sealed[field] !== created[field]))
                throw Error('Native busy observer not admitted.');
            await sameNamed(sealed);
            const stable = await preStat();
            if (!stable.isFile() || stableFields.some((field) => sealed[field] !== stable[field]))
                throw Error('Native busy observer not admitted.');
        } finally {
            await witness.close();
        }
        await sameNamed(sealed);
        await check();
    } catch {
        // All native process/fixture and output details stay private.
        process.exitCode = 1;
    }
}
