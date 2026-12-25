'use strict';
// Private inert main only. No BrowserWindow, renderer, IPC, registry,
// installer/guardian, app network requests or RUN_AS_NODE.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
let used = false;
app.whenReady().then(() => {
  if (used) throw new Error('repeat');
  used = true;
  const vendor = process.env.HUB_ABI8_HOST_PATH;
  const addon = process.env.HUB_ABI8_ADDON_PATH;
  const profile = process.env.HUB_ABI8_PROFILE;
  if (process.platform !== 'win32' || process.arch !== 'x64'
      || process.versions.electron !== '44.5.1' || process.defaultApp !== true
      || !vendor || !addon || !profile || !path.isAbsolute(vendor)
      || !path.isAbsolute(addon) || !path.isAbsolute(profile)
      || process.execPath !== vendor || path.basename(vendor) !== 'electron.exe'
      || path.basename(addon) !== 'abi8-probe.node'
      || app.getPath('userData') !== profile
      || Object.hasOwn(process.env,'ELECTRON_RUN_AS_NODE')) throw new Error('admission');
  // Exactly one native addon load. Its marker proves its own EAT/IAT check
  // and both actual NAPI calls. This JS marker means require returned.
  require(addon);
  const marker = Buffer.from('HUB_ABI8_RUNTIME_REQUIRE_RETURNED\n','ascii');
  if (fs.writeSync(1, marker) !== marker.length) throw new Error('marker');
  app.quit();
}).catch(() => {
  // No fallback, force, retry or raw exception. Absence of exact two markers
  // is nonqualification even if ordinary shutdown returns zero.
  try { fs.writeSync(1,Buffer.from("HUB_ABI8_RUNTIME_JS_REFUSED\n","ascii")); } catch {}
  app.quit();
});
