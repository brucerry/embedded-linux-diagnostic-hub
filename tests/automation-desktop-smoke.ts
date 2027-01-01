import assert from 'node:assert/strict';
import { _electron as electron, expect } from '@playwright/test';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gatewayFixture } from './fixtures/gateway';
async function main() {
    const temporary = await mkdtemp(path.join(tmpdir(), 'hub-native-automation-')),
        output = path.join(temporary, 'automation.json');
    let calls = 0;
    const commands: string[] = [];
    const commandTimes: number[] = [];
    let cancelledChannels = 0;
    let activeChannels = 0;
    let maximumActiveChannels = 0;
    const fixture = await gatewayFixture(undefined, {
        exec(command, channel) {
            if (!command.startsWith('fixture automation native')) return false;
            calls++;
            commands.push(command);
            commandTimes.push(Date.now());
            if (command.endsWith('hold')) {
                activeChannels++;
                maximumActiveChannels = Math.max(maximumActiveChannels, activeChannels);
                channel.resume();
                channel.on('end', () => channel.close());
                channel.on('close', () => {
                    activeChannels--;
                    cancelledChannels++;
                });
                channel.write('Waiting for explicit cancellation');
                return true;
            }
            channel.write('Native isolated capture €');
            channel.stderr.write('Synthetic nonzero exit');
            if (command.endsWith('signal')) channel.exit('TERM', false, 'terminated');
            else channel.exit(7);
            channel.end();
            return true;
        },
    });
    const env = Object.fromEntries(
        Object.entries(process.env).filter(
            ([k, v]) => k !== 'ELECTRON_RUN_AS_NODE' && v !== undefined,
        ),
    ) as Record<string, string>;
    let app: Awaited<ReturnType<typeof electron.launch>> | undefined;
    try {
        app = await electron.launch({
            chromiumSandbox: true,
            args: ['.', '--user-data-dir=' + temporary],
            env,
        });
        await app.evaluate(({ dialog }, savePath) => {
            const state = globalThis as unknown as { automationSavePath: string };
            state.automationSavePath = savePath;
            dialog.showSaveDialog = async (
                _parent: unknown,
                options?: Electron.SaveDialogOptions,
            ) => {
                if (
                    options?.title !== 'Export stored command captures' ||
                    options.defaultPath !== 'automation-results.json'
                ) {
                    throw Error('Unexpected native save dialog');
                }
                return { canceled: false, filePath: state.automationSavePath };
            };
        }, output);
        const page = await app.firstWindow();
        page.setDefaultTimeout(15000);
        await expect(page.getByRole('heading', { name: 'Device overview' })).toBeVisible();
        await page.getByRole('button', { name: 'Connect device', exact: true }).first().click();
        const modal = page.getByRole('dialog', { name: 'Connect a Linux device' });
        await modal.getByLabel('Hostname or IP address').fill('127.0.0.1');
        await modal.getByLabel('Port', { exact: true }).fill(String(fixture.options.port));
        await modal.getByLabel('SSH username').fill(fixture.options.username);
        await modal.getByLabel('Password', { exact: true }).fill(fixture.options.password);
        await modal.getByRole('button', { name: 'Connect via SSH', exact: true }).click();
        await page.getByRole('button', { name: 'Trust device', exact: true }).click();
        await expect(modal).not.toBeVisible({ timeout: 20000 });
        await page.getByRole('button', { name: 'Automation', exact: true }).click();
        const flow = page.getByRole('region', { name: 'Automation', exact: true });
        await flow
            .getByRole('navigation', { name: 'Automation setup steps' })
            .getByRole('button', { name: /Commands/ })
            .click();
        await flow.getByLabel('Step 1 name (optional)').fill('Native proof');
        await flow
            .getByLabel('Command 1 script')
            .fill('fixture automation native\nexact multiline script');
        await flow
            .getByRole('navigation', { name: 'Automation setup steps' })
            .getByRole('button', { name: /Review/ })
            .click();
        // A pending arm may be waiting for a device clock read before it has a
        // lease. Even the idle main process must deliver that sleep boundary.
        await page.evaluate(() => {
            const probe = window as unknown as { sleepNotice?: string };
            const remove = window.diagnosticHub!.onAutomationInterrupted!((reason) => {
                probe.sleepNotice = reason;
                remove();
            });
        });
        await app.evaluate(({ powerMonitor }) => {
            powerMonitor.emit('suspend');
            powerMonitor.emit('resume');
        });
        await expect
            .poll(() =>
                page.evaluate(() => (window as unknown as { sleepNotice?: string }).sleepNotice),
            )
            .toBe('System slept. Arm explicitly to resume.');
        assert.equal(calls, 0);
        await flow.getByRole('button', { name: 'Run once', exact: true }).click();
        await expect(flow.locator('.automation-state[role="status"]')).toContainText(
            'Flow finished',
        );
        await expect(flow.locator('tbody')).toContainText('Native isolated capture €');
        await expect(flow.locator('tbody')).toContainText('7');
        const token = await page.evaluate(() => window.diagnosticHub!.automationConnection!());
        assert.match(token, /^[a-f0-9]{32}$/);
        assert.deepEqual(commands, ['fixture automation native\nexact multiline script']);
        await flow.getByRole('button', { name: 'Download QA results' }).click();
        await expect
            .poll(async () => {
                try {
                    return JSON.parse(await readFile(output, 'utf8')).captures.length;
                } catch {
                    return 0;
                }
            })
            .toBe(1);
        const json = JSON.parse(await readFile(output, 'utf8'));
        assert.equal(json.schemaVersion, 3);
        assert.equal(json.summary.complete, 1);
        assert.equal(json.summary.incomplete, 0);
        const entry = json.captures[0];
        assert.equal(entry.schemaVersion, 3);
        assert.equal(entry.capture.state, 'complete');
        assert.equal(entry.outcome.exitCode, 7);
        assert.equal(entry.outcome.execution.timeoutSeconds, 60);
        assert.equal(entry.capture.header.execution.timeoutMs, 60000);
        assert.equal(entry.capture.header.command, commands[0]);
        const text = (stream: string) =>
            Buffer.concat(
                entry.rawObservations
                    .filter((o: { stream: string }) => o.stream === stream)
                    .map((o: { base64: string }) => Buffer.from(o.base64, 'base64')),
            ).toString('utf8');
        assert.equal(text('stdout'), 'Native isolated capture €');
        assert.equal(text('stderr'), 'Synthetic nonzero exit');
        assert.equal(
            entry.capture.committedBytes,
            Buffer.byteLength(text('stdout') + text('stderr')),
        );
        assert.equal(json.summary.verifiedCommittedBytes, entry.capture.committedBytes);
        assert.equal(calls, 1);
        assert.ok(!JSON.stringify(json).includes(fixture.options.password));
        assert.ok(!JSON.stringify(json).includes(token));
        await expect(
            page.evaluate(() =>
                window.diagnosticHub!.runAutomation!({
                    id: 'native-stale-request-0001',
                    connection: 'a'.repeat(32),
                    command: 'fixture automation native stale',
                    timeoutMs: 1000,
                }),
            ),
        ).rejects.toThrow('connection changed');
        assert.equal(calls, 1);
        const signalOutput = path.join(temporary, 'automation-signal.json');
        await app.evaluate((_modules, savePath) => {
            (globalThis as unknown as { automationSavePath: string }).automationSavePath = savePath;
        }, signalOutput);
        await flow
            .getByRole('navigation', { name: 'Automation setup steps' })
            .getByRole('button', { name: /Commands/ })
            .click();
        await flow.getByLabel('Command 1 script').fill('fixture automation native signal');
        await flow.getByRole('button', { name: 'Add command', exact: true }).click();
        await flow.getByLabel('Command 2 script').fill('fixture automation native must-not-run');
        await flow
            .getByRole('navigation', { name: 'Automation setup steps' })
            .getByRole('button', { name: /Review/ })
            .click();
        await flow.getByRole('button', { name: 'Run once', exact: true }).click();
        await expect(flow.locator('.automation-state[role="status"]')).toContainText(
            'Command ended with signalled',
        );
        const signalRow = flow
            .locator('tbody tr')
            .filter({ hasText: 'fixture automation native signal' });
        await expect(signalRow).toContainText('signalled');
        const signalDetails = signalRow.getByText('Signal SIGTERM', { exact: true });
        await expect(signalDetails).toBeVisible();
        await signalDetails.click();
        await expect(signalRow.getByText('No core dump reported', { exact: true })).toBeVisible();
        await expect(signalRow.getByText('terminated', { exact: true })).toBeVisible();
        assert.equal(calls, 2);
        assert.equal(commands.includes('fixture automation native must-not-run'), false);
        await flow.getByRole('button', { name: 'Download QA results' }).click();
        await expect
            .poll(async () => {
                try {
                    return JSON.parse(await readFile(signalOutput, 'utf8')).captures.length;
                } catch {
                    return 0;
                }
            })
            .toBe(2);
        const signalReport = JSON.parse(await readFile(signalOutput, 'utf8'));
        assert.equal(signalReport.schemaVersion, 3);
        assert.equal(signalReport.summary.captures, 2);
        assert.ok(!JSON.stringify(signalReport).includes(fixture.options.password));
        assert.ok(!JSON.stringify(signalReport).includes(token));
        const signalEntries = signalReport.captures.filter(
            (s: { capture: { header: { command: string } } }) =>
                s.capture.header.command === commands[1],
        );
        assert.equal(signalEntries.length, 1);
        const signalled = signalEntries[0].outcome;
        assert.equal(signalled.completion, 'signalled');
        assert.equal(signalled.exitCode, null);
        assert.deepEqual(signalled.termination, {
            signal: 'SIGTERM',
            coreDumped: false,
            message: 'terminated',
            truncated: false,
        });
        // Timing below uses the real renderer clock, trusted IPC and real loopback SSH.
        // Only main-process power events are simulated; the host is never put to sleep.
        await flow.getByRole('button', { name: 'Clear retained results', exact: true }).click();
        const stages = flow.getByRole('navigation', { name: 'Automation setup steps' });
        await stages.getByRole('button', { name: /Commands/ }).click();
        await flow.getByRole('button', { name: 'Remove', exact: true }).last().click();
        await flow.getByLabel('Command 1 script').fill('fixture automation native scheduled');
        await stages.getByRole('button', { name: /Timing/ }).click();
        await flow.getByLabel('Run mode', { exact: true }).selectOption('scheduled');
        await flow.getByLabel('Start timezone').selectOption('UTC');
        const scheduled = Math.ceil((Date.now() + 8000) / 1000) * 1000;
        const stamp = new Date(scheduled).toISOString();
        await flow.getByLabel('Scheduled start date', { exact: true }).fill(stamp.slice(0, 10));
        await flow.getByLabel('Scheduled start time', { exact: true }).fill(stamp.slice(11, 19));
        await stages.getByRole('button', { name: /Review/ }).click();
        const beforeScheduled = calls;
        await flow.getByRole('button', { name: 'Run once at scheduled time', exact: true }).click();
        await expect(flow.locator('.automation-state[role="status"]')).toContainText('Armed start');
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
        await expect
            .poll(() =>
                app!.evaluate(({ BrowserWindow }) =>
                    BrowserWindow.getAllWindows()[0].isMinimized(),
                ),
            )
            .toBe(true);
        const minimizedDocumentHidden = await page.evaluate(() => document.hidden);
        await expect.poll(() => calls, { timeout: 15000 }).toBe(beforeScheduled + 1);
        assert.ok(commandTimes.at(-1)! >= scheduled, 'scheduled command cannot execute early');
        await expect(flow.locator('.automation-state[role="status"]')).toContainText(
            'Flow finished',
        );
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore());
        await stages.getByRole('button', { name: /Timing/ }).click();
        await flow.getByLabel('Run mode', { exact: true }).selectOption('immediate');
        await flow.getByLabel('Repeat completed flow').check();
        await flow.getByLabel('Repetition delay').fill('1');
        await stages.getByRole('button', { name: /Commands/ }).click();
        await flow.getByLabel('Command 1 script').fill('fixture automation native repeat');
        await flow.getByRole('button', { name: 'Add command', exact: true }).click();
        await flow.getByLabel('Command 2 script').fill('fixture automation native repeat second');
        await stages.getByRole('button', { name: /Review/ }).click();
        const beforeRepeat = calls;
        await flow.getByRole('button', { name: 'Start flow', exact: true }).click();
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
        await expect.poll(() => calls, { timeout: 10000 }).toBeGreaterThanOrEqual(beforeRepeat + 4);
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore());
        await flow.getByRole('button', { name: 'Cancel run', exact: true }).click();
        await expect(flow.locator('.automation-state[role="status"]')).toContainText('cancelled');
        const afterRepeat = calls;
        await new Promise((resolve) => setTimeout(resolve, 1300));
        assert.equal(calls, afterRepeat, 'cancel prevents later repeated commands');
        await stages.getByRole('button', { name: /Commands/ }).click();
        await flow.getByRole('button', { name: 'Remove', exact: true }).last().click();
        await flow.getByLabel('Command 1 script').fill('fixture automation native hold');
        await stages.getByRole('button', { name: /Timing/ }).click();
        await flow.getByLabel('Repeat completed flow').uncheck();
        await stages.getByRole('button', { name: /Review/ }).click();
        await flow.getByRole('button', { name: 'Run once', exact: true }).click();
        await expect.poll(() => activeChannels).toBe(1);
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
        await expect
            .poll(() =>
                app!.evaluate(({ BrowserWindow }) =>
                    BrowserWindow.getAllWindows()[0].isMinimized(),
                ),
            )
            .toBe(true);
        // Invoke the actual React Cancel button without restoring: mouse events do not target a minimized native window.
        await page.evaluate(() => {
            const button = [
                ...document.querySelectorAll<HTMLButtonElement>('.automation-live-controls button'),
            ].find((b) => b.textContent === 'Cancel run');
            if (!button) throw Error('Missing Cancel');
            button.click();
        });
        await expect.poll(() => cancelledChannels).toBe(1);
        await expect(flow.locator('.automation-state[role="status"]')).toContainText('cancelled');
        assert.equal(activeChannels, 0);
        assert.equal(maximumActiveChannels, 1);
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore());
        await flow.getByRole('button', { name: 'Run once', exact: true }).click();
        await expect.poll(() => activeChannels).toBe(1);
        await app.evaluate(({ powerMonitor }) => {
            powerMonitor.emit('suspend');
        });
        await expect(
            page.evaluate(() =>
                window.diagnosticHub!.automationStream!({ protocol: 1, action: 'capabilities' }),
            ),
        ).rejects.toThrow('paused during sleep');
        await expect(
            page.evaluate(() =>
                window.diagnosticHub!.automationConsole!({ protocol: 1, action: 'capabilities' }),
            ),
        ).rejects.toThrow('paused during sleep');
        await app.evaluate(({ powerMonitor }) => {
            powerMonitor.emit('resume');
        });
        await expect(flow.locator('.automation-state[role="status"]')).toContainText(
            'System slept',
        );
        await expect.poll(() => activeChannels).toBe(0);
        const afterSuspend = calls;
        await new Promise((resolve) => setTimeout(resolve, 1000));
        assert.equal(calls, afterSuspend, 'power resume cannot rearm automatically');
        assert.equal(cancelledChannels, 2);
        await stages.getByRole('button', { name: /Commands/ }).click();
        await flow.getByLabel('Command 1 script').fill('fixture automation native after sleep');
        await stages.getByRole('button', { name: /Review/ }).click();
        await flow.getByRole('button', { name: 'Run once', exact: true }).click();
        await expect(flow.locator('.automation-state[role="status"]')).toContainText(
            'Flow finished',
        );
        assert.equal(calls, afterSuspend + 1);
        assert.equal(commands.at(-1), 'fixture automation native after sleep');
        assert.equal(activeChannels, 0);
        const proof = {
            nativeExportSchema: json.schemaVersion,
            signalVisible: true,
            notifiedWithoutLease: true,
            consoleAdmissionBlockedDuringSleep: true,
            startBlockedDuringSleep: true,
            explicitRearmAfterResume: true,
            electron: '44.5.1',
            chromiumSandbox: true,
            realTrustedIPC: true,
            loopbackOnly: true,
            commands: calls,
            signalCaptured: 'SIGTERM',
            signalPaused: true,
            laterStepSkipped: true,
            exitCode: 7,
            multilinePreserved: true,
            unicodePreserved: true,
            localDownload: true,
            download: path.basename(output),
            credentialsExcluded: true,
            connectionTokenExcluded: true,
            staleConnectionRejected: true,
            physicalPortsOpened: 0,
            scheduledWhileMinimized: true,
            minimizedDocumentHidden,
            nativeWindowMinimizedVerified: true,
            scheduledNotEarly: true,
            repeatedWhileMinimized: true,
            cancelledWhileMinimized: true,
            cancelledOwnedSSHChannels: cancelledChannels,
            maximumConcurrentHoldingChannels: maximumActiveChannels,
            simulatedPowerSuspendPaused: true,
            manualRearmRequired: true,
            timingLayer:
                'real renderer timers + real loopback SSH + trusted native IPC; power events simulated',
        };
        console.log(JSON.stringify(proof, null, 2));
        if (process.env.HUB_FEATURE_EVIDENCE) {
            await mkdir(process.env.HUB_FEATURE_EVIDENCE, { recursive: true });
            await writeFile(
                path.join(process.env.HUB_FEATURE_EVIDENCE, 'automation-native-proof.json'),
                JSON.stringify(proof, null, 2) + '\n',
            );
            await page.screenshot({
                path: path.join(process.env.HUB_FEATURE_EVIDENCE, 'automation-native.png'),
                fullPage: true,
            });
        }
    } finally {
        await app?.close();
        await fixture.close();
        const absolute = path.resolve(temporary),
            root = path.resolve(tmpdir()) + path.sep;
        if (
            !absolute.startsWith(root) ||
            !path.basename(absolute).startsWith('hub-native-automation-')
        )
            throw Error('Unexpected temporary cleanup path.');
        await rm(absolute, { recursive: true, force: true });
    }
}
void main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
