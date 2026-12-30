import assert from 'node:assert/strict';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { createMacNativeEffects } from '../../candidate/scripts/lib/macos-native-adapter.mjs';

const faultName = 'activation-return-failure';
const launchChoice = [
    '#!/bin/bash',
    'set -eu',
    '/bin/cat >/dev/null',
    'if [ "${HUB_NATIVE_FAULT:-}" = activation-return-failure ]; then',
    '    printf "open\\n"',
    'else',
    '    printf "install\\n"',
    'fi',
    '',
].join('\n');
const launchRefusal = [
    '#!/bin/bash',
    'set -eu',
    'if [ "${HUB_NATIVE_FAULT:-}" != activation-return-failure ]; then exec /usr/bin/open "$@"; fi',
    '[ "$#" -eq 3 ] && [ "$1" = -n ] && [ "$2" = -a ] && [ "$3" = "$HUB_NATIVE_TARGET" ] || exit 71',
    'pending="$HUB_NATIVE_APPS/.DiagnosticHub-activation-v1/pending"',
    '[ -f "$pending" ] && [ -O "$pending" ] && [ ! -L "$pending" ] || exit 72',
    'active="$(/usr/bin/stat -f "%d:%i" "$HUB_NATIVE_TARGET")"',
    '[ "$active" != "$HUB_DIAGNOSTIC_PRIOR_ID" ] || exit 73',
    'umask 077',
    '(set -C; printf "%s\\n" "$active" > "$HUB_DIAGNOSTIC_OPEN_MARKER")',
    '(set -C; printf "activation-return-failure\\n" > "$HUB_NATIVE_FAULT_MARKER")',
    'exit 70',
    '',
].join('\n');

async function identity(target) {
    assert.equal(await realpath(target), target);
    const stat = await lstat(target, { bigint: true });
    assert.ok(stat.isDirectory());
    return stat.dev + ':' + stat.ino;
}

export async function createAtomicActivationEffects(admitted, io, options, record) {
    const binaryDirectory = path.join(io.state.root, 'bin');
    return createMacNativeEffects(
        admitted,
        {
            ...io,
            publish(file, bytes, cap, mode, evidence) {
                if (file === path.join(binaryDirectory, 'osascript')) {
                    assert.equal(bytes.toString(), '#!/bin/bash\ncat >/dev/null\nprintf "install\\n"\n');
                    io.publish(file, Buffer.from(launchChoice), cap, mode, evidence);
                    io.publish(path.join(binaryDirectory, 'open'), Buffer.from(launchRefusal), 65536, 0o700);
                    return;
                }
                return io.publish(file, bytes, cap, mode, evidence);
            },
            async child(executable, args, env, cwd) {
                if (env?.HUB_NATIVE_FAULT !== faultName) return io.child(executable, args, env, cwd);
                const apps = path.join(io.state.root, 'interrupted-recovery', 'Applications');
                const target = path.join(apps, 'Diagnostic Hub.app');
                const pending = path.join(apps, '.DiagnosticHub-activation-v1', 'pending');
                const marker = path.join(io.state.root, 'interrupted-recovery', 'evidence', 'native-open-entered');
                assert.equal(env.HUB_NATIVE_APPS, apps);
                assert.equal(env.HUB_NATIVE_TARGET, target);
                assert.deepEqual(args, [
                    path.join(binaryDirectory, 'download-run-macos.sh'),
                    '--version', 'v' + admitted.packages.current.version, '--directory', apps, '--no-launch',
                ]);
                assert.equal(executable, '/bin/bash');
                assert.ok(io.absent(pending) && io.absent(marker));
                const prior = await identity(target);
                const launchArgs = args.slice(0, -1);
                const result = await io.child(executable, launchArgs, {
                    ...env,
                    HUB_DIAGNOSTIC_PRIOR_ID: prior,
                    HUB_DIAGNOSTIC_OPEN_MARKER: marker,
                }, cwd);
                assert.deepEqual(result.command, [executable, ...launchArgs]);
                assert.ok(result.exitObserved && result.exitCode > 0 && result.signal === null);
                const proposed = io.read(marker, 128).toString().trim();
                assert.match(proposed, /^\d+:\d+$/);
                assert.notEqual(proposed, prior);
                const restored = await identity(target);
                assert.equal(restored, prior);
                assert.ok(io.absent(pending));
                record({
                    kind: 'macos-native-activation-launch-refusal-observation',
                    installedBefore: prior,
                    activeAtLaunch: proposed,
                    installedAfter: restored,
                    pendingRecordClosed: true,
                    normalHelperExitCode: result.exitCode,
                    releaseAcceptance: false,
                });
                return result;
            },
        },
        options,
    );
}
