import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { physicalFS } from './physical-fs';
import { assertPlainAncestors } from './setup-paths';
import { parseIdentityProbe } from '../tests/native/windows-identity-probe/identity-protocol.mjs';
import { parseBusyControls, parseBusyForSetup } from '../tests/native/windows-identity-probe/busy-protocol.mjs';
import type { MaintenanceIdentityStage } from './windows-powershell';

const cap = 131200;
const filename = 'windows-setup-process-identity.exe';
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function observeSelectedNativeHelper(
    expected: string,
    mark: (stage: MaintenanceIdentityStage) => void,
    args: string[],
    deadline = performance.now() + 15000,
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
    if (performance.now() >= deadline) throw Error('Native identity observation incomplete.');
    const packet = await new Promise<{ status: number; stdout: string }>((resolve, reject) => {
        const child = spawn(image, args, {
            cwd: dir, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
        });
        let bad = false;
        let timedOut = false;
        let exitCode: number | undefined;
        const queue: Buffer[] = [];
        let seen = 0;
        // Sticky rejection criterion only; no child.kill, AbortSignal, retry, or early
        // settlement. If the child never closes, the external job may stop nonpassing.
        const timer = setTimeout(() => { timedOut = true; }, Math.max(0, deadline - performance.now()));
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
    if (before.dev !== after.dev || before.ino !== after.ino || performance.now() >= deadline)
        throw Error('Native identity fixture changed or observation was incomplete.');
    return packet;
}

async function readSelectedSelfIdentity(
    expected: string,
    mark: (stage: MaintenanceIdentityStage) => void,
    deadline?: number,
) {
    const packet = await observeSelectedNativeHelper(expected, mark, [String(process.pid)], deadline);
    mark('identity-shape');
    const result = parseIdentityProbe(packet, process.pid);
    if (result.state !== 'live' || !result.identity) {
        mark(result.state === 'ended' ? 'identity-absent' : 'identity-query');
        throw Error('Native identity not observed.');
    }
    return result.identity;
}

export function diagnosticWin32SelfIdentity(
    expected: string, mark: (stage: MaintenanceIdentityStage) => void,
) {
    return readSelectedSelfIdentity(expected, mark);
}

// Diagnostic controls only. Never feeds SetupTransaction or a busy decision.
export async function diagnosticWin32BusyControls(
    expected: string, negativeImage: string, mark: (stage: MaintenanceIdentityStage) => void,
) {
    const deadline = performance.now() + 15000;
    const self = await readSelectedSelfIdentity(expected, mark, deadline);
    const packet = await observeSelectedNativeHelper(
        expected, mark, ['--observe-busy', String(process.pid)], deadline,
    );
    mark('identity-shape');
    const result = parseBusyControls(packet, self, process.execPath, negativeImage);
    if (performance.now() >= deadline) throw Error('Native busy control incomplete.');
    return result;
}

export async function diagnosticWin32SetupBusy(
    expected: string,
    self: Awaited<ReturnType<typeof diagnosticWin32SelfIdentity>>,
    target: string,
    mark: (stage: MaintenanceIdentityStage) => void,
): Promise<boolean> {
    if (self.pid !== process.pid ||
        self.executable.toLowerCase() !== process.execPath.toLowerCase())
        throw Error('Native busy identity not admitted.');
    const deadline = performance.now() + 15000;
    const packet = await observeSelectedNativeHelper(
        expected, mark, ['--observe-busy', String(self.pid)], deadline,
    );
    if (packet.status !== 0) {
        mark('identity-query');
        throw Error('Native busy observation incomplete.');
    }
    mark('identity-shape');
    const busy = parseBusyForSetup(packet, self, process.execPath, target);
    if (performance.now() >= deadline) {
        mark('identity-timeout');
        throw Error('Native busy observation incomplete.');
    }
    return busy;
}
