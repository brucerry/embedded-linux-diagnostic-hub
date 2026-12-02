const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { extractFile, listPackage } = require('@electron/asar');

const pin = Object.freeze({
    'lib/index.js': '27e942aba52a13d7b72a846a4b3fd98d69b65431725b651e7523b74499a2ed26',
    'lib/protocol/crypto/poly1305.js':
        '55a579ed6a30022054fd1dd822b1b49e2fc51bfbdfa933bfe441de8b7e4dce40',
});

function verifyIdentity(read) {
    const metadata = JSON.parse(read('package.json'));
    assert.equal(metadata.name, '@automattic/ssh2');
    assert.equal(metadata.version, '1.17.1');
    for (const [file, digest] of Object.entries(pin)) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), digest, file);
    }
}

function verifyInstalledSsh(root) {
    const dir = path.join(root, 'node_modules', 'ssh2');
    verifyIdentity((file) => readFileSync(path.join(dir, file)));
    assert(
        !readdirSync(dir, { recursive: true }).some((name) => name.endsWith('.node')),
        'Unreviewed SSH addon found in build inputs.',
    );
}

function verifyPackagedSsh(archive) {
    const prefix = 'node_modules/ssh2/';
    // ASAR resolves archive entry names using the host path separator.
    verifyIdentity((file) => extractFile(archive, path.join('node_modules', 'ssh2', file)));
    const entries = listPackage(archive).map((entry) =>
        entry.replace(/^[/\\]/, '').replace(/\\/g, '/'),
    );
    assert(!entries.includes(prefix + 'install.js'), 'SSH install hook must not ship.');
    assert(
        entries.every(
            (entry) =>
                !(entry.startsWith(prefix) && entry.endsWith('.node')) &&
                entry !== 'node_modules/cpu-features' &&
                !entry.startsWith('node_modules/cpu-features/'),
        ),
        'Unreviewed SSH addon found in packaged app.',
    );
}

module.exports = { verifyInstalledSsh, verifyPackagedSsh };
if (require.main === module) {
    assert(process.argv.length <= 3);
    if (process.argv[2]) verifyPackagedSsh(process.argv[2]);
    else verifyInstalledSsh(process.cwd());
    console.log('Verified pinned SSH2 1.17.1 package files.');
}
