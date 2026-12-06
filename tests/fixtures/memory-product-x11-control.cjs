'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { app, BrowserWindow } = require('electron');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.platform, 'linux');
assert.match(process.env.DISPLAY, /^:\d+(?:\.0)?$/);
assert.equal(app.commandLine.hasSwitch('no-sandbox'), false);
const work = process.env.HUB_MEMORY_SAVE_CYCLE_WORK;
assert.ok(work && path.isAbsolute(work) && fs.realpathSync(work) === work);
app.setPath('userData', path.join(work, 'x11-control-profile'));
async function observed(predicate) {
    const deadline = performance.now() + 3500;
    while (!predicate() && performance.now() < deadline) await wait(40);
    return predicate();
}
void app.whenReady().then(async () => {
    try {
        const window = new BrowserWindow({
            width: 380, height: 220, show: true,
            webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
        });
        const id = window.id;
        let minimizations = 0, restores = 0;
        window.on('minimize', () => { minimizations++; });
        window.on('restore', () => { restores++; });
        await window.loadURL('data:text/html,<title>Owned X11 window control</title>');
        assert.ok(await observed(() => window.isVisible() && !window.isMinimized()));
        window.minimize();
        assert.ok(await observed(() => window.isMinimized() && minimizations === 1),
            'Managed X11 control did not acknowledge actual Electron minimize.');
        window.restore();
        assert.ok(await observed(() => !window.isMinimized() && restores === 1),
            'Managed X11 control did not acknowledge actual Electron restore.');
        assert.equal(window.id, id);
        console.log('::notice title=Private X11 window control::minimize and restore acknowledged');
        app.quit();
    } catch (error) {
        console.error(error);
        app.exit(1);
    }
}).catch((error) => { console.error(error); app.exit(1); });
