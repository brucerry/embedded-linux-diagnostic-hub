import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createInterface} from 'node:readline';

const [deadline, command, ...args] = process.argv.slice(2);
const ms = Number(deadline);
const paths = JSON.parse(readFileSync(process.env.HUB_TEST_FILE_LIST, 'utf8'));
if (!Number.isSafeInteger(ms) || ms < 100 || ms > 1440000 || !command ||
    !Array.isArray(paths) || paths.length < 1 || paths.length > 500 ||
    new Set(paths).size !== paths.length ||
    !paths.every(x => /^tests\/[A-Za-z0-9._-]+\.test\.ts$/.test(x))) {
  throw new Error('Invalid Mac diagnostic inputs');
}

const allowed = new Set(paths);
const started = new Set();
const active = new Set();
const failures = new Set();
let lastStarted, firstFailed, firstSignal, timeout, spawnError;
const child = spawn(command, args, {
  detached: true, stdio: ['ignore', 'pipe', 'ignore'],
});
const done = new Promise(resolve => child.once('close', (code, signal) =>
  resolve({code, signal})));
child.once('error', () => { spawnError = true; });
const lines = createInterface({input: child.stdout, crlfDelay: Infinity});
lines.on('line', line => {
  if (line.length > 300 || timeout) return;
  let record;
  try { record = JSON.parse(line); } catch { return; }
  if (!record || !allowed.has(record.file)) return;
  if (record.stage === 'test-file-start' && !started.has(record.file)) {
    started.add(record.file);
    active.add(record.file);
    lastStarted = record.file;
  } else if (record.stage === 'test-file-finish' && active.has(record.file) &&
      ['passed', 'failed'].includes(record.result)) {
    active.delete(record.file);
    if (record.result === 'failed') {
      firstFailed ??= record.file;
      failures.add(record.file);
    }
  }
});
function signalGroup(signal) {
  if (!child.pid || process.platform === 'win32') return;
  try { process.kill(-child.pid, signal); } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}
const deadlineReached = new Promise(resolve => {
  timeout = undefined;
  const timer = setTimeout(() => resolve('timeout'), ms);
  done.then(() => clearTimeout(timer));
});
const interrupted = new Promise(resolve => {
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      firstSignal ??= signal;
      resolve('interrupted');
    });
  }
});
const result = await Promise.race([done, deadlineReached, interrupted]);
if (typeof result === 'string') {
  timeout = true;
  const tail = lastStarted && active.has(lastStarted) ?
    ` last-active=${lastStarted}` : lastStarted ?
      ` last-started=${lastStarted} none-active` : ' no-verified-start';
  console.log(`::error title=Mac serial test diagnostic::${result};${tail} completed=${started.size - active.size}/${allowed.size}`);
  signalGroup('SIGTERM');
  await new Promise(resolve => setTimeout(resolve, 1000));
  signalGroup('SIGKILL');
  lines.close();
  child.stdout.destroy();
  child.unref();
  process.exitCode = result === 'timeout' ? 124 : firstSignal === 'SIGINT' ? 130 : 143;
} else {
  if (failures.size) {
    const names = [...failures].slice(0, 10).join(',');
    console.log(`::notice title=Mac serial test diagnostic failed files::count=${failures.size}; files=${names}`);
  }
  const complete = started.size === allowed.size && active.size === 0;
  if (result.code !== 0 || !complete || firstFailed) {
    const reason = spawnError ? 'spawn-failed' : firstFailed ?
      `failed-file=${firstFailed}` : !complete ?
        'incomplete-file-receipts' : 'runner-failed';
    console.log(`::error title=Mac serial test diagnostic::${reason}; completed=${started.size - active.size}/${allowed.size}`);
    process.exitCode = result.code || 1;
  } else {
    console.log(`All ${allowed.size} pinned serial test files completed.`);
  }
}
