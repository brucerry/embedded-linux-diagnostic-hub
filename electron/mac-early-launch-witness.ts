/** Diagnostic-only main-process markers; this module must not ship. */
import { closeSync, constants, fstatSync, lstatSync, openSync, realpathSync, writeSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';

const prefix = '--hub-mac-startup-witness=';
const ownerDirPattern = /^hub-mac-startup-[0-9a-f]{32}$/;
const stages = [
    'module-body', 'selection-entry', 'selection-returned', 'profile-lock-owned',
    'ready-handler-registered', 'ready-callback', 'window-construction-entry',
    'window-constructed', 'load-url-entry', 'load-url-resolved',
] as const;
type Stage = (typeof stages)[number];

export function macEarlyLaunchWitness(
    platform: string,
    packaged: boolean,
    args: readonly string[],
): ((name: Stage) => void) | undefined {
    if (
        platform !== 'darwin' ||
        !packaged ||
        args.includes('--diagnostic-hub-setup-worker') ||
        args.some((arg) => arg.startsWith('--type='))
    ) return;
    const flags = args.filter((arg) => arg.startsWith(prefix));
    if (flags.length !== 1) return;
    const dir = flags[0].slice(prefix.length);
    const name = basename(dir);
    if (!isAbsolute(dir) || dir.length > 700 || !ownerDirPattern.test(name)) return;
    const uid = process.getuid?.();
    if (uid === undefined || uid === 0) return;
    let fd: number | undefined;
    let next = 0;
    function close() {
        if (fd === undefined) return;
        const current = fd;
        fd = undefined;
        try { closeSync(current); } catch { /* observation only */ }
    }
    try {
        if (realpathSync(dir) !== dir) return;
        const owner = lstatSync(dir);
        if (!owner.isDirectory() || owner.uid !== uid || (owner.mode & 0o777) !== 0o700) return;
        fd = openSync(
            join(dir, 'startup.ndjson'),
            constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
            0o600,
        );
        const st = fstatSync(fd);
        if (!st.isFile() || st.uid !== uid || st.nlink !== 1 || (st.mode & 0o777) !== 0o600) {
            close();
            return;
        }
    } catch {
        close();
        return;
    }
    return (stage) => {
        if (fd === undefined) return;
        if (stage !== stages[next]) { close(); return; }
        try {
            // Fixed vocabulary, bounded rows, and no command lines, paths, errors, or input data.
            const line = Buffer.from(JSON.stringify({
                schema: 1, run: name.slice('hub-mac-startup-'.length), pid: process.pid,
                seq: next, stage,
            }) + '\n', 'utf8');
            if (writeSync(fd, line) !== line.length) { close(); return; }
            if (++next === stages.length) close();
        } catch {
            close();
        }
    };
}
