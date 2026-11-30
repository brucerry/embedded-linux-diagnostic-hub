import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { downloaderTestCustody } from './fixtures/downloader-test-custody.ts';

const launcher = path.resolve('public/download-run.sh');
const linuxLauncher = path.resolve('scripts/linux-launcher.sh');

async function closeFixture(
    root: string,
    custody: ReturnType<typeof downloaderTestCustody>,
    t: TestContext,
) {
    if (custody.canRemoveFixture()) await rm(root, { recursive: true, force: true });
    else t.diagnostic('Retained downloader fixture; descendant closure is unproved: ' + root);
}

test(
    'Linux prerequisite installation requires explicit consent and rechecks libraries before launch',
    { skip: process.platform !== 'linux' },
    async (t) => {
        for (const [answer, failRecheck] of [
            ['n', false],
            ['y', false],
            ['y', true],
        ] as const) {
            const root = await mkdtemp(path.join(tmpdir(), 'hub-install-consent-'));
            const custody = downloaderTestCustody();
            try {
                const bin = path.join(root, 'bin');
                await mkdir(bin);
                await writeFile(path.join(root, 'AppRun'), await readFile(linuxLauncher));
                const scripts = {
                    ldd: '[ -f "$HUB_TEST_ROOT/installed" ] || { echo "libnss3.so => not found"; exit 1; }',
                    awk: 'if [ "$HUB_TEST_FAIL_RECHECK" = 1 ] && [ -f "$HUB_TEST_ROOT/installed" ]; then exit 19; fi; exec "$HUB_TEST_AWK" "$@"',
                    sudo: 'exec "$@"',
                    'apt-get': 'printf "%s" "$*" > "$HUB_TEST_ROOT/installed"',
                };
                for (const [name, body] of Object.entries(scripts))
                    await writeFile(path.join(bin, name), '#!/bin/sh\n' + body + '\n', {
                        mode: 0o755,
                    });
                await writeFile(
                    path.join(root, 'diagnostic-hub'),
                    '#!/bin/sh\ntouch "$HUB_TEST_ROOT/launched"\n',
                    { mode: 0o755 },
                );
                const result = custody.run(() =>
                    spawnSync(
                        'script',
                        ['-q', '-e', '-c', 'bash "$HUB_TEST_ROOT/AppRun"', '/dev/null'],
                        {
                            input: answer + '\n',
                            encoding: 'utf8',
                            timeout: 10_000,
                            maxBuffer: 1024 * 1024,
                            env: {
                                ...process.env,
                                PATH: bin + path.delimiter + process.env.PATH,
                                HUB_TEST_ROOT: root,
                                HUB_TEST_FAIL_RECHECK: failRecheck ? '1' : '0',
                                HUB_TEST_AWK: '/usr/bin/awk',
                            },
                        },
                    ),
                );
                assert.match(result.stdout, /Install these prerequisites now\? \[y\/N\]/);
                if (answer === 'y') {
                    assert.equal(
                        result.status,
                        failRecheck ? 1 : 0,
                        result.stdout + result.stderr,
                    );
                    assert.equal(
                        await readFile(path.join(root, 'installed'), 'utf8'),
                        'install libnss3',
                    );
                    if (failRecheck) {
                        assert.match(
                            result.stdout,
                            /Could not parse the Diagnostic Hub executable library check/,
                        );
                        await assert.rejects(readFile(path.join(root, 'launched')));
                    } else {
                        await readFile(path.join(root, 'launched'));
                    }
                } else {
                    assert.notEqual(result.status, 0);
                    await assert.rejects(readFile(path.join(root, 'installed')));
                    await assert.rejects(readFile(path.join(root, 'launched')));
                }
            } finally {
                await closeFixture(root, custody, t);
            }
        }
    },
);

async function fixture(t: TestContext) {
    const root = await mkdtemp(path.join(tmpdir(), 'hub-download-test-'));
    const custody = downloaderTestCustody();
    const bin = path.join(root, 'bin');
    await mkdir(bin);
    const payload = '#!/usr/bin/env bash\nprintf "%s" "$*" > "$HUB_TEST_LAUNCH_MARKER"\n';
    await writeFile(path.join(root, 'payload'), payload);
    await writeFile(
        path.join(bin, 'uname'),
        '#!/bin/sh\ncase "$1" in -s) echo Linux;; -m) echo "${HUB_TEST_MACHINE:-x86_64}";; esac\n',
        { mode: 0o755 },
    );
    const hash = createHash('sha256').update(payload).digest('hex');
    await writeFile(
        path.join(bin, 'curl'),
        `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2), url = args.at(-1), root = process.env.HUB_TEST_DOWNLOAD_ROOT;
fs.appendFileSync(root + '/requests', url + '\\n');
const name = 'Diagnostic-Hub-linux-x64.AppImage';
let content;
if (url.includes('/releases?')) {
    content = JSON.stringify([{prerelease:true, assets:[{browser_download_url:'https://github.com/brucerry/embedded-linux-diagnostic-hub/releases/download/v0.1.0/' + name}]}]);
} else if (url.includes('/releases/tags/')) {
    content = JSON.stringify({tag_name:'v0.1.0', draft:false, target_commitish:'a'.repeat(40)});
} else if (url.endsWith('/linux-build-info.json')) {
    content = JSON.stringify({version:'0.1.0', platform:'linux', arch:'x64', commit:'a'.repeat(40), assets:{[name]:'${hash}'}});
} else if (url.endsWith('.sha256')) {
    content = (process.env.HUB_TEST_CORRUPT ? '0'.repeat(64) : '${hash}') + '  ' + name + '\\n';
} else content = fs.readFileSync(root + '/payload');
if (args.includes('--output')) fs.writeFileSync(args[args.indexOf('--output') + 1], content);
else process.stdout.write(content);
const writeOut = args.indexOf('--write-out');
if (writeOut !== -1) {
    if (args[writeOut + 1] !== '%{http_code}') throw Error('Unsupported mock curl write-out format');
    process.stdout.write('200');
}
`,
        { mode: 0o755 },
    );
    for (const [tool, body] of Object.entries({
        zenity: 'printf "%s\\n" "Save portable package and Open"',
        kdialog: 'exit 255',
        setsid: '[ "$1" != --wait ] || shift\nexec "$@"',
    }))
        await writeFile(path.join(bin, tool), '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
    for (const tool of ['sudo', 'pkexec', 'su'])
        await writeFile(path.join(bin, tool), '#!/bin/sh\nexit 99\n', { mode: 0o755 });
    return {
        root,
        payload,
        run: (extra: string[] = [], env: Record<string, string> = {}) =>
            custody.run(() =>
                spawnSync(
                    'bash',
                    [launcher, '--directory', path.join(root, 'download'), ...extra],
                    {
                        encoding: 'utf8',
                        timeout: 60_000,
                        maxBuffer: 1024 * 1024,
                        input: '',
                        env: {
                            ...process.env,
                            PATH: bin + path.delimiter + process.env.PATH,
                            DISPLAY: ':99',
                            HUB_TEST_DOWNLOAD_ROOT: root,
                            HUB_TEST_LAUNCH_MARKER: path.join(root, 'launched'),
                            ...env,
                        },
                    },
                ),
            ),
        close: () => closeFixture(root, custody, t),
    };
}

test(
    'Linux download-and-run selects engineering previews, verifies source and bytes, and opens only with mocked explicit consent',
    { skip: process.platform !== 'linux' },
    async (t) => {
        const item = await fixture(t);
        try {
            const result = item.run();
            assert.equal(result.status, 0, result.stderr);
            assert.equal(
                await readFile(
                    path.join(item.root, 'download/Diagnostic-Hub-linux-x64.AppImage'),
                    'utf8',
                ),
                item.payload,
            );
            assert.equal(
                await readFile(path.join(item.root, 'launched'), 'utf8'),
                '--appimage-extract-and-run',
            );
            assert.match(result.stdout, /Saved verified v0.1.0/);
            assert.match(result.stdout, /Source: a{40}/);
        } finally {
            await item.close();
        }
    },
);

test(
    'Linux downloader rejects corrupt bytes without replacing the last verified executable',
    { skip: process.platform !== 'linux' },
    async (t) => {
        const item = await fixture(t);
        try {
            assert.equal(item.run(['--download-only']).status, 0);
            const result = item.run([], { HUB_TEST_CORRUPT: '1' });
            assert.notEqual(result.status, 0);
            assert.match(result.stderr, /checksum mismatch/);
            assert.equal(
                await readFile(
                    path.join(item.root, 'download/Diagnostic-Hub-linux-x64.AppImage'),
                    'utf8',
                ),
                item.payload,
            );
            await assert.rejects(readFile(path.join(item.root, 'launched')));
        } finally {
            await item.close();
        }
    },
);

test(
    'unsupported Linux architecture and unsafe version tags fail before network requests',
    { skip: process.platform !== 'linux' },
    async (t) => {
        const item = await fixture(t);
        try {
            assert.notEqual(item.run(['--download-only'], { HUB_TEST_MACHINE: 'i686' }).status, 0);
            assert.notEqual(item.run(['--version', '../../escape', '--download-only']).status, 0);
            await assert.rejects(readFile(path.join(item.root, 'requests')));
        } finally {
            await item.close();
        }
    },
);

test(
    'Linux prerequisite launcher reports missing packages and does not install silently',
    { skip: process.platform !== 'linux' },
    async (t) => {
        const root = await mkdtemp(path.join(tmpdir(), 'hub-prerequisite-test-'));
        const custody = downloaderTestCustody();
        try {
            const bin = path.join(root, 'bin');
            await mkdir(bin);
            await writeFile(path.join(root, 'AppRun'), await readFile(linuxLauncher));
            await writeFile(path.join(root, 'diagnostic-hub'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
            await writeFile(
                path.join(bin, 'ldd'),
                '#!/bin/sh\necho "libnss3.so => not found"; exit 1\n',
                { mode: 0o755 },
            );
            await writeFile(
                path.join(bin, 'apt-get'),
                '#!/bin/sh\necho "$*" > "$HUB_TEST_INSTALL_MARKER"\n',
                { mode: 0o755 },
            );
            await writeFile(
                path.join(bin, 'sudo'),
                '#!/bin/sh\necho forbidden > "$HUB_TEST_INSTALL_MARKER"; exit 99\n',
                { mode: 0o755 },
            );
            // A new Linux session prevents inheriting a controlling terminal; pipes alone do not.
            const options = {
                detached: true,
                stdio: 'pipe' as const,
                input: '',
                timeout: 10_000,
                maxBuffer: 1024 * 1024,
                encoding: 'utf8' as const,
                env: {
                    ...process.env,
                    PATH: bin + path.delimiter + process.env.PATH,
                    HUB_TEST_INSTALL_MARKER: path.join(root, 'installed'),
                },
            };
            const result = custody.run(() =>
                spawnSync('bash', [path.join(root, 'AppRun')], options),
            );
            assert.notEqual(result.status, 0);
            assert.match(result.stderr, /libnss3.so/);
            assert.match(result.stderr, /sudo apt-get install libnss3/);
            assert.match(
                result.stderr,
                /Only package installation may need administrator approval/,
            );
            await assert.rejects(readFile(path.join(root, 'installed')));
        } finally {
            await closeFixture(root, custody, t);
        }
    },
);

test(
    'the Linux downloader rejects macOS before any download or prerequisite operation',
    { skip: process.platform !== 'darwin' },
    () => {
        const custody = downloaderTestCustody();
        const result = custody.run(() =>
            spawnSync('bash', [launcher, '--version', 'v0.2.0', '--download-only'], {
                encoding: 'utf8',
                timeout: 5000,
                maxBuffer: 1024 * 1024,
            }),
        );
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /requires Linux x86_64/);
    },
);
