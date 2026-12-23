import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { physicalFS } from './physical-fs';
import { assertPlainAncestors } from './setup-paths';
import { parseIdentityProbe } from '../tests/native/windows-identity-probe/identity-protocol.mjs';
import type { MaintenanceIdentityStage } from './windows-powershell';

const cap = 131200;
const filename = 'windows-setup-process-identity.exe';
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export async function diagnosticWin32SelfIdentity(
    expected: string,
    mark: (stage: MaintenanceIdentityStage) => void,
) {
    mark('identity-image');
    if (process.platform !== 'win32' || process.arch !== 'x64' || !/^[0-9a-f]{64}$/.test(expected))
        throw Error('Native identity fixture not admitted.');
    const dir = path.win32.join(path.win32.dirname(process.execPath), 'resources');
    if (!path.win32.isAbsolute(dir) || dir.toLowerCase() !== process.resourcesPath.toLowerCase())
        throw Error('Native identity fixture not admitted.');
    const image = path.win32.join(dir, filename);
    const checkImage = async () => {
        await assertPlainAncestors(image);
        const stat = await physicalFS.promises.lstat(image);
        const selected = physicalFS.realpathSync.native(image);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 ||
            stat.size < 256 || stat.size > 1024 * 1024 ||
            selected.toLowerCase() !== image.toLowerCase())
            throw Error('Native identity fixture not admitted.');
        const fd = await physicalFS.promises.open(image, 'r');
        try {
            const opened = await fd.stat({ bigint: true });
            const named = await physicalFS.promises.lstat(image, { bigint: true });
            if (!opened.isFile() || opened.nlink !== 1n || opened.size !== BigInt(stat.size) ||
                opened.ino === 0n || opened.ino !== named.ino || opened.dev !== named.dev)
                throw Error('Native identity fixture not admitted.');
            const bytes = Buffer.alloc(stat.size + 1);
            const { bytesRead } = await fd.read(bytes, 0, bytes.length, 0);
            if (bytesRead !== stat.size || digest(bytes.subarray(0, bytesRead)) !== expected)
                throw Error('Native identity fixture not admitted.');
            return { dev: opened.dev, ino: opened.ino };
        } finally {
            await fd.close();
        }
    };
    const before = await checkImage();
    mark('identity-spawn');
    const packet = await new Promise<{ status: number; stdout: string }>((resolve, reject) => {
        const child = spawn(image, [String(process.pid)], {
            cwd: dir, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
        });
        let bad = false;
        let timedOut = false;
        let exitCode: number | undefined;
        const queue: Buffer[] = [];
        let seen = 0;
        // Sticky rejection criterion only; no child.kill, AbortSignal, retry, or early
        // settlement. If the child never closes, the external job may stop nonpassing.
        const deadline = performance.now() + 15000;
        const timer = setTimeout(() => { timedOut = true; }, 15000);
        child.on('error', () => { bad = true; });
        child.stdout.on('error', () => { bad = true; });
        child.stderr.on('error', () => { bad = true; });
        child.stdout.on('data', (chunk: Buffer) => {
            if (timedOut || bad) return;
            seen += chunk.length;
            if (seen > cap) { bad = true; return; }
            queue.push(chunk);
        });
        child.stderr.on('data', () => { bad = true; });
        child.once('exit', (code, signal) => {
            if (signal === null && (code === 0 || code === 2)) exitCode = code;
        });
        child.once('close', (code, signal) => {
            clearTimeout(timer);
            timedOut ||= performance.now() >= deadline;
            if (timedOut) mark('identity-timeout');
            if (timedOut || bad || signal !== null || exitCode === undefined || code !== exitCode) {
                reject(Error('Native identity observation incomplete.'));
                return;
            }
            const bytes = Buffer.concat(queue, seen);
            if (bytes.some((x) => x > 0x7e)) {
                mark('identity-nonjson');
                reject(Error('Native identity observation incomplete.'));
                return;
            }
            resolve({ status: code, stdout: bytes.toString('ascii') });
        });
    });
    mark('identity-image');
    const after = await checkImage();
    if (before.dev !== after.dev || before.ino !== after.ino)
        throw Error('Native identity fixture changed.');
    mark('identity-shape');
    const result = parseIdentityProbe(packet, process.pid);
    if (result.state !== 'live' || !result.identity) {
        mark(result.state === 'ended' ? 'identity-absent' : 'identity-query');
        throw Error('Native identity not observed.');
    }
    return result.identity;
}
