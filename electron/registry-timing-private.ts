// Isolated source-only registry timing derivative. Not part of stock release.
// The future admitted private source/payload host must provide this selection.
// No runtime environment, IPC command, or public switch can select it.
import { physicalFS } from './physical-fs';
import { assertPlainAncestors } from './setup-paths';
import { maintenancePaths, readSetupMetadataBytesSync, SETUP_PAYLOAD } from './installation-maintenance';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { MAX_INSTALLATION_MANIFEST_BYTES } from '../shared/installation';

export const REGISTRY_TIMING_DERIVATIVE = true;
export type TimingSelection = Readonly<{
    requestPath: string; responsePath: string; root: string; parent: string;
    parentDev: string; parentIno: string; home: string; appData: string;
    executable: string; sourceRoot: string; payloadSHA256: string; payloadBytes: number;
    probeToken: string; id: string;
}>;
type CompiledAdmission = Readonly<{ recordPath: string; nonce: string }>;
function compiledTimingAdmission(): CompiledAdmission | undefined {
    // The independently reviewed pre-build host may eventually replace this
    // one literal return with exact path+nonce. No active provider exists.
    return undefined;
}
const hex64 = /^[a-f0-9]{64}(?![\s\S])/;
const uuid4 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}(?![\s\S])/;
const decimal = /^(0|[1-9][0-9]{0,19})(?![\s\S])/;
const printable = /^[\x20-\x7e]+(?![\s\S])/;
function exactLocalPath(x: unknown): x is string {
    return typeof x === 'string' && x.length >= 4 && x.length <= 240 &&
        printable.test(x) && !/[\r\n"<>|?*]/.test(x) && /^[A-Za-z]:\\/.test(x) &&
        x.indexOf('/', 3) === -1 && x.indexOf(':', 2) === -1 &&
        path.win32.resolve(x) === x && !x.split('\\').slice(1).some(part => !part || /[. ]$/.test(part) || /^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\.|$)/i.test(part));
}
export function parseTimingGrant(raw: Buffer, nonce: string): string {
    need(hex64.test(nonce) && raw.length === 144);
    const text = raw.toString('ascii');
    need(Buffer.from(text,'ascii').equals(raw));
    const prefix = 'HUB_REG_GRANT '+nonce+' ';
    need(text.startsWith(prefix) && text.endsWith('\n'));
    const digest = text.slice(prefix.length,-1);
    need(hex64.test(digest) && Buffer.from(prefix+digest+'\n','ascii').equals(raw));
    return digest;
}
const fields = ['schema','nonce','pid','requestPath','responsePath','root','parent',
    'parentDev','parentIno','home','appData','executable','sourceRoot','payloadSHA256',
    'payloadBytes','probeToken','id'] as const;
export function parseTimingAdmission(raw: Buffer, nonce: string, pid: number): TimingSelection {
    need(raw.length > 0 && raw.length <= 8192 && hex64.test(nonce) &&
        Number.isSafeInteger(pid) && pid > 0);
    const text = raw.toString('utf8');
    const v: unknown = JSON.parse(text);
    need(v !== null && typeof v === 'object' && !Array.isArray(v));
    const row = v as Record<string,unknown>;
    need(Object.keys(row).length === fields.length && Object.keys(row).every((k,i) => k === fields[i]) &&
        Buffer.from(JSON.stringify(row),'utf8').equals(raw));
    need(row.schema === 1 && row.nonce === nonce && row.pid === pid);
    for(const name of ['requestPath','responsePath','root','parent','home','appData','executable','sourceRoot'] as const)
        need(exactLocalPath(row[name]));
    const p = row as unknown as TimingSelection;
    need(path.win32.dirname(p.root) === p.parent &&
        path.win32.dirname(p.requestPath) === path.win32.dirname(p.responsePath) &&
        path.win32.basename(p.requestPath) === 'setup-request.ini' &&
        path.win32.basename(p.responsePath) === 'setup-response.ini' &&
        path.win32.dirname(p.executable) === p.sourceRoot &&
        typeof p.parentDev === 'string' && decimal.test(p.parentDev) && BigInt(p.parentDev) <= 4294967295n &&
        typeof p.parentIno === 'string' && decimal.test(p.parentIno) && BigInt(p.parentIno) > 0n &&
        BigInt(p.parentIno) <= 18446744073709551615n &&
        typeof p.payloadSHA256 === 'string' && hex64.test(p.payloadSHA256) &&
        Number.isSafeInteger(p.payloadBytes) && p.payloadBytes > 0 && p.payloadBytes <= MAX_INSTALLATION_MANIFEST_BYTES &&
        typeof p.probeToken === 'string' && hex64.test(p.probeToken) &&
        typeof p.id === 'string' && uuid4.test(p.id));
    return Object.freeze({
        requestPath:p.requestPath,responsePath:p.responsePath,root:p.root,parent:p.parent,
        parentDev:p.parentDev,parentIno:p.parentIno,home:p.home,appData:p.appData,executable:p.executable,
        sourceRoot:p.sourceRoot,payloadSHA256:p.payloadSHA256,payloadBytes:p.payloadBytes,probeToken:p.probeToken,id:p.id,
    });
}
async function readPrivateGrant(nonce: string): Promise<string> {
    // One inherited private stdin stream, never a public command protocol.
    // Separate initial admission bound only; does not alter the stock 15s read.
    const stream = process.stdin;
    need(stream.readable && !stream.isTTY && !stream.readableEnded && !stream.destroyed &&
        stream.listenerCount('data') === 0 && stream.listenerCount('end') === 0 &&
        stream.listenerCount('error') === 0 && stream.readableEncoding === null);
    const until = performance.now() + 15000;
    return new Promise((resolve,reject) => {
        const bytes = Buffer.alloc(144); let at = 0, invalid = false, settled = false;
        const finish = (value?: string) => {
            if (settled) return;
            settled = true; clearTimeout(deadline);
            stream.removeListener('data',data);stream.removeListener('end',end);stream.removeListener('error',error);
            stream.pause();
            if (value === undefined) reject(Error('registry-timing-refused')); else resolve(value);
        };
        const data = (chunk: unknown) => {
            if (!Buffer.isBuffer(chunk) || chunk.length > bytes.length - at) { invalid = true; return; }
            chunk.copy(bytes,at);at += chunk.length;
        };
        const error = () => finish();
        const end = () => {
            if (invalid || at !== bytes.length || !stream.readableEnded || performance.now() >= until) { finish();return; }
            try { finish(parseTimingGrant(bytes,nonce)); } catch { finish(); }
        };
        const deadline = setTimeout(() => finish(),15000);
        stream.on('data',data);stream.once('end',end);stream.once('error',error);
        stream.resume();
    });
}
export async function registryTimingSelection(): Promise<TimingSelection | undefined> {
    const selected = compiledTimingAdmission();
    if (!selected) return undefined; // no pipe or file access in dormant build
    need(hex64.test(selected.nonce) && exactLocalPath(selected.recordPath) &&
        path.basename(selected.recordPath) === 'registry-timing-plan.json');
    const expected = await readPrivateGrant(selected.nonce);
    await assertPlainAncestors(selected.recordPath);
    const raw = readSetupMetadataBytesSync(selected.recordPath,8192);
    need(createHash('sha256').update(raw).digest('hex') === expected);
    return parseTimingAdmission(raw,selected.nonce,process.pid);
}
function need(ok: boolean): asserts ok {
    if (!ok) throw Error('registry-timing-refused');
}
async function absent(file: string) {
    try {
        await physicalFS.promises.lstat(file, { bigint: true });
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw error;
    }
    throw Error('registry-timing-refused');
}
export async function timingRootFresh(p: TimingSelection) {
    // The independent ordinary-account controller must hold the actual fresh
    // parent against replacement throughout. These are independent named checks,
    // not a claim Node can hold a directory handle on Windows.
    need(path.isAbsolute(p.root) && path.resolve(p.root) === p.root &&
        path.dirname(p.root) === p.parent && path.resolve(p.parent) === p.parent);
    await assertPlainAncestors(p.root);
    need(await physicalFS.promises.realpath(p.parent) === p.parent);
    const parent = await physicalFS.promises.lstat(p.parent, { bigint: true });
    need(parent.isDirectory() && !parent.isSymbolicLink() &&
        parent.dev.toString() === p.parentDev && parent.ino.toString() === p.parentIno &&
        parent.ino > 0n && parent.dev >= 0n);
    await absent(p.root);
    await absent(maintenancePaths(p.root).work);
    need((await physicalFS.promises.readdir(p.parent)).length === 0);
    const after = await physicalFS.promises.lstat(p.parent, { bigint: true });
    need(after.isDirectory() && !after.isSymbolicLink() &&
        after.dev === parent.dev && after.ino === parent.ino &&
        await physicalFS.promises.realpath(p.parent) === p.parent);
}
export async function timingResponseFresh(p: TimingSelection) {
    await assertPlainAncestors(p.responsePath);
    await absent(p.responsePath);
}
export async function timingPayload(p: TimingSelection) {
    need(process.execPath === p.executable && path.dirname(process.execPath) === p.sourceRoot &&
        await physicalFS.promises.realpath(p.executable) === p.executable &&
        await physicalFS.promises.realpath(p.sourceRoot) === p.sourceRoot &&
        /^[a-f0-9]{64}$/.test(p.payloadSHA256) && Number.isSafeInteger(p.payloadBytes) &&
        p.payloadBytes > 0);
    const f = path.join(p.sourceRoot, SETUP_PAYLOAD);
    await assertPlainAncestors(f);
    const raw = readSetupMetadataBytesSync(f, p.payloadBytes);
    need(raw.length === p.payloadBytes &&
        createHash('sha256').update(raw).digest('hex') === p.payloadSHA256);
}
type Phase = 'pre-marker' | 'entry' | 'open-pending' | 'absent' | 'present' |
    'present-closed' | 'result-pending' | 'result-written' | 'unknown';
export type TimingOutcome = 'absent' | 'refused' | 'timeout' | 'nonzero';
export function timingError(error: unknown): { outcome: TimingOutcome; phase: Phase } {
    if (!error || typeof error !== 'object') return {outcome:'refused',phase:'unknown'};
    const e = error as {code?:unknown; status?:unknown; stderr?:unknown; stdout?:unknown};
    const outcome = e.code === 'ETIMEDOUT' ? 'timeout' :
        typeof e.status === 'number' && Number.isInteger(e.status) && e.status !== 0 ? 'nonzero' : 'refused';
    if (outcome === 'refused' || typeof e.stderr !== 'string' || e.stderr.length > 256 ||
        typeof e.stdout !== 'string') return {outcome:'refused',phase:'unknown'};
    const head = ['P0_ENTRY','P1_OPEN'];
    const possible: Array<[string[],Phase]> = [
        [[], 'pre-marker'], [[head[0]],'entry'], [head,'open-pending'],
        [[...head,'P2_ABSENT'],'absent'], [[...head,'P2_PRESENT'],'present'],
        [[...head,'P2_PRESENT','P3_PRESENT_CLOSED'],'present-closed'],
        [[...head,'P2_ABSENT','P3_RESULT_PENDING'],'result-pending'],
        [[...head,'P2_ABSENT','P3_RESULT_PENDING','P4_RESULT_WRITTEN'],'result-written'],
    ];
    for (const [rows,phase] of possible) {
        const expected = rows.map(row => 'HUB_REG_TIMING '+row+'\r\n').join('');
        if (e.stderr === expected && (e.stdout === '' ||
            ((phase === 'result-pending' || phase === 'result-written') && e.stdout === 'null\r\n')))
            return {outcome,phase};
    }
    return {outcome:'refused',phase:'unknown'};
}
