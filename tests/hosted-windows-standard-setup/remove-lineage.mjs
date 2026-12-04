// Offline predicate for a future hosted observe-and-cancel witness. No OS/UI calls.
// The collector must retain the original process handle through the observation
// and bracket the copied image's hash, path, token and PID with its open handle.
const digest = /^[0-9a-f]{64}$/u;
const safe = /^[A-Za-z]:\\(?:[A-Za-z0-9_~.-]+\\)*[A-Za-z0-9_~.-]+$/u;
const stamp = /^\d{18}$/u; // Decimal FILETIME, as a string to avoid loss of precision.
function pathOK(x) {
  return typeof x === 'string' && safe.test(x) && !x.split('\\').some(p => p === '.' || p === '..' || p.endsWith('.'));
}
const eq = (x, y) => typeof x === 'string' && typeof y === 'string' && x.toLowerCase() === y.toLowerCase();
const pid = x => Number.isInteger(x) && x > 0 && x <= 0xffffffff;
const time = x => typeof x === 'string' && stamp.test(x);
export function admitRemoveCopy(expected, launcher, child) {
  if (!expected || !launcher || !child ||
      !pathOK(expected.root) || !pathOK(expected.temp) ||
      !/^S-1-5-21-\d+-\d+-\d+-\d+$/u.test(expected.sid ?? '') ||
      !digest.test(expected.sha256 ?? '') ||
      !pid(launcher.pid) || !pid(child.pid) || child.pid === launcher.pid ||
      !time(launcher.born) || !time(launcher.exited) || !time(child.born) ||
      launcher.born >= child.born || child.born > launcher.exited ||
      launcher.exitCode !== 0 || child.parentPid !== launcher.pid ||
      !eq(launcher.image, expected.root + '\\Uninstall Diagnostic Hub.exe') ||
      !pathOK(child.image) || launcher.sha256 !== expected.sha256 || child.sha256 !== expected.sha256 ||
      launcher.sid !== expected.sid || child.sid !== expected.sid ||
      launcher.standardToken !== true || child.standardToken !== true ||
      launcher.retainedHandle !== true || child.recheckedHandle !== true ||
      child.privateNonReparsePath !== true) return false;
  const prefix = expected.temp + '\\~nsu.tmp\\';
  if (!eq(child.image.slice(0, prefix.length), prefix) ||
      !/^Un_[A-Z]\.exe$/iu.test(child.image.slice(prefix.length))) return false;
  // A constrained source-derived hypothesis. Report a mismatch from the native
  // witness; do not fall back to a name-only match or a custom uninstall flag.
  const quote = '"';
  const args = '/ROOT=' + quote + expected.root + quote;
  const escapedImage = child.image.replace(/[.*+?^$(){}|[\]\\]/gu, '\\$&');
  const escapedArgs = args.replace(/[.*+?^$(){}|[\]\\]/gu, '\\$&');
  const escapedRoot = expected.root.replace(/[.*+?^$(){}|[\]\\]/gu, '\\$&');
  return typeof child.commandLine === 'string' &&
    new RegExp('^"' + escapedImage + '" {1,3}' + escapedArgs +
      ' {1,3}_\\?=' + escapedRoot + '\\\\?$', 'iu').test(child.commandLine) &&
    !/[\r\n\t]/u.test(child.commandLine);
}
