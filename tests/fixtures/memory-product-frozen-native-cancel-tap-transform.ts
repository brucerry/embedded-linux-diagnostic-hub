import { createHash } from 'node:crypto';
import { checkFrozenNativeCancelSource } from './memory-product-frozen-native-cancel-source';

const hostPath = 'electron/capture-host.ts';
const workerPath = 'tests/fixtures/memory-product-worker-faults.ts';
const expected = {
    [hostPath]: 'c124e62dacc26b4ab9ebb0bb8009e1db6c30dacc42783ac6f83f64955525f1b8',
    [workerPath]: '0ae20c2f3a6a8e962678419291310efc82488d50f4a5d502725f1f65c5caac06',
} as const;
const observer = '__hubPrivateFrozenCancelProducer';

function exactReplace(source: string, needle: string, update: string) {
    const parts = source.split(needle);
    if (parts.length !== 2) throw Error('Frozen Cancel producer anchor changed.');
    return parts[0] + update + parts[1];
}

const hostAnchor = [
    '        return this.ownedResultsExport.start(owner, id, (signal) =>',
    '            this.save(format, scope, signal),',
    '        );',
].join('\n');
const hostTap = [
    '        return this.ownedResultsExport.start(owner, id, (signal) => {',
    '            const pending = this.save(format, scope, signal);',
    '            ' + observer + '.rawWriter(this, scope, pending);',
    '            return pending;',
    '        });',
].join('\n');
const workerBegin = [
    '            activeReads++;',
    '            try {',
    '                for await (const item of read.call(this, id)) {',
].join('\n');
const workerBeginTap = [
    '            activeReads++;',
    '            let heldIterator: unknown;',
    '            try {',
    '                const iterator = read.call(this, id);',
    '                for await (const item of iterator) {',
].join('\n');
const workerHeld = '                            current.release = resolve;';
const workerHeldTap = [
    workerHeld,
    '                            heldIterator = iterator;',
    '                            ' + observer + '.heldRead(this, id, iterator, current);',
].join('\n');
const workerRelease = '        fault.release();';
const workerReleaseTap = [workerRelease, '        ' + observer + '.releasedRead(fault);'].join(
    '\n',
);
const workerFinish = '                activeReads--;';
const workerFinishTap = [
    workerFinish,
    '                if (heldIterator !== undefined) ' +
        observer +
        '.retiredRead(this, heldIterator);',
].join('\n');
const prefix = (path: string) =>
    'import { frozenCancelProducer as ' + observer + " } from '" + path + "';\n";

/** Private compilation only. No esbuild, filesystem, runtime/profile fallback or launch. */
export function prepareFrozenCancelTapTransform(
    profile: 'frozen-v060-25940ec-results-cancel',
    source: Parameters<typeof checkFrozenNativeCancelSource>[0],
) {
    if (profile !== 'frozen-v060-25940ec-results-cancel')
        throw Error('Explicit frozen Cancel producer profile required.');
    checkFrozenNativeCancelSource(source);
    return (path: string, bytes: Buffer): string => {
        if (
            (path !== hostPath && path !== workerPath) ||
            !Buffer.isBuffer(bytes) ||
            createHash('sha256').update(bytes).digest('hex') !== expected[path]
        )
            throw Error('Frozen Cancel producer source not admitted.');
        const body = bytes.toString('utf8');
        if (path === hostPath)
            return (
                prefix('../tests/fixtures/memory-product-frozen-native-cancel-producer') +
                exactReplace(body, hostAnchor, hostTap)
            );
        return (
            prefix('./memory-product-frozen-native-cancel-producer') +
            exactReplace(
                exactReplace(
                    exactReplace(
                        exactReplace(body, workerBegin, workerBeginTap),
                        workerHeld,
                        workerHeldTap,
                    ),
                    workerRelease,
                    workerReleaseTap,
                ),
                workerFinish,
                workerFinishTap,
            )
        );
    };
}
