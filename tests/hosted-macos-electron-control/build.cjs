'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
async function main([frozen, work]) {
  const version = '44.5.1';
  const lock = require(path.join(frozen, 'package-lock.json'));
  const declared = lock.packages;
  const builder = require(path.join(frozen, 'node_modules/electron-builder/package.json'));
  assert.equal(declared['node_modules/electron'].version, version);
  assert.equal(declared['node_modules/electron-builder'].version, builder.version);
  const dir = path.join(work, 'project');
  fs.mkdirSync(dir, {mode: 0o700});
  fs.copyFileSync(path.join(__dirname, 'main.cjs'), path.join(dir, 'main.cjs'), fs.constants.COPYFILE_EXCL);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'hub-witness-control', version: '1.0.0', main: 'main.cjs',
    description: 'Disposable hosted Electron observation control', author: 'Diagnostic Hub CI',
  }), {flag:'wx'});
  const { Arch, Platform, build } = require(path.join(frozen, 'node_modules/electron-builder'));
  await build({
    projectDir: dir, publish: 'never', targets: Platform.MAC.createTarget('dir', Arch.arm64),
    config: {
      electronVersion: version, appId: 'com.diagnostic-hub.ci.witness-control',
      productName: 'Hub Witness Control', asar: true, npmRebuild: false,
      directories: {output: path.join(work, 'out')}, files: ['main.cjs', 'package.json'],
      mac: {identity: '-', hardenedRuntime: false, notarize: false},
    },
  });
}
if (require.main === module) main(process.argv.slice(2)).catch(() => {
  console.error('electron-control-packaging-failed'); process.exitCode = 1;
});
