import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import { applyCandidateMainEdits } from './fixtures/memory-product-candidate-main-edits';

const cases = [
    ['electron/main.ts', 'ba9e03f400ccf1842688f9a85d4a6589cdeac18f3e06b7cbbc955bd501e5e667'],
    ['electron/native-export-router.ts', '6e462f3d6a4d848e27db11c896c08a353a1f2b2c3a792bc2fb77a77331dc570d'],
    ['electron/native-export-ingress.ts', 'e561b560611de81b0f72d2dca1d17cebd4b40611717b54f37590f86ad25d82d8'],
] as const;

test('all three reviewed native transforms reproduce exact postimages from the checked-out source', () => {
    for (const [file, expected] of cases) {
        const source = fs.readFileSync(file, 'utf8');
        const transformed = applyCandidateMainEdits(source, file);
        assert.equal(createHash('sha256').update(transformed).digest('hex'), expected);
        assert.throws(() => applyCandidateMainEdits(source + '\n', file), /exact main input mismatch/);
        assert.throws(() => applyCandidateMainEdits(transformed, file), /exact main input mismatch/);
    }
});
