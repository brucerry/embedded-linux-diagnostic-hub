import assert from 'node:assert/strict';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { _electron } from '@playwright/test';
import { frameCrc } from '../../shared/capture-store';

type CaptureMetrics = { bytes: number; frames: number; writeMs: number; readMs: number };
type CaptureFixture = { MiB: number; crc32: string };

function parseRss(status: string) {
    const match = /^VmRSS:\s+(\d+)\s+kB$/m.exec(status);
    assert.ok(match);
    return Number(match[1]);
}
async function rss(pid: number) {
    assert.ok(Number.isInteger(pid) && pid > 1);
    const s = await readFile('/proc/' + pid + '/stat', 'utf8');
    const tick = s.slice(s.lastIndexOf(')') + 2).split(' ')[19];
    assert.match(tick, /^\d+$/);
    return { tick, rssKiB: parseRss(await readFile('/proc/' + pid + '/status', 'utf8')) };
}

async function run() {
    const app = await _electron.launch({
        executablePath: process.env.HUB_TEST_EXECUTABLE!,
        chromiumSandbox: true,
        args: ['--ozone-platform=x11', '--user-data-dir=' + process.env.HUB_TEST_WORK + '/profile'],
        env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: '1' },
    });
    try {
        const page = await app.firstWindow();
        await page.getByRole('heading',{name:'Device overview'}).waitFor({timeout:20000});
        assert.equal(new URL(page.url()).protocol,'app:');
        const role = await app.evaluate(({app,BrowserWindow})=>({
            packaged:app.isPackaged,sandbox:!process.argv.includes('--no-sandbox'),
            main:process.pid,renderer:BrowserWindow.getAllWindows()[0].webContents.getOSProcessId(),
        }));
        assert.equal(role.packaged,true); assert.equal(role.sandbox,true);
        const roles = () => Promise.all([rss(role.main),rss(role.renderer)]);
        const start = await roles();
        const phases = ['append_begin','append_end','seal_begin','seal_end','replay_begin','replay_end'];
        let phaseIndex = 0;
        await page.exposeBinding('__reportCapturePhase', async (source, phase) => {
            assert.equal(source.frame, page.mainFrame());
            assert.equal(phase, phases[phaseIndex++]);
            await appendFile(process.env.HUB_STORAGE_PHASES!, JSON.stringify({
                phase, elapsedMs: Math.round(performance.now()),
            }) + '\n', { mode: 0o600 });
        });
        const crc32 = frameCrc(new Uint8Array(16384).fill(65));
        const workloads = [];
        for (const MiB of [Number(process.env.HUB_STORAGE_SIZE)]) {
            const tick = performance.now();
            const result = await page.evaluate<CaptureMetrics, CaptureFixture>(require("./hosted-appimage-capture-page.cjs"), { MiB, crc32 });
            const after = await roles();
            assert.deepEqual(after.map(x=>x.tick),start.map(x=>x.tick));
            workloads.push({MiB,...result,elapsedMs:Math.round(performance.now()-tick),rssKiB:after.map(x=>x.rssKiB)});
            await writeFile(process.env.HUB_STORAGE_PROGRESS!,JSON.stringify({startRssKiB:start.map(x=>x.rssKiB),workloads}),{mode:0o600});
        }
        await writeFile(process.env.HUB_STORAGE_RECEIPT!,JSON.stringify({
            scope:'packaged raw journal IPC, no real serial or SSH source',roles:['main','primary renderer'],workloads,
            runtimeDelivery:'extract-and-run',qualification:false,
        }),{flag:'wx',mode:0o600});
    } finally { await app.close(); }
}
void run().catch(error=>{ console.error(error);process.exitCode=1; });
