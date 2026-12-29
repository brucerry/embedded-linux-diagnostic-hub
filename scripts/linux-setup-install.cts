/** Explicit packaged permanent-folder entry. The portable and review-only entries are unchanged. */
import path from 'node:path';
import { linuxReviewSourceRoot } from '../electron/linux-setup-review';
import {
    linuxPermanentArguments,
    runLinuxPermanentSetup,
    linuxPermanentSetupDiagnostics,
} from '../electron/linux-permanent-setup';
import { linuxTerminalPrompt } from '../electron/linux-setup-prompts';
import { isUnmanagedPortableUpdate } from '../electron/linux-portable-update-refusal';
import { maintenancePaths, SETUP_OWNER } from '../electron/installation-maintenance';
import { INSTALLATION_MANIFEST, INSTALLATION_RECORD } from '../shared/installation';
import { acquireLinuxManagedAppImageReservation } from '../electron/linux-managed-appimage-reservation.ts';

export async function linuxSetupInstallEntry(args: string[]) {
    process.stdout.on('error', () => {});
    process.stderr.on('error', () => {});
    const choices = linuxPermanentArguments(args);
    if (
        process.platform !== 'linux' ||
        process.arch !== 'x64' ||
        !process.versions.electron ||
        process.env.ELECTRON_RUN_AS_NODE !== '1' ||
        !process.getuid ||
        !process.geteuid
    )
        throw Error('LINUX_PERMANENT_RUNTIME');
    const sourceRoot = linuxReviewSourceRoot(process.execPath);
    if (process.argv[1] !== path.posix.join(sourceRoot, 'app/resources/linux-setup-install.cjs'))
        throw Error('LINUX_PERMANENT_ENTRY');
    const home = process.env.HOME ?? '';
    const uid = process.getuid();
    if (
        uid === process.geteuid() &&
        (await isUnmanagedPortableUpdate(
            choices.operation,
            home,
            choices.root,
            uid,
            [INSTALLATION_RECORD, INSTALLATION_MANIFEST, SETUP_OWNER],
            maintenancePaths(choices.root).work,
        ))
    ) {
        process.stderr.write(
            'Linux setup cannot update this portable folder in place. Keep it and select a separate location for a fresh installation. Nothing was changed.\n',
        );
        return 78;
    }
    const terminal = linuxTerminalPrompt();
    const desktop = Object.fromEntries(
        ['DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR', 'WAYLAND_DISPLAY']
            .filter((key) => Boolean(process.env[key]))
            .map((key) => [key, process.env[key]!]),
    );
    if (
        choices.managedAppImage &&
        (!home.startsWith('/') ||
            path.posix.normalize(home) !== home ||
            !choices.root.startsWith(home + '/') ||
            path.posix.normalize(choices.root) !== choices.root)
    )
        throw Error('LINUX_MANAGED_APPIMAGE_ROOT');
    const lease = choices.managedAppImage
        ? acquireLinuxManagedAppImageReservation(choices.root)
        : undefined;
    if (lease === null) {
        process.stdout.write(
            'Linux setup refused this operation. Close the managed AppImage and retry.\n',
        );
        return 78;
    }
    const result = await runLinuxPermanentSetup(
        {
            platform: 'linux',
            arch: 'x64',
            uid: process.getuid(),
            euid: process.geteuid(),
            home,
            appData: process.env.XDG_CONFIG_HOME || path.posix.join(home, '.config'),
            sourceRoot,
            version: choices.version,
            ...(choices.managedAppImage ? { managedAppImage: true } : {}),
        },
        choices,
        process.env.XDG_DATA_HOME || path.posix.join(home, '.local/share'),
        {
            terminal,
            gui: { review: async () => ({ status: 'unavailable' }), hasPending: () => false },
            now: () => performance.now(),
        },
        desktop,
        undefined,
        lease?.assertHeld,
    );
    const custody = linuxPermanentSetupDiagnostics(result.owner);
    let leaseReleaseFailed = false;
    if (lease && custody.phase !== 'retained-unknown' && !terminal.hasPending()) {
        try {
            lease.release();
        } catch {
            leaseReleaseFailed = true;
        }
    }
    if (custody.phase === 'retained-unknown' || terminal.hasPending() || leaseReleaseFailed) {
        // Keep custody before any best-effort diagnostic can throw. Logging never authorizes exit.
        setInterval(() => {}, 60000);
        try {
            if (process.env.DIAGNOSTIC_HUB_CI_SETUP_CUSTODY === '1' && custody.uninstall) {
                const { code, pending, reservation } = custody.uninstall;
                const backendCode = (custody.uninstall.backend as { code?: string })?.code;
                const boundedCode =
                    backendCode && /^NATIVE_[A-Z0-9_]{1,64}$/.test(backendCode)
                        ? backendCode
                        : 'UNKNOWN';
                const stage =
                    pending && /^[a-z-]{1,32}$/.test(pending)
                        ? pending.toUpperCase().replaceAll('-', '_')
                        : 'NONE';
                process.stderr.write(
                    `HUB_CI_SETUP_REFUSAL=uninstall:${code ?? boundedCode}:${stage}_${reservation.toUpperCase()}\n`,
                );
            }
            process.stdout.write(
                'Linux setup stopped with retained unresolved ownership. Preserve this process and its artifacts.\n',
            );
        } catch {
            // Preserve the existing operation failure and unresolved owners.
        }
        return new Promise<never>(() => {});
    }
    if (custody.phase === 'refused') {
        process.stdout.write('Linux setup refused this operation. No completion is claimed.\n');
        return 78;
    }
    process.stdout.write(
        result.status === 'cancelled'
            ? 'Linux setup cancelled before changes.\n'
            : result.status === 'initial-finalized'
              ? 'Linux initial installation boot confirmed. Original transaction records and profile are retained.\n'
              : result.status === 'previous-generation-finalized'
                ? 'Linux update boot confirmed and its previous application payload removed. Settings, reports and original recovery records are retained.\n'
                : result.status === 'previous-generation-seal-recovered'
                  ? 'Linux interrupted update confirmation completed. No application launch or new boot confirmation was performed. Settings, reports and original recovery records are retained.\n'
                  : result.status === 'previous-generation-already-finalized'
                    ? 'Linux previous application payload already removed; no new app launch or boot confirmation was performed. Original recovery records and profile are retained.\n'
                    : result.status === 'initial-already-completed'
                      ? 'Linux initial transaction already completed; no new app launch or boot confirmation was performed.\n'
                      : result.status === 'current-payload-removed'
                        ? choices.menu
                            ? 'Linux current payload and reviewed menu shortcut removed. Settings, reports and original transaction records are retained.\n'
                            : 'Linux current no-menu payload removed. Settings, reports, original transaction records and any completed Finalize ledger are retained.\n'
                        : 'Linux setup operation completed; previous transaction artifacts remain retained.\n',
    );
    return result.status === 'cancelled' ? 1 : 0;
}
if (typeof require !== 'undefined' && require.main === module) {
    void linuxSetupInstallEntry(process.argv.slice(2))
        .then((code) => {
            process.exitCode = code;
        })
        .catch(() => {
            process.stderr.on('error', () => {});
            process.stderr.write('Linux permanent setup entry unavailable.\n');
            process.exitCode = 78;
        });
}
