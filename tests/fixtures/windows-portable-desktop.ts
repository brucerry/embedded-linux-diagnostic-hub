import assert from 'node:assert/strict';
import { chromium, expect, type ElectronApplication } from '@playwright/test';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import {
    armWindowsExitObserver,
    normalQuitExpression,
    portableIdentity,
    portableInspectorEvaluate,
    reservePortableDebugPort,
    waitPortableDebugger,
} from '../windows-portable-inspector';

export type DesktopProbe = Pick<
    ElectronApplication,
    'evaluate' | 'firstWindow' | 'process' | 'close'
>;

/** The NSIS portable wrapper does not relay the debugger lines Playwright launch waits for. */
export async function launchWindowsPortableDesktop(options: {
    executable: string;
    version: string;
    profile: string;
    env: Record<string, string>;
}): Promise<DesktopProbe> {
    assert.equal(process.platform, 'win32');
    assert.ok(path.isAbsolute(options.executable) && path.isAbsolute(options.profile));
    const [executable, profile] = await Promise.all([
        realpath(options.executable),
        realpath(options.profile),
    ]);
    assert.equal(path.basename(executable), 'Diagnostic-Hub.exe');
    const env = Object.fromEntries(
        Object.entries(options.env).filter(
            ([key]) => !/^(?:ELECTRON_RUN_AS_NODE|NODE_OPTIONS|PORTABLE_EXECUTABLE_.+)$/i.test(key),
        ),
    );
    const nodeEndpoint = await reservePortableDebugPort();
    let browserPort: number;
    try {
        const endpoint = await reservePortableDebugPort();
        browserPort = endpoint.port;
        await endpoint.release();
    } finally {
        await nodeEndpoint.release();
    }
    const started = Date.now();
    const wrapper = spawn(
        executable,
        [
            '--user-data-dir=' + profile,
            '--inspect=127.0.0.1:' + nodeEndpoint.port,
            '--remote-debugging-address=127.0.0.1',
            '--remote-debugging-port=' + browserPort,
        ],
        { env, shell: false, stdio: 'ignore' },
    );
    let exited: { code: number | null; signal: NodeJS.Signals | null } | undefined;
    let spawnFailed = false;
    wrapper.once('error', () => {
        spawnFailed = true;
    });
    wrapper.once('close', (code, signal) => {
        exited = { code, signal };
    });
    assert.ok(wrapper.pid);
    const premature = () => spawnFailed || exited !== undefined;
    let browser: Awaited<ReturnType<typeof chromium.connectOverCDP>> | undefined;
    let quit: (() => Promise<void>) | undefined;
    try {
        const inspector = await waitPortableDebugger(
            'native runtime',
            nodeEndpoint.port,
            'inspector',
            premature,
        );
        const main = await portableIdentity(inspector, options.version, executable, wrapper.pid);
        assert.equal(
            (
                await realpath(
                    await portableInspectorEvaluate<string>(
                        inspector,
                        'require("electron").app.getPath("userData")',
                    ),
                )
            ).toLowerCase(),
            profile.toLowerCase(),
            'Portable inspector selected a different profile.',
        );
        const lastStart = Date.now();
        let joined: Promise<void> | undefined;
        quit = () =>
            (joined ??= (async () => {
                const verifyExit = await armWindowsExitObserver(main, started, lastStart);
                try {
                    const requested = await portableInspectorEvaluate(
                        inspector,
                        normalQuitExpression,
                    );
                    assert.equal(requested, true);
                    await expect
                        .poll(() => exited, { timeout: 15000 })
                        .toEqual({ code: 0, signal: null });
                } finally {
                    await verifyExit();
                }
            })());
        const evaluate: DesktopProbe['evaluate'] = <Result>(
            body:
                | string
                | ((electron: typeof import('electron'), arg: never) => Result | Promise<Result>),
            arg?: unknown,
        ) =>
            portableInspectorEvaluate<Result>(
                inspector,
                typeof body === 'string'
                    ? body
                    : `(${body.toString()})(require("electron"),${JSON.stringify(arg) ?? 'undefined'})`,
                256 * 1024,
            );
        const browserURL = await waitPortableDebugger(
            'native runtime',
            browserPort,
            'browser',
            premature,
        );
        browser = await chromium.connectOverCDP(browserURL, { timeout: 15000 });
        const pages = () =>
            browser!
                .contexts()
                .flatMap((context) =>
                    context.pages().filter((page) => page.url() === 'app://bundle/index.html'),
                );
        await expect.poll(() => pages().length, { timeout: 15000 }).toBe(1);
        const [page] = pages();
        await page.waitForLoadState('domcontentloaded', { timeout: 15000 });
        assert.equal(page.url(), 'app://bundle/index.html');
        const marker = '__hubPortableProbe_' + randomUUID().replaceAll('-', '');
        await evaluate(
            ({ BrowserWindow }, key) =>
                BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(
                    'globalThis[' + JSON.stringify(key) + '] = true',
                ),
            marker,
        );
        try {
            assert.equal(
                await page.evaluate((key) => (globalThis as Record<string, unknown>)[key], marker),
                true,
                'The browser endpoint does not belong to the verified portable main process.',
            );
        } finally {
            await evaluate(
                ({ BrowserWindow }, key) =>
                    BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(
                        'delete globalThis[' + JSON.stringify(key) + ']',
                    ),
                marker,
            );
        }
        return {
            evaluate,
            firstWindow: async () => page,
            process: () => wrapper,
            async close() {
                try {
                    await quit!();
                } finally {
                    if (browser?.isConnected()) await browser.close();
                    wrapper.unref();
                }
            },
        };
    } catch (error) {
        try {
            if (quit) await quit();
        } catch (retirement) {
            throw new AggregateError(
                [error, retirement],
                'Portable attachment and retirement failed.',
            );
        } finally {
            if (browser?.isConnected()) await browser.close();
            wrapper.unref();
        }
        throw error;
    }
}
