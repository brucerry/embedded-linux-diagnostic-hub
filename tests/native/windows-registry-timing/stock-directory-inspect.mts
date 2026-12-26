// Dormant frozen-product stock directory inspection only: no descriptor write,
// installer compiler, setup worker, product runtime or external process.
const STOCK_DIRECTORY_INSPECT_APPROVED = false;
type Selection = Readonly<{ workspace: string; sourceCommit: string; sourceTree: string; version: '0.6.0' }>;
function selectedStockDirectory(): Selection | undefined {
    return undefined; // DORMANT, exact reviewed same-job selection only.
}
async function main() {
    const selected = selectedStockDirectory();
    if (!STOCK_DIRECTORY_INSPECT_APPROVED || selected === undefined) {
        process.stdout.write('HUB_STOCK_DIRECTORY_INSPECT_DORMANT');
        process.exitCode = 1;
        return;
    }
    const { default: assert } = await import('node:assert/strict');
    const { default: path } = await import('node:path');
    const { readFile, lstat, realpath, readdir } = await import('node:fs/promises');
    const { createHash } = await import('node:crypto');
    const { assertWindowsSetupOutput, inventoryWindowsSetupInput, revalidateWindowsSetupInput } = await import('../../../scripts/lib/windows-setup-input.mjs');
    const { extractFile } = await import('@electron/asar');
    const { verifyDesktopPackageBundles } = await import('../../../scripts/lib/desktop-package-bundles.mjs');
    const { validateWindowsPayloadPackage, windowsSetupInfoName } = await import('../../../scripts/lib/windows-setup-release.mjs');
    const { validateInstallationManifest, INSTALLATION_PRODUCT, INSTALLATION_RECORD, INSTALLATION_MANIFEST, MAX_INSTALLATION_MANIFEST_BYTES } = await import('../../../shared/installation');
    const { SETUP_PAYLOAD, SETUP_OWNER, SETUP_UNINSTALLER } = await import('../../../electron/installation-maintenance');
    assert.equal(process.argv.length, 2);
    assert.equal(process.platform, 'win32');
    assert.equal(process.arch, 'x64');
    assert.equal(process.versions.electron, undefined);
    assert.equal(process.version, 'v24.22.0');
    assert.equal(selected.version, '0.6.0');
    assert.match(selected.sourceCommit, /^[a-f0-9]{40}$/);
    assert.match(selected.sourceTree, /^[a-f0-9]{40}$/);
    assert.equal(path.resolve(process.cwd()), selected.workspace);
    assert.equal(await realpath(selected.workspace), selected.workspace);
    const root = await realpath('release/win-unpacked');
    const output = path.resolve('release/Diagnostic-Hub-Windows-x64-Setup.exe');
    assert.equal(root, path.join(selected.workspace, 'release', 'win-unpacked'));
    assertWindowsSetupOutput(root, output);
    const setupDescriptor = path.join(path.dirname(output), windowsSetupInfoName(path.basename(output)));
    const presentationInclude = path.join(path.dirname(output), 'setup-action-presentation.nsh');
    const forbidden = [
        output, output + '.sha256', setupDescriptor, presentationInclude,
        path.join(root, SETUP_PAYLOAD),
        path.join(selected.workspace, 'electron', 'registry-timing-private.ts'),
        path.join(selected.workspace, 'electron-builder.env'),
    ];
    const requireAbsent = async () => {
        for (const file of forbidden) {
            try {
                await lstat(file);
                throw Error('stock-directory-inspect-refused');
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            }
        }
        // This is a directory-only diagnostic, not a setup or portable EXE.
        // The stock output may contain ordinary builder metadata alongside it.
        const release = await readdir(path.dirname(output));
        assert.ok(release.includes('win-unpacked'));
        assert.ok(!release.some(name => /\.exe$/i.test(name)));
    };
    await requireAbsent();
    const { version } = JSON.parse(await readFile('package.json', 'utf8'));
    assert.equal(version, selected.version);
    const reservedNames = [SETUP_PAYLOAD, INSTALLATION_RECORD, INSTALLATION_MANIFEST, SETUP_OWNER, SETUP_UNINSTALLER];
    // Retain exact stock physical inventory predicates, including the existing
    // safe-integer directory identity requirement. A failure is not waived.
    const initialInventory = await inventoryWindowsSetupInput(root, { reservedNames });
    const { files, bytes } = initialInventory;
    validateWindowsPayloadPackage(extractFile(path.join(root, 'resources', 'app.asar'), 'package.json'), version);
    await verifyDesktopPackageBundles({
        readBuild: (file) => readFile(file),
        readPackaged: (file) => extractFile(path.join(root, 'resources', 'app.asar'), file),
    });
    // Validate the stock manifest shape in memory only. This is not a written
    // payload descriptor and cannot qualify the prepared setup package.
    const manifest = validateInstallationManifest({
        schemaVersion: 1,
        product: INSTALLATION_PRODUCT,
        layout: 'windows-nsis',
        platform: 'win32',
        arch: 'x64',
        version,
        sourceCommit: selected.sourceCommit,
        entryPoint: 'Diagnostic Hub.exe',
        files,
    });
    const canonical = Buffer.from(JSON.stringify(manifest, null, 2), 'utf8');
    assert.ok(canonical.length > 0 && canonical.length <= MAX_INSTALLATION_MANIFEST_BYTES);
    await revalidateWindowsSetupInput(root, initialInventory, { reservedNames });
    await requireAbsent();
    process.stdout.write(JSON.stringify({
        schema: 'hub-stock-directory-inspection-v1',
        sourceCommit: selected.sourceCommit,
        sourceTree: selected.sourceTree,
        version,
        payloadFiles: files.length,
        payloadBytes: bytes,
        inMemoryManifestBytes: canonical.length,
        inMemoryManifestSHA256: createHash('sha256').update(canonical).digest('hex'),
        stockBundlesMatch: true,
        descriptorWritten: false,
        installerBuilt: false,
        workerStarted: false,
        runtimeExecuted: false,
        releaseAcceptance: false,
    }));
}
void main().catch(() => {
    process.stdout.write('HUB_STOCK_DIRECTORY_INSPECT_REFUSED');
    process.exitCode = 1;
});
