import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { createHash } from 'node:crypto';
import { rolldown } from 'rolldown';

const lock = JSON.parse(await readFile('package-lock.json', 'utf8'));
for (const name of ['rolldown', '@rolldown/binding-linux-x64-gnu', '@rolldown/pluginutils', 'semver']) {
    const metadata = JSON.parse(await readFile('node_modules/' + name + '/package.json', 'utf8'));
    assert.equal(metadata.version, lock.packages['node_modules/' + name].version);
}
const warnings = [];
const bundle = await rolldown({
    input: 'scripts/linux-setup-install.cts',
    platform: 'node',
    external: ['electron', '@automattic/ssh2', 'original-fs'],
    onwarn: (warning) => warnings.push(warning.message),
});
try {
    const { output: [entry, ...extra] } = await bundle.generate({ format: 'cjs', codeSplitting: false });
    assert.deepEqual(warnings, []);
    assert.equal(extra.length, 0);
    assert.equal(entry.type, 'chunk');
    assert(entry.moduleIds.some((id) => id.endsWith('/linux-portable-update-refusal.ts')));
    assert(entry.moduleIds.some((id) => id.endsWith('/physical-fs.ts')));
    assert([...entry.imports, ...entry.dynamicImports].every(isBuiltin));
    assert(entry.code.includes('Linux setup cannot update this portable folder in place.'));
    new Function(entry.code); // Parse CommonJS without evaluating it.
    console.log('installer CJS SHA-256: ' + createHash('sha256').update(entry.code).digest('hex'));
} finally {
    await bundle.close();
}
