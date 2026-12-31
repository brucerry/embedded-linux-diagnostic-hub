import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import path from 'node:path';
import { ProcessSampler } from './memory-resource-processes.ts';
import { serveArchive } from '../shipping-web.mts';
import { stagedAssetHash } from './staged-workload.ts';

type Engine = 'chromium' | 'firefox' | 'webkit';
type Observation = {
    phase: string;
    trusted?: boolean;
    visibility: string;
    facts: Record<string, number | boolean>;
    state: string;
};
export async function passiveVisibility(
    engine: Engine,
    binary: string,
    profileRoot: string,
    webZip: string,
    sha256: string,
) {
    assert.equal(process.platform, 'linux');
    assert.ok(process.getuid!() > 0 && /^:\d+(\.\d+)?$/.test(process.env.DISPLAY ?? ''));
    const code = (
        await build({
            entryPoints: ['tests/fixtures/shipping-visible-frame.ts'],
            bundle: true,
            write: false,
        })
    ).outputFiles[0].text;
    const id = 'Hub-' + randomUUID();
    const rows: Observation[] = [];
    let failure: unknown;
    const directory = await fs.mkdtemp(path.join(profileRoot, 'visibility-'));
    const profile = path.join(directory, 'profile');
    await fs.mkdir(profile);
    if (engine === 'firefox')
        await fs.writeFile(
            path.join(profile, 'user.js'),
            [
                'user_pref("browser.shell.checkDefaultBrowser",false);',
                'user_pref("browser.aboutwelcome.enabled",false);',
                'user_pref("datareporting.policy.dataSubmissionPolicyBypassNotification",true);',
                'user_pref("browser.startup.homepage_override.mstone","ignore");',
                'user_pref("browser.tabs.warnOnClose",false);',
                'user_pref("app.update.auto",false);',
            ].join('\n'),
        );
    const server = await serveArchive(webZip, sha256, async (req, res) => {
        try {
            if (req.url === '/controller/' + id + '.js')
                return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(code);
            assert.equal(req.url, '/controller/' + id);
            if (req.method === 'POST') {
                assert.equal(req.headers.origin, server.origin);
                assert.ok(rows.length < 4);
                let raw = '';
                for await (const chunk of req) {
                    raw += chunk;
                    assert.ok(raw.length <= 2048);
                }
                const row = JSON.parse(raw);
                assert.equal(row.phase, ['ready', 'hidden', 'restored', 'closed'][rows.length]);
                rows.push(row);
                return res.end('ok');
            }
            assert.equal(req.method, 'GET');
            res.writeHead(200, { 'Content-Type': 'text/html' }).end(
                '<!doctype html><html><title>' +
                    id +
                    '</title><body><iframe style="width:1200px;height:840px"></iframe><script src="/controller/' +
                    id +
                    '.js"></script></body></html>',
            );
        } catch (error) {
            failure ??= error;
            res.writeHead(400).end();
        }
    });
    const url = server.origin + '/controller/' + id;
    const args =
        engine === 'firefox'
            ? ['-new-instance', '-no-remote', '-profile', profile, url]
            : engine === 'chromium'
              ? [
                    '--no-first-run',
                    '--no-default-browser-check',
                    '--disable-background-networking',
                    '--user-data-dir=' + profile,
                    '--app=' + url,
                ]
              : ['--profile-dir=' + profile, url];
    const { PATH, DISPLAY, XAUTHORITY, LANG, LC_ALL } = process.env;
    const child = spawn(binary, args, {
        detached: true,
        env: {
            PATH,
            DISPLAY,
            XAUTHORITY,
            LANG,
            LC_ALL,
            HOME: directory,
            XDG_CONFIG_HOME: directory,
            XDG_DATA_HOME: directory,
            XDG_CACHE_HOME: directory,
        },
        stdio: 'ignore',
    });
    const exit = once(child, 'close');
    void exit.catch(() => {});
    const sampler = new ProcessSampler([child.pid!]);
    const bounded = async (phase: string) => {
        const deadline = performance.now() + 40000;
        for (;;) {
            if (failure) throw failure;
            assert.ok(
                child.exitCode === null &&
                    child.signalCode === null &&
                    performance.now() < deadline,
                'Visibility check stopped at ' + phase,
            );
            if (rows.some((row) => row.phase === phase)) return;
            await wait(80);
        }
    };
    const wm = (...values: string[]) =>
        execFileSync('xdotool', values, {
            encoding: 'utf8',
            timeout: 4000,
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
    try {
        await sampler.sample();
        await bounded('ready');
        const handle = wm('search', '--onlyvisible', '--name', id);
        assert.match(handle, /^[1-9]\d+$/);
        const pid = Number(wm('getwindowpid', handle));
        const active = await sampler.sample();
        const view = active.find((p) => p.pid === pid && p.state === 'running');
        assert.ok(view, 'Only control the private test window of the launched process.');
        const mounted = await fs.realpath('/proc/' + pid + '/exe');
        const executable = await stagedAssetHash(mounted);
        const sameWindow = async () => {
            assert.equal(Number(wm('getwindowpid', handle)), pid);
            assert.ok(
                (await sampler.sample()).some(
                    (p) => p.pid === pid && p.state === 'running' && p.created === view.created,
                ),
            );
        };
        await sameWindow();
        wm('windowminimize', handle);
        await bounded('hidden');
        await sameWindow();
        wm('windowactivate', handle);
        await bounded('closed');
        await sameWindow();
        assert.deepEqual(
            rows.map((row) => row.visibility),
            ['visible', 'hidden', 'visible', 'visible'],
        );
        assert.ok(rows[1].trusted && rows[2].trusted);
        assert.match(rows[0].state, /Run 1 .*Step 1/);
        assert.deepEqual(rows[0].facts, {
            writes: 1,
            sent: 17,
            produced: 64,
            remaining: 0,
            promptPending: true,
            promptHeld: true,
            generation: 1,
            readerActive: true,
            writerActive: true,
            opens: 1,
            closes: 0,
        });
        for (const row of rows.slice(1, 3)) {
            assert.equal(row.state, rows[0].state);
            assert.deepEqual(row.facts, rows[0].facts);
        }
        assert.match(rows[3].state, /Flow finished/);
        assert.deepEqual(rows[3].facts, {
            ...rows[0].facts,
            generation: 3,
            produced: 81,
            promptPending: false,
            promptHeld: false,
            readerActive: false,
            writerActive: false,
            closes: 1,
        });
        execFileSync('wmctrl', ['-i', '-c', handle], { timeout: 4000 });
        const observedExit = await Promise.race([exit, wait(18000, null, { ref: false })]);
        assert.deepEqual(observedExit, [0, null]);
        for (let i = 0; i < 100 && (await sampler.sample()).some((p) => p.state === 'running'); i++)
            await wait(60);
        await sampler.assertExited();
        if (failure) throw failure;
        return {
            engine,
            archive: server.archive,
            rows,
            host: { pid, created: view.created, executable },
            observedExit,
            retired: await sampler.sample(),
        };
    } finally {
        if (child.pid && child.exitCode === null && child.signalCode === null) {
            try {
                process.kill(-child.pid, 'SIGTERM');
            } catch {}
            await Promise.race([exit, wait(5000, null, { ref: false })]);
        }
        await server.close();
        await sampler.assertExited();
        await fs.rm(directory, { recursive: true, force: true, maxRetries: 3 });
    }
}
