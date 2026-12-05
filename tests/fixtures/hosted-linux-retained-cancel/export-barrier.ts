/* Hosted diagnostic-only overlay. This file is never part of a candidate or release. */
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { physicalFS } from './physical-fs';

export async function pauseDiagnosticExport(
    destination: string,
    phase: 'mid-write' | 'commit-admitted',
) {
    const root = process.env.HUB_RETAINED_CANCEL_PROOF_DIR;
    if (!root) return;
    const uid = process.getuid?.();
    const fs = physicalFS.promises;
    if (uid == null || uid === 0 || !path.isAbsolute(root) || (await fs.realpath(root)) !== root)
        throw Error('Not an isolated export proof root.');
    const s = await fs.lstat(root);
    if (!s.isDirectory() || s.uid !== uid || (s.mode & 0o077) !== 0)
        throw Error('Not a private export proof root.');
    const name = phase === 'mid-write' ? 'cancel-mid.json' : 'cancel-late.json';
    if (destination !== path.join(root, name)) return;
    const prefix = path.join(root, phase);
    try {
        await fs.writeFile(prefix + '.ready', phase + '\n', { flag: 'wx', mode: 0o600 });
    } catch (error) {
        if (phase === 'mid-write' && (error as NodeJS.ErrnoException).code === 'EEXIST') return;
        throw error;
    }
    const deadline = Date.now() + 12_000;
    while (Date.now() < deadline) {
        try {
            const flag = await fs.lstat(prefix + '.continue');
            if (!flag.isFile() || flag.nlink !== 1 || flag.uid !== uid || flag.size !== 0)
                throw Error('Invalid export proof continue marker.');
            return;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        await sleep(25);
    }
    throw Error('Timed out waiting for export proof controller.');
}
