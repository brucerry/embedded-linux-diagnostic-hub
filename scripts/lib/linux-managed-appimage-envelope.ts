import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { physicalFS } from '../../electron/physical-fs.ts';
import { SETUP_PAYLOAD } from '../../electron/installation-maintenance.ts';
import { copyOwnedFile, assertPlainAncestors, writeOwnedFile } from '../../electron/setup-paths.ts';
import { LINUX_MANAGED_APPIMAGE_LAUNCHER } from '../../electron/linux-setup-ui.ts';
import { validateLinuxPayloadManifest } from '../../electron/linux-transaction-model.ts';
import type { InstallationManifest } from '../../shared/installation.ts';
import { observeLinuxAppImagePayload } from './linux-appimage-payload.mjs';
import { LINUX_ASSET } from './release-assets.mjs';

const fs = physicalFS.promises;
const launcherMember = 'app/resources/linux-managed-appimage-launcher.sh';
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export function selectLinuxManagedAppImage(
    release: unknown,
    build: unknown,
    version: string,
    commit: string,
) {
    const listing = release as {
        assets: Array<{ name: string; size: number; browser_download_url: string }>;
    };
    const metadata = build as { assets: Record<string, string> };
    assert.ok(Array.isArray(listing?.assets) && listing.assets.length <= 64);
    const matches = listing.assets.filter((asset) => asset?.name === LINUX_ASSET);
    assert.equal(matches.length, 1, 'Require one AppImage in the selected Linux release.');
    const [asset] = matches;
    assert.equal(
        asset.browser_download_url,
        `https://github.com/brucerry/embedded-linux-diagnostic-hub/releases/download/v${version}/${LINUX_ASSET}`,
    );
    assert.ok(Number.isSafeInteger(asset.size) && asset.size >= 64 && asset.size <= 2 * 1024 ** 3);
    const sha256 = metadata?.assets?.[LINUX_ASSET];
    assert.match(sha256, /^[a-f0-9]{64}$/);
    return { bytes: asset.size, sha256, version, sourceCommit: commit };
}

/** The donor archive has already been verified and prepared by the ordinary Linux bootstrap. */
export async function prepareLinuxManagedAppImagePayload(
    sourceImage: string,
    selected: ReturnType<typeof selectLinuxManagedAppImage>,
    donorRoot: string,
    donorManifest: InstallationManifest,
) {
    assert.equal(donorManifest.layout, 'linux-folder');
    assert.equal(donorManifest.sourceCommit, selected.sourceCommit);
    assert.equal(donorManifest.version, selected.version);
    const launcherEntry = donorManifest.files.find((file) => file.path === launcherMember);
    assert.ok(
        launcherEntry?.kind === 'file' && launcherEntry.bytes > 0 && launcherEntry.bytes <= 16384,
    );
    const launcherPath = path.join(donorRoot, launcherMember);
    const launcherFile = await fs.open(
        launcherPath,
        physicalFS.constants.O_RDONLY |
            physicalFS.constants.O_NOFOLLOW |
            physicalFS.constants.O_NONBLOCK,
    );
    let launcher: Buffer;
    try {
        const stat = await launcherFile.stat();
        assert.ok(stat.isFile() && stat.nlink === 1 && stat.size === launcherEntry.bytes);
        launcher = Buffer.alloc(launcherEntry.bytes);
        assert.equal(
            (await launcherFile.read(launcher, 0, launcher.length, 0)).bytesRead,
            launcher.length,
        );
        assert.equal(hash(launcher), launcherEntry.sha256);
    } finally {
        await launcherFile.close();
    }
    await observeLinuxAppImagePayload(sourceImage, selected);
    const root = path.join(donorRoot, 'managed-appimage');
    await assertPlainAncestors(root);
    await fs.mkdir(root, { mode: 0o700 });
    const installedImage = path.join(root, LINUX_ASSET);
    await copyOwnedFile(sourceImage, installedImage);
    const observed = await observeLinuxAppImagePayload(installedImage, selected);
    const imageFile = await fs.open(
        installedImage,
        physicalFS.constants.O_RDONLY |
            physicalFS.constants.O_NOFOLLOW |
            physicalFS.constants.O_NONBLOCK,
    );
    try {
        const stat = await imageFile.stat();
        assert.ok(stat.isFile() && stat.nlink === 1 && stat.size === selected.bytes);
        assert.equal(await fs.realpath(`/proc/self/fd/${imageFile.fd}`), installedImage);
        await imageFile.chmod(0o700);
    } finally {
        await imageFile.close();
    }
    const manifest = validateLinuxPayloadManifest({
        ...observed,
        files: [
            ...observed.files,
            {
                kind: 'file',
                path: LINUX_MANAGED_APPIMAGE_LAUNCHER,
                bytes: launcher.length,
                sha256: launcherEntry.sha256,
            },
        ],
    });
    await writeOwnedFile(path.join(root, LINUX_MANAGED_APPIMAGE_LAUNCHER), launcher, {
        mode: 0o700,
    });
    await writeOwnedFile(path.join(root, SETUP_PAYLOAD), JSON.stringify(manifest) + '\n');
}
