import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';

const keys = ['root.key', 'root.pem', 'leaf.key', 'leaf.pem', 'leaf.csr', 'leaf.ext'];
const profileLeaf = /^hub-stock-pair-https-[A-Za-z0-9]{6}$/;
function run(file, args, cwd) {
    const out = spawnSync(file, args, {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 8000,
        maxBuffer: 32768,
    });
    assert.equal(out.status, 0);
    assert.equal(out.signal, null);
    assert.equal(out.error, undefined);
    return out.stdout;
}

/** Linux sockaddr_un.sun_path includes the terminating NUL. Chrome for Testing
 * uses the non-Google-Chrome POSIX temp template for ProcessSingleton. */
export function requireStockChromiumSocketPath(tmp) {
    assert.ok(typeof tmp === 'string' && path.posix.isAbsolute(tmp));
    assert.equal(path.posix.normalize(tmp), tmp);
    const singleton = path.posix.join(tmp, '.org.chromium.Chromium.XXXXXX', 'SingletonSocket');
    assert.ok(
        Buffer.byteLength(singleton) < 108,
        'Private Chromium singleton socket path exceeds Linux capacity.',
    );
}

export async function createOwnedWebPairTlsProfile(tempInput, certutilInput) {
    assert.ok(process.getuid() > 0);
    const temp = await fs.realpath(tempInput);
    assert.equal(temp, tempInput);
    const info = await fs.lstat(temp);
    assert.ok(info.isDirectory() && info.uid === process.getuid() && !(info.mode & 0o022));
    const certutil = await fs.realpath(certutilInput);
    assert.ok(certutil === '/usr/bin/certutil' || certutil.startsWith(temp + '/hub-nss-tools/'));
    const root = await fs.mkdtemp(path.join(temp, 'hub-stock-pair-https-'));
    assert.ok(profileLeaf.test(path.basename(root)));
    await fs.chmod(root, 0o700);
    const home = path.join(root, 'home'),
        pki = path.join(home, '.pki'),
        db = path.join(pki, 'nssdb');
    const tmp = path.join(root, 't');
    const owned = {};
    async function eraseKeys() {
        assert.equal(await fs.realpath(root), root);
        assert.equal((await fs.lstat(root)).uid, process.getuid());
        for (const leaf of keys)
            try {
                await fs.unlink(path.join(root, leaf));
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
            }
    }
    try {
        for (const name of [home, pki, db, tmp]) await fs.mkdir(name, { mode: 0o700 });
        const ssl = await fs.realpath('/usr/bin/openssl');
        run(
            ssl,
            [
                'req',
                '-x509',
                '-newkey',
                'rsa:2048',
                '-nodes',
                '-days',
                '1',
                '-sha256',
                '-subj',
                '/CN=Ephemeral private stock Web test root',
                '-addext',
                'basicConstraints=critical,CA:TRUE,pathlen:0',
                '-addext',
                'keyUsage=critical,keyCertSign,cRLSign',
                '-keyout',
                'root.key',
                '-out',
                'root.pem',
            ],
            root,
        );
        await fs.writeFile(
            path.join(root, 'leaf.ext'),
            'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:127.0.0.1\n',
            { flag: 'wx', mode: 0o600 },
        );
        run(
            ssl,
            [
                'req',
                '-new',
                '-newkey',
                'rsa:2048',
                '-nodes',
                '-subj',
                '/CN=Ephemeral stock Web test endpoint',
                '-keyout',
                'leaf.key',
                '-out',
                'leaf.csr',
            ],
            root,
        );
        run(
            ssl,
            [
                'x509',
                '-req',
                '-in',
                'leaf.csr',
                '-CA',
                'root.pem',
                '-CAkey',
                'root.key',
                '-set_serial',
                '0x' + randomBytes(16).toString('hex'),
                '-days',
                '1',
                '-sha256',
                '-extfile',
                'leaf.ext',
                '-out',
                'leaf.pem',
            ],
            root,
        );
        run(ssl, ['verify', '-CAfile', 'root.pem', '-verify_ip', '127.0.0.1', 'leaf.pem'], root);
        run(certutil, ['-N', '--empty-password', '-d', 'sql:' + db], root);
        run(
            certutil,
            [
                '-A',
                '-d',
                'sql:' + db,
                '-n',
                'owned-stock-web-root',
                '-t',
                'C,,',
                '-i',
                path.join(root, 'root.pem'),
            ],
            root,
        );
        const listed = run(certutil, ['-L', '-d', 'sql:' + db], root);
        assert.equal(
            listed.split('\n').filter((line) => /owned-stock-web-root\s+C,,\s*$/.test(line)).length,
            1,
        );
        for (const [key, leaf] of [
            ['key', 'leaf.key'],
            ['cert', 'leaf.pem'],
            ['authority', 'root.pem'],
        ]) {
            const file = path.join(root, leaf);
            const st = await fs.lstat(file);
            assert.ok(
                st.isFile() &&
                    st.nlink === 1 &&
                    st.uid === process.getuid() &&
                    st.size > 0 &&
                    st.size <= 32768,
            );
            owned[key] = await fs.readFile(file);
        }
    } finally {
        await eraseKeys();
    }
    const environment = Object.freeze({
        PATH: '/usr/bin:/bin',
        HOME: home,
        XDG_CONFIG_HOME: path.join(home, 'config'),
        XDG_DATA_HOME: path.join(home, 'data'),
        XDG_CACHE_HOME: path.join(home, 'cache'),
        TMPDIR: tmp,
        LANG: 'C.UTF-8',
    });
    const release = async () => {
        // Caller must wait for ordinary browser close before deleting the known owned private home.
        assert.equal(await fs.realpath(root), root);
        assert.equal((await fs.lstat(root)).uid, process.getuid());
        owned.key.fill(0);
        await fs.rm(root, { recursive: true, force: false });
    };
    return Object.freeze({
        environment,
        tmp,
        release,
        tlsFiles: () => ({ key: owned.key, cert: owned.cert }),
        localAuthority: () => owned.authority,
    });
}
