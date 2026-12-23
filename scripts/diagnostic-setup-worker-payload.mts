import {
    assertWindowsSetupOutput,
    inventoryWindowsSetupInput,
    writeSetupPayloadDescriptor,
    revalidateWindowsSetupInput,
} from './lib/windows-setup-input.mjs';
import { extractFile } from '@electron/asar';
import { verifyDesktopPackageBundles } from './lib/desktop-package-bundles.mjs';
import {
    writeWindowsSetupInfo,
    windowsSetupInfoName,
    validateWindowsPayloadPackage,
} from './lib/windows-setup-release.mjs';
import { renderSetupPresentationNSIS } from '../shared/setup-presentation';
import { readFile, writeFile, lstat, realpath, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import {
    validateInstallationManifest,
    INSTALLATION_PRODUCT,
    INSTALLATION_RECORD,
    INSTALLATION_MANIFEST,
} from '../shared/installation';
import {
    SETUP_PAYLOAD,
    SETUP_OWNER,
    SETUP_UNINSTALLER,
} from '../electron/installation-maintenance';

const require = createRequire(import.meta.url);
const tooling = require('app-builder-lib/out/toolsets/windows') as {
    getMakeNsisPath(version?: string): Promise<{ path: string; env?: Record<string, string> }>;
};
const [
    input = 'release/win-unpacked',
    destination = 'release/Diagnostic-Hub-Windows-x64-Setup.exe',
] = process.argv.slice(2);
const root = await realpath(input),
    output = path.resolve(destination);
if (process.platform !== 'win32')
    throw Error('Build and qualify the Windows setup on native Windows.');
assertWindowsSetupOutput(root, output);
const setupDescriptor = path.join(
    path.dirname(output),
    windowsSetupInfoName(path.basename(output)),
);
for (const artifact of [output, output + '.sha256', setupDescriptor]) {
    try {
        await lstat(artifact);
        throw Error('Setup output or sidecar already exists; preserve it and choose fresh output.');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
}
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const reservedNames = [
    SETUP_PAYLOAD,
    INSTALLATION_RECORD,
    INSTALLATION_MANIFEST,
    SETUP_OWNER,
    SETUP_UNINSTALLER,
];
const initialInventory = await inventoryWindowsSetupInput(root, { reservedNames });
const { files, bytes } = initialInventory;
// Inspect the packaged app itself before writing labels or invoking the compiler.
// This detects stale/wrong product/version; it does not authenticate build/source provenance.
validateWindowsPayloadPackage(
    extractFile(path.join(root, 'resources', 'app.asar'), 'package.json'),
    version,
);
await verifyDesktopPackageBundles({
    readBuild: (file) => readFile(file),
    readPackaged: (file) => extractFile(path.join(root, 'resources', 'app.asar'), file),
});

const manifest = validateInstallationManifest({
    schemaVersion: 1,
    product: INSTALLATION_PRODUCT,
    layout: 'windows-nsis',
    platform: 'win32',
    arch: 'x64',
    version,
    sourceCommit,
    entryPoint: 'Diagnostic Hub.exe',
    files,
});
const payloadDescriptor = JSON.stringify(manifest, null, 2);
const ownDescriptor = await writeSetupPayloadDescriptor(root, SETUP_PAYLOAD, payloadDescriptor);
await revalidateWindowsSetupInput(root, initialInventory, { reservedNames, ownDescriptor });
console.log('HUB_SETUP_WORKER_PAYLOAD=descriptor-only');
