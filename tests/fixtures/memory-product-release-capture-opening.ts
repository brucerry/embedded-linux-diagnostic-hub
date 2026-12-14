import { createHash } from 'node:crypto';
import { exactPins } from './memory-product-source-profile';

const start = '        return (captureHostPromise ??= NativeCaptureHost.open(';
const end = [
    '        ).catch((error) => {',
    '            captureHostPromise = undefined;',
    '            throw error;',
    '        }));',
    '    };',
    '    let nativeExportRouter: ReturnType<typeof createNativeExportRouter> | undefined;',
].join('\n');

/** Rewrite only the pinned main opening boundary in the test build. */
export function observeReleaseCaptureOpening(source: string) {
    const expected = exactPins['electron/main.ts'];
    if (!expected || createHash('sha256').update(source).digest('hex') !== expected)
        throw Error('Release capture opening main preimage changed.');
    const left = source.indexOf(start);
    const right = source.indexOf(end, left + start.length);
    if (left < 0 || right < 0 || source.lastIndexOf(start) !== left ||
        source.indexOf(end) !== right || source.lastIndexOf(end) !== right)
        throw Error('Release capture opening boundary changed.');
    const before = source.slice(left, right + end.indexOf('\n    };'));
    const after = before
        .replace('??= NativeCaptureHost.open(', '??= __memoryCaptureOpening.run(() => NativeCaptureHost.open(')
        .replace(/\)\);$/, ')));');
    return { before, after };
}
