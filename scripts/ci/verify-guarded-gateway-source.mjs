import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
const root = realpathSync(process.cwd());
assert.equal(realpathSync(path.resolve(import.meta.dirname, '../..')), root);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const closure = readFileSync('scripts/ci/guarded-gateway-input-closure.json');
assert.equal(sha(closure), '18ceef81286b3761ed601380cc4a4ace288312938693e26c5034d013c5e46efe', 'unreviewed source inventory');
const entries = JSON.parse(closure).entries;
assert.equal(entries.length, 37);
assert.equal(new Set(entries.map(x => x.path)).size, entries.length);
for (const row of entries) {
    if (row.path !== 'package.json') assert.match(row.path, /^(?:backend|gateway|shared|src)\/[a-zA-Z0-9_./-]+\.ts$/);
    assert.ok(!row.path.split('/').some(p => !p || p === '.' || p === '..'));
    const absolute = path.resolve(root, row.path);
    assert.equal(realpathSync(absolute), absolute, 'aliased source: ' + row.path);
    const st = lstatSync(absolute);
    assert.ok(st.isFile() && st.size === row.size, 'invalid source size or type: ' + row.path);
    assert.equal(sha(readFileSync(absolute)), row.sha256, 'unreviewed source: ' + row.path);
}
console.log('Verified 37 pinned Gateway compilation inputs');
