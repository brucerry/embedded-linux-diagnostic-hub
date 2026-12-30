import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
    access,
    lstat,
    mkdir,
    mkdtemp,
    readFile,
    realpath,
    rm,
    symlink,
    writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';

const bash =
    process.platform === 'win32'
        ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git/bin/bash.exe')
        : '/bin/bash';
const available = spawnSync(bash, ['--version'], { windowsHide: true }).status === 0;
const shellPath = (value: string) =>
    process.platform === 'win32'
        ? value.replace(/^[A-Za-z]:/, (value) => '/' + value[0].toLowerCase()).replaceAll('\\', '/')
        : value;
const source = readFileSync('public/download-run-macos.sh', 'utf8');
const start = source.indexOf('# BEGIN GUARDED PATHS');
const end = source.indexOf('# END GUARDED PATHS');
assert.ok(start >= 0 && end > start);
const guards = source.slice(start, end);

async function fixture() {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), 'hub-shell-guards-')));
    const module = path.join(root, 'guards.sh');
    await writeFile(module, guards);
    const run = (body: string) =>
        spawnSync(
            bash,
            [
                '-c',
                [
                    'set -euo pipefail',
                    'source "$1"',
                    'root="$2"',
                    // Only the native stat adapter changes in these Windows/Linux filesystem tests.
                    process.platform === 'darwin'
                        ? ':'
                        : 'hub_native_token() { stat -c "%d:%i" "$1"; }',
                    'directory="$root/destination"; download_parent="$root/downloads"',
                    body,
                ].join('\n'),
                'hub-guard-test',
                shellPath(module),
                shellPath(root),
            ],
            {
                encoding: 'utf8',
                windowsHide: true,
                timeout: process.platform === 'win32' ? 60_000 : 30_000,
            },
        );
    return {
        root,
        run,
        async close() {
            assert.equal(path.dirname(path.resolve(root)), await realpath(tmpdir()));
            assert.match(path.basename(root), /^hub-shell-guards-/);
            assert.equal((await lstat(root)).isSymbolicLink(), false);
            await rm(root, { recursive: true, force: true });
        },
    };
}

test(
    'reviewed ancestor substitution refuses before the first mkdir, including missing descendants',
    { skip: !available },
    async () => {
        const f = await fixture();
        try {
            await mkdir(path.join(f.root, 'parent'));
            const result = f.run(
                [
                    'requested="$root/parent/new/deep"',
                    'hub_track_directory_path "$requested"',
                    'command mv "$root/parent" "$root/original-parent"',
                    'command mkdir "$root/parent"',
                    'mkdir() { printf called >> "$root/mkdir-called"; command mkdir "$@"; }',
                    'if hub_make_directory_tree "$requested"; then exit 90; fi',
                    '[ "$hub_guard_failed" -eq 1 ]',
                ].join('\n'),
            );
            assert.equal(result.status, 0, result.stderr);
            await assert.rejects(access(path.join(f.root, 'mkdir-called')));
            await assert.rejects(access(path.join(f.root, 'parent/new')));
        } finally {
            await f.close();
        }
    },
);

test(
    'aliased reviewed parent refuses before creation, preserving outside sentinel',
    { skip: !available },
    async (context) => {
        const f = await fixture();
        try {
            await mkdir(path.join(f.root, 'parent'));
            await mkdir(path.join(f.root, 'foreign'));
            await writeFile(path.join(f.root, 'foreign/sentinel'), 'retain outside bytes');
            try {
                await symlink(
                    path.join(f.root, 'foreign'),
                    path.join(f.root, 'prepared-alias'),
                    'junction',
                );
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'EPERM') {
                    context.skip(
                        'Task-owned alias creation unavailable; no host permission change.',
                    );
                    return;
                }
                throw error;
            }
            const result = f.run(
                [
                    'hub_track_directory_path "$root/parent/new"',
                    'command mv "$root/parent" "$root/original-parent"',
                    'command mv "$root/prepared-alias" "$root/parent"',
                    'mkdir() { printf called >> "$root/mkdir-called"; return 91; }',
                    'if hub_make_directory_tree "$root/parent/new"; then exit 90; fi',
                ].join('\n'),
            );
            assert.equal(result.status, 0, result.stderr);
            for (const name of ['mkdir-called', 'foreign/new'])
                await assert.rejects(access(path.join(f.root, name)));
            assert.equal(
                await readFile(path.join(f.root, 'foreign/sentinel'), 'utf8'),
                'retain outside bytes',
            );
        } finally {
            await f.close();
        }
    },
);

test(
    'cleanup refuses a replaced stage root with the same permitted basename and preserves both trees',
    { skip: !available },
    async () => {
        const f = await fixture();
        try {
            const parent = path.join(f.root, 'downloads');
            const stage = path.join(parent, 'DiagnosticHub-download.12345678');
            await mkdir(stage, { recursive: true });
            await mkdir(path.join(f.root, 'replacement'));
            await writeFile(path.join(stage, 'original'), 'owned artifact retained');
            await writeFile(path.join(f.root, 'replacement/sentinel'), 'foreign bytes retained');
            const result = f.run(
                [
                    'owned="$download_parent/DiagnosticHub-download.12345678"',
                    'hub_track_directory_path "$owned"',
                    'token="$(hub_directory_token "$owned")"',
                    'command mv "$owned" "$root/original-stage"',
                    'command mv "$root/replacement" "$owned"',
                    'rm() { printf called >> "$root/remove-called"; return 0; }',
                    'if hub_remove_owned_stage "$owned" "$token"; then exit 90; fi',
                    '[ "$hub_guard_failed" -eq 1 ]',
                ].join('\n'),
            );
            assert.equal(result.status, 0, result.stderr);
            await assert.rejects(access(path.join(f.root, 'remove-called')));
            assert.equal(
                await readFile(path.join(stage, 'sentinel'), 'utf8'),
                'foreign bytes retained',
            );
            assert.equal(
                await readFile(path.join(f.root, 'original-stage/original'), 'utf8'),
                'owned artifact retained',
            );
        } finally {
            await f.close();
        }
    },
);

test(
    'cleanup refuses an aliased parent even when the stage inode itself is unchanged',
    { skip: !available },
    async (context) => {
        const f = await fixture();
        try {
            const stage = path.join(f.root, 'downloads/DiagnosticHub-download.12345678');
            await mkdir(stage, { recursive: true });
            await writeFile(path.join(stage, 'original'), 'retain exact artifact');
            // The alias points at the location the original parent will occupy after rename.
            try {
                await symlink(
                    path.join(f.root, 'saved-downloads'),
                    path.join(f.root, 'prepared-alias'),
                    'junction',
                );
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'EPERM') {
                    context.skip('Task-owned alias unavailable; no permission change.');
                    return;
                }
                throw error;
            }
            const result = f.run(
                [
                    'owned="$download_parent/DiagnosticHub-download.12345678"',
                    'hub_track_directory_path "$owned"',
                    'token="$(hub_directory_token "$owned")"',
                    'command mv "$download_parent" "$root/saved-downloads"',
                    'command mv "$root/prepared-alias" "$download_parent"',
                    'rm() { printf called >> "$root/remove-called"; return 0; }',
                    'if hub_remove_owned_stage "$owned" "$token"; then exit 90; fi',
                ].join('\n'),
            );
            assert.equal(result.status, 0, result.stderr);
            await assert.rejects(access(path.join(f.root, 'remove-called')));
            assert.equal(
                await readFile(
                    path.join(f.root, 'saved-downloads/DiagnosticHub-download.12345678/original'),
                    'utf8',
                ),
                'retain exact artifact',
            );
        } finally {
            await f.close();
        }
    },
);

test(
    'native activation receives bound identities and a failed handoff preserves the installation stage',
    { skip: !available },
    async () => {
        const f = await fixture();
        try {
            const cleanupStart = source.indexOf('native_started=0\ncleanup() {');
            const cleanupEnd = source.indexOf('\nfetch() {', cleanupStart);
            assert.ok(cleanupStart >= 0 && cleanupEnd > cleanupStart);
            await writeFile(
                path.join(f.root, 'cleanup.sh'),
                source.slice(cleanupStart, cleanupEnd),
            );
            const result = f.run(
                [
                    'target="$directory/Diagnostic Hub.app"',
                    'command mkdir -p "$target" "$download_parent"',
                    'hub_track_directory_path "$target"',
                    'target_token="$(hub_directory_token "$target")"',
                    'install_stage="$directory/.DiagnosticHub-stage.12345678"',
                    'hub_make_new_directory "$install_stage"',
                    'install_stage_token="$(hub_directory_token "$install_stage")"',
                    'hub_make_new_directory "$install_stage/extracted"',
                    'hub_make_new_directory "$install_stage/extracted/Diagnostic Hub.app"',
                    'download_stage="$download_parent/DiagnosticHub-download.12345678"',
                    'hub_track_directory_path "$download_parent"',
                    'hub_make_new_directory "$download_stage"',
                    'download_stage_token="$(hub_directory_token "$download_stage")"',
                    'helper="$download_stage/diagnostic-hub-macos-activate"',
                    'export HUB_TEST_NATIVE_ARGS="$root/native-args"',
                    'export HUB_TEST_NATIVE_EXPECTED="$root/native-expected"',
                    `printf '%s\n' '#!/bin/bash' 'printf "%s\\n" "$@" > "$HUB_TEST_NATIVE_ARGS"' 'exit 73' > "$helper"`,
                    'chmod 700 "$helper"',
                    'codesign() { [ "$1 $2 $3" = "--verify --strict $helper" ]; }',
                    process.platform === 'darwin'
                        ? ':'
                        : 'stat() { if [ "$1 $2" = "-f %l" ]; then command stat -c %h "$3"; else command stat "$@"; fi; }',
                    'printf "%s\n" "$directory" "$(hub_directory_token "$directory")" "${install_stage##*/}" "$install_stage_token" "$(hub_directory_token "$install_stage/extracted")" "$(hub_directory_token "$install_stage/extracted/Diagnostic Hub.app")" "$target_token" launch --test "two words" > "$HUB_TEST_NATIVE_EXPECTED"',
                    'source "$root/cleanup.sh"',
                    'hub_activate_staged_bundle "$helper" launch --test "two words" || exit "$?"',
                    'exit 99',
                ].join('\n'),
            );
            assert.equal(result.status, 73, result.stderr);
            assert.equal(
                await readFile(path.join(f.root, 'native-args'), 'utf8'),
                await readFile(path.join(f.root, 'native-expected'), 'utf8'),
            );
            await access(path.join(f.root, 'destination/Diagnostic Hub.app'));
            await access(path.join(f.root, 'destination/.DiagnosticHub-stage.12345678'));
            await assert.rejects(
                access(path.join(f.root, 'downloads/DiagnosticHub-download.12345678')),
            );
        } finally {
            await f.close();
        }
    },
);

test(
    'actual post-review Mac creation phase refuses a substituted parent before any mkdir',
    { skip: !available },
    async () => {
        const f = await fixture();
        try {
            await mkdir(path.join(f.root, 'parent'));
            const begin = source.indexOf('# Only the confirmed operation can create');
            const end = source.indexOf('check_reviewed_target() {', begin);
            assert.ok(begin >= 0 && end > begin);
            await writeFile(path.join(f.root, 'creation-phase.sh'), source.slice(begin, end));
            const result = f.run(
                [
                    'fail() { printf "%s\\n" "$*" >&2; exit 1; }',
                    'directory="$root/parent/new/deep"',
                    'hub_track_directory_path "$directory"',
                    'command mv "$root/parent" "$root/original-parent"',
                    'command mkdir "$root/parent"',
                    'mkdir() { printf called >> "$root/mkdir-called"; return 91; }',
                    'source "$root/creation-phase.sh"',
                ].join('\n'),
            );
            assert.equal(result.status, 1, result.stderr);
            assert.match(result.stderr, /ancestry changed before directory creation/);
            await assert.rejects(access(path.join(f.root, 'mkdir-called')));
            await assert.rejects(access(path.join(f.root, 'parent/new')));
        } finally {
            await f.close();
        }
    },
);

test(
    'actual cleanup trap preserves all artifacts after destination-parent substitution',
    { skip: !available },
    async () => {
        const f = await fixture();
        try {
            await mkdir(path.join(f.root, 'parent'));
            const stage = path.join(f.root, 'downloads/DiagnosticHub-download.12345678');
            await mkdir(stage, { recursive: true });
            await writeFile(path.join(stage, 'artifact'), 'retain for recovery');
            const begin = source.indexOf('cleanup() {');
            const end = source.indexOf('trap cleanup EXIT', begin);
            assert.ok(begin >= 0 && end > begin);
            await writeFile(path.join(f.root, 'cleanup-phase.sh'), source.slice(begin, end));
            const result = f.run(
                [
                    'directory="$root/parent/new"; target="$directory/Diagnostic Hub.app"',
                    'hub_track_directory_path "$target"',
                    'download_stage="$download_parent/DiagnosticHub-download.12345678"',
                    'hub_track_directory_path "$download_stage"',
                    'download_stage_token="$(hub_directory_token "$download_stage")"',
                    'install_stage=""; install_stage_token=""; native_started=0',
                    'source "$root/cleanup-phase.sh"',
                    'command mv "$root/parent" "$root/original-parent"',
                    'command mkdir "$root/parent"',
                    'rm() { printf called >> "$root/remove-called"; return 0; }',
                    ':; cleanup',
                ].join('\n'),
            );
            assert.equal(result.status, 1, result.stderr);
            assert.match(result.stderr, /no cleanup attempted/);
            await assert.rejects(access(path.join(f.root, 'remove-called')));
            assert.equal(
                await readFile(path.join(stage, 'artifact'), 'utf8'),
                'retain for recovery',
            );
        } finally {
            await f.close();
        }
    },
);
