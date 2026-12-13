import assert from 'node:assert/strict';
import { readFile, readdir, stat, lstat, statfs, realpath } from 'node:fs/promises';
import path from 'node:path';
import { _electron as electron } from 'playwright';
import { expect } from '@playwright/test';
import { verifyStockSaveBytes, verifyStockSaveFailure } from './stock-save-evidence.mjs';
const [root, artifact] = process.argv.slice(2);
assert.match(path.basename(root), /^\.a\.[A-Za-z0-9]{8}$/);
const fixture = JSON.parse(await readFile(path.join(root, 'canary.json'), 'utf8'));
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.platform, 'linux');
assert.ok(process.getuid?.() && process.getuid() === process.geteuid?.());
assert.equal(await realpath(root), root);
const faultBase = path.join(root, 'native-downloads', 'save-fault');
const full = path.join(faultBase, 'full'), retry = path.join(faultBase, 'retry');
for (const folder of [root, path.join(root, 'profile'), faultBase, full, retry]) {
    assert.equal(await realpath(folder), folder);
    const st = await lstat(folder);
    assert.ok(st.isDirectory() && st.uid === process.getuid() && (st.mode & 0o777) === 0o700);
}
const fsFull = await statfs(full), fsRetry = await statfs(retry);
assert.equal(fsFull.type, 0x01021994, 'The failure directory must be runner-isolated tmpfs');
assert.notEqual((await stat(full)).dev, (await stat(retry)).dev);
assert.ok(fsFull.bavail * fsFull.bsize > 0 && fsFull.bavail * fsFull.bsize <= 131072);
assert.ok(fsRetry.bavail * fsRetry.bsize >= 1048576);
assert.deepEqual(await readdir(full), []);
assert.deepEqual(await readdir(retry), []);
let selectionCount = 0;
const targets = [path.join(full, 'attempt-1.json'), path.join(retry, 'retry-1.json'),
    path.join(full, 'attempt-2.json'), path.join(retry, 'retry-2.json')];
const desktop = await electron.launch({ executablePath: artifact, chromiumSandbox: true,
  args: ['--user-data-dir=' + path.join(root,'profile')],
  env: {...process.env, APPIMAGE_EXTRACT_AND_RUN:'1'}, timeout:30000 });
try {
 const page=await desktop.firstWindow();
 assert.equal(await desktop.evaluate(() => process.argv.includes('--no-sandbox')),false);
 await desktop.evaluate(({dialog}, names) => {
   let slot = 0;
   dialog.showSaveDialog = (async (...args: unknown[]) => {
     const opts = args.at(-1) as { title?: string };
     if (opts?.title !== 'Export stored command captures' || slot >= names.length)
       throw Error('Unexpected native dialog');
     return {canceled:false,filePath:names[slot++]};
   }) as typeof dialog.showSaveDialog;
 }, targets);
 await page.getByRole('button',{name:'Automation',exact:true}).click();
 const flow=page.getByRole('region',{name:'Automation',exact:true});
 await flow.getByLabel('Automation transport').selectOption('serial');
 const pick=flow.getByRole('checkbox',{name:'Select result Synthetic result '+fixture.id,exact:true});
 await expect(pick).toBeEnabled(); await pick.check();
 await flow.getByLabel('Export scope').selectOption('selected');
 await flow.getByLabel('Export format').selectOption('json');
 const download = flow.getByRole('button', {name:'Download QA results', exact:true});
 for (const i of [0, 1]) {
     await download.click();
     const status = flow.getByText('Export did not complete; stored captures are retained.', {exact:true});
     const alert = flow.getByRole('alert').filter({hasText:/ENOSPC|no space left on device/i});
     await expect(status).toBeVisible({timeout:15000});
     await expect(alert).toBeVisible();
     verifyStockSaveFailure(await status.innerText(), await alert.innerText(), await readdir(full));
     await expect(pick).toBeChecked();
     await expect(download).toBeEnabled();
     await download.click();
     await expect(flow.getByText('Export saved.',{exact:true})).toBeVisible({timeout:15000});
     await expect(pick).toBeChecked();
     const expected = targets[i * 2 + 1];
     assert.ok((await stat(expected)).size < 2048*1024);
     assert.equal(verifyStockSaveBytes(await readFile(expected, 'utf8'), fixture), fixture.bytes);
     assert.deepEqual((await readdir(retry)).sort(), targets.filter((_, n) => n % 2 && n <= i * 2 + 1).map(n=>path.basename(n)).sort());
     assert.deepEqual(await readdir(full),[]);
     selectionCount += 2;
 }
 console.log(JSON.stringify({verifiedRawBytesPerRetry:fixture.bytes,attempts:selectionCount,appFailureAndRetry:true,dialogPathMocked:true,stockPackage:true}));
} finally { await desktop.close(); }
