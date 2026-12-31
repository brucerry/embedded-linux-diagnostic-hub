import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const source = 'f39aa271c60b974028c4fb8b7e96143fb8076f44',
    tree = '410e22151e36349f50e4e1a063a6c5ca3b49366a';
const baseVersion = '0.6.0',
    version = '0.6.0-ci.0';
const hash = (x) => createHash('sha256').update(x).digest('hex');
export function transform(text, lock) {
    const a = JSON.parse(text);
    assert.equal(a.version, baseVersion);
    assert.equal(a.name, 'embedded-linux-diagnostic-hub');
    if (lock) {
        assert.equal(a.lockfileVersion, 3);
        assert.equal(a.packages[''].version, baseVersion);
    } else assert.equal(a.private, true);
    const lines = text.match(/^( +)"version": "0\.6\.0",$/gm) ?? [];
    assert.equal(lines.length, lock ? 2 : 1);
    assert.deepEqual(
        lines.map((l) => l.length - l.trimStart().length),
        lock ? [4, 12] : [4],
    );
    const after = text.replace(
        /^( +)"version": "0\.6\.0",$/gm,
        (_, prefix) => prefix + '"version": "' + version + '",',
    );
    const b = JSON.parse(after);
    assert.equal(b.version, version);
    b.version = baseVersion;
    if (lock) {
        assert.equal(b.packages[''].version, version);
        b.packages[''].version = baseVersion;
    }
    assert.deepEqual(a, b);
    return after;
}
function cli(f) {
    assert.equal(fs.realpathSync(f), f);
    assert.equal(path.basename(f), 'fixture');
    const git = (...x) => execFileSync('git', ['-C', f, ...x], { encoding: 'utf8' }).trim();
    assert.equal(git('rev-parse', 'HEAD'), source);
    assert.equal(git('rev-parse', 'HEAD^{tree}'), tree);
    assert.equal(git('status', '--porcelain'), '');
    const rows = [];
    for (const name of ['package.json', 'package-lock.json']) {
        const p = path.join(f, name),
            txt = fs.readFileSync(p, 'utf8');
        const out = transform(txt, name.includes('lock'));
        fs.writeFileSync(p, out);
        rows.push({ name, before: hash(txt), after: hash(out) });
    }
    assert.deepEqual(git('diff', '--name-only').split(/\r?\n/), [
        'package-lock.json',
        'package.json',
    ]);
    console.log(
        JSON.stringify({
            classification: 'private-prerelease-fixture-only',
            source,
            tree,
            baselineVersion: version,
            releaseVersion: baseVersion,
            rows,
            releaseAcceptance: false,
        }),
    );
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    assert.equal(process.argv.length, 3);
    cli(process.argv[2]);
}
