import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { parseLinuxPackageVerificationMode as mode } from '../scripts/lib/linux-package-verification-mode.mjs';

test('standard Linux verification keeps AppImage mandatory and its original final phase', () => {
    for (const args of [[], ['release']]) {
        assert.deepEqual(mode(args), {
            directory: path.resolve('release'),
            verifyAppImage: true,
            finalPhase: 'complete',
        });
    }
});
test('tarball-only diagnostics cannot emit Linux release verification final phase', () => {
    const diagnostic = mode(['release', '--folder-only-diagnostic']);
    assert.equal(diagnostic.verifyAppImage, false);
    assert.equal(diagnostic.finalPhase, 'folder_diagnostic_complete');
    for (const args of [
        ['--folder-only-diagnostic'],
        ['release', '--folder-only'],
        ['release', '--folder-only-diagnostic', '--folder-only-diagnostic'],
        ['release', '--skip-linux'],
    ]) {
        assert.throws(() => mode(args), /Usage:/);
    }
});
