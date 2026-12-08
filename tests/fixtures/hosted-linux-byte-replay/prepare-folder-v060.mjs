import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { extractFile } from '@electron/asar';
import { observeLinuxGzipTar, linuxObservationWindow } from './scripts/lib/linux-archive-members.mjs';
import { normalizeLinuxPackagerCensus } from './scripts/lib/linux-release-observation.mts';
import { verifyDesktopPackageBundles } from './scripts/lib/desktop-package-bundles.mjs';
import { validateLinuxReviewCapability, reviewBundleHash } from './scripts/lib/linux-review-package.mjs';
import { planLinuxPermanentEnvelope, prepareLinuxPermanentEnvelope } from './scripts/lib/linux-setup-envelope.ts';
import { createLinuxEnvelopeDisk } from './scripts/lib/linux-setup-envelope-disk.mjs';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const identity = stat => Object.fromEntries(['dev', 'ino', 'uid', 'mode', 'nlink', 'size', 'mtimeMs', 'ctimeMs'].map(key => [key, stat[key]]));
const asset = 'Diagnostic-Hub-linux-x64.tar.gz';
const source = '490ce48ee091815317b52352b819ab59b1190c2e';
const tree = '9f5c5186e66b5fea5c385e13fc987b832568815d';
const asarPin = '40d24705414d4538d9d3e7245218d01cbc93c17d1bd04b110476f9fcb0d1cbe0';
const git = argv => execFileSync('/usr/bin/git', argv, { encoding: 'utf8' }).trim();
// This workflow is explicitly diagnostic only. Verify the full exact overlay, not merely modified paths.
const overlaySHA256 = 'a1503fe2ed4994f57c1eb667d224c4cd1a3e5a67bf05ab92b8ff1ef978f3bc32';
const diagnosticFiles = [
  ['electron/linux-native-backend.ts', 'be71d457d8366e6146fd1511cc50949bbd68c03e062a714b2b8897248688da97'],
  ['electron/linux-native-host.ts', '6fba2e0d5acfcc9d315ee52048accb21a3904aaeb56b5dcb97dbab3f91c64ebf'],
  ['electron/linux-permanent-setup.ts', '324d2c96fa4e77d9afc2fb897aaec49a5d9aa0d5f0b610a93679302c0e5bdd67'],
];
const verifyDiagnosticSource = () => {
  assert.equal(git(['rev-parse','HEAD']),source);
  assert.equal(git(['rev-parse','HEAD^{tree}']),tree);
  const fullStatus = execFileSync('/usr/bin/git', ['status','--porcelain=v1','--untracked-files=all'], { encoding: 'utf8' });
  assert.equal(fullStatus, diagnosticFiles.map(([file]) => ' M '+file+'\n').join(''), 'diagnostic source status diverged');
  for (const [file, expected] of diagnosticFiles) {
    const before=fs.lstatSync(file);
    assert.ok(before.isFile() && before.nlink===1 && !(before.mode & 0o111));
    const observed=hash(fs.readFileSync(file));
    assert.deepEqual(identity(fs.lstatSync(file)), identity(before));
    assert.equal(observed, expected, 'diagnostic source bytes diverged');
  }
};
verifyDiagnosticSource();
assert.match(process.env.FOLDER_ARCHIVE_SHA256,/^[a-f0-9]{64}$/);
assert.ok(process.getuid()>0 && process.getuid()===process.geteuid());
const preparations = []; // Retain each actual disk owner/promise/result before later checks.
assert.equal(fs.realpathSync(process.env.HUB_BUILD_ROOT), process.env.HUB_BUILD_ROOT);
assert.ok(process.env.HUB_BUILD_ROOT.startsWith(process.env.HOME + '/'));
for (const [role, version] of [['b', '0.6.0']]) {
  const directory = process.env.HUB_BUILD_ROOT + '/build-b';
  assert.equal(fs.realpathSync(directory), directory);
  const root = directory + '/linux-unpacked';
  const sourceRootStat = fs.lstatSync(root);
  const archive = directory + '/' + asset;
  const archiveStat = fs.lstatSync(archive);
  assert.ok(archiveStat.isFile() && !archiveStat.isSymbolicLink() && archiveStat.nlink === 1);
  assert.ok(archiveStat.size > 0 && archiveStat.size <= 400 * 1024 ** 2);
  const archiveBytes = fs.readFileSync(archive);
  const expected = { bytes: archiveBytes.length, sha256: hash(archiveBytes) };
  assert.equal(expected.sha256, process.env.FOLDER_ARCHIVE_SHA256);
  const startedMs = performance.now();
  const window = linuxObservationWindow({ requestId: role.repeat(32), startedMs, deadlineMs: startedMs + 120000, now: () => performance.now() });
  const chunks = async function* () { for (let offset = 0; offset < archiveBytes.length; offset += 65536) yield archiveBytes.subarray(offset, offset + 65536); };
  const census = await observeLinuxGzipTar(chunks(), expected, window);
  const mapped = normalizeLinuxPackagerCensus(census, asset);
  const actual = [], sourcePins = [], sourceDirectories = [];
  function inventory(directory, prefix = '', files = actual, directories = sourceDirectories, pins = sourcePins) {
    const before = fs.lstatSync(directory);
    for (const name of fs.readdirSync(directory).sort()) {
      const file = directory + '/' + name, relative = prefix + name, stat = fs.lstatSync(file);
      assert.equal(stat.isSymbolicLink(), false);
      if (stat.isDirectory()) {
        directories.push({ path: relative, mode: stat.mode & 0o777 });
        inventory(file, relative + '/', files, directories, pins);
      }
      else {
        assert.ok(stat.isFile() && stat.nlink === 1);
        const bytes = fs.readFileSync(file);
        assert.deepEqual(identity(fs.lstatSync(file)), identity(stat));
        files.push({ path: relative, bytes: bytes.length, sha256: hash(bytes), mode: stat.mode & 0o777 });
      }
      pins.push({ path: relative, identity: identity(stat) });
    }
    assert.deepEqual(identity(fs.lstatSync(directory)), identity(before));
  }
  inventory(root);
  const compare = (left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0;
  const declared = mapped.payloadEntries.filter(row => row.kind === 'file').map(({ path, bytes, sha256, mode }) => ({ path, bytes, sha256, mode }));
  assert.deepEqual(actual.sort(compare), declared.sort(compare));
  assert.equal(hash(fs.readFileSync(root + '/resources/linux-setup-proc-owner-probe.node')), 'e6061255ac7e159e656c4dfc8636ecd1757bff01b3961bc007c41dbe9457043c');
  const asar = root + '/resources/app.asar';
  assert.equal(hash(fs.readFileSync(asar)), asarPin);
  const packageBytes = extractFile(asar, 'package.json');
  const pkg = JSON.parse(packageBytes.toString('utf8'));
  assert.equal(pkg.name, 'embedded-linux-diagnostic-hub');
  assert.equal(pkg.version, version);
  await verifyDesktopPackageBundles({ readBuild: file => fs.readFileSync(file), readPackaged: file => extractFile(asar, file) });
  function renderer(directory, prefix = 'dist/') {
    for (const name of fs.readdirSync(directory)) {
      const file = directory + '/' + name, member = prefix + name, stat = fs.lstatSync(file);
      assert.equal(stat.isSymbolicLink(), false);
      if (stat.isDirectory()) renderer(file, member + '/');
      else {
        assert.ok(stat.isFile());
        assert.ok(fs.readFileSync(file).equals(extractFile(asar, member)));
      }
    }
  }
  renderer('dist');
  for (const name of ['linux-setup-review.cjs', 'linux-setup-install.cjs', 'linux-setup-bootstrap.cjs']) {
    const bytes = fs.readFileSync('dist-electron/' + name);
    assert.ok(bytes.equals(fs.readFileSync(root + '/resources/' + name)));
    assert.ok(bytes.equals(extractFile(asar, 'dist-electron/' + name)));
  }
  for (const [input, output] of [['dist-linux-native/diagnostic_hub_rename_noreplace.node', 'resources/diagnostic_hub_rename_noreplace.node'], ['scripts/linux-setup-install.sh', 'resources/linux-setup-install.sh'], ['scripts/linux-installed-launcher.sh', 'resources/linux-installed-AppRun'], ['scripts/linux-launcher.sh', 'AppRun']])
    assert.ok(fs.readFileSync(input).equals(fs.readFileSync(root + '/' + output)));
  const review = fs.readFileSync(root + '/resources/linux-setup-review.cjs');
  const capabilityBytes = fs.readFileSync(root + '/resources/linux-setup-review.json');
  const capability = validateLinuxReviewCapability(JSON.parse(capabilityBytes), version);
  assert.equal(capability.bytes, review.length);
  assert.equal(capability.sha256, reviewBundleHash(review));
  const executable = fs.readFileSync(root + '/diagnostic-hub');
  assert.ok(executable.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])));
  assert.equal(executable[4], 2);
  assert.equal(executable.readUInt16LE(18), 62);
  assert.ok(fs.readFileSync(archive).equals(archiveBytes));
  fs.writeFileSync(directory + '/linux-tar-census.json', JSON.stringify(census) + '\n', { flag: 'wx', mode: 0o600 });
  const records = process.env.HUB_BUILD_ROOT + '/records-' + role;
  fs.mkdirSync(records, { mode: 0o700 });
  const settings = { platform: process.platform, arch: process.arch, uid: process.getuid(), euid: process.geteuid(),
    home: process.env.HOME, sourceRoot: root, outputRoot: process.env.HUB_BUILD_ROOT + '/envelope-' + role,
    archivePath: archive, archive: { asset, ...expected }, layout: 'flat-linux-portable', version,
    sourceCommit: source, files: declared.sort(compare), inventorySHA256: hash(JSON.stringify(declared.sort(compare))) };
  const plan = planLinuxPermanentEnvelope(settings), disk = createLinuxEnvelopeDisk();
  const owner = { role, disk, plan, pending: null, result: undefined };
  preparations.push(owner);
  owner.pending = prepareLinuxPermanentEnvelope(settings, disk);
  const preparation = await owner.pending;
  owner.result = preparation;
  assert.equal(preparation.status, 'prepared-install-envelope');
  assert.equal(preparation.root, plan.outputRoot);
  assert.equal(preparation.descriptorSHA256, plan.descriptorSHA256);
  assert.equal(preparation.qualification, 'unqualified');
  assert.equal(preparation.nativeBinding, false);
  const copied = [], copiedDirectories = [];
  inventory(plan.outputRoot, '', copied, copiedDirectories, []);
  const expectedOutput = [...plan.files.map(file => ({ path: 'app/' + file.path, bytes: file.bytes, sha256: file.sha256, mode: file.mode })),
    { path: 'diagnostic-hub-setup-payload.json', bytes: Buffer.byteLength(plan.descriptor), sha256: plan.descriptorSHA256, mode: 0o600 }];
  assert.deepEqual(copied.sort(compare), expectedOutput.sort(compare));
  assert.deepEqual(copiedDirectories.sort(compare), ['app', ...plan.directories.map(directory => 'app/' + directory)].sort().map(path => ({ path, mode: 0o700 })));
  const descriptor = fs.readFileSync(plan.outputRoot + '/diagnostic-hub-setup-payload.json');
  assert.ok(descriptor.equals(Buffer.from(plan.descriptor)));
  const afterFiles = [], afterDirectories = [], afterPins = [];
  inventory(root, '', afterFiles, afterDirectories, afterPins);
  assert.deepEqual(afterFiles.sort(compare), actual.sort(compare));
  assert.deepEqual(afterDirectories.sort(compare), sourceDirectories.sort(compare));
  assert.deepEqual(afterPins.sort(compare), sourcePins.sort(compare));
  assert.deepEqual(identity(fs.lstatSync(root)), identity(sourceRootStat));
  assert.deepEqual(identity(fs.lstatSync(archive)), identity(archiveStat));
  assert.ok(fs.readFileSync(archive).equals(archiveBytes));
  for (const [name, raw] of [['census.json', Buffer.from(JSON.stringify(census) + '\n')], ['package.json', packageBytes], ['capability.json', capabilityBytes],
    ['descriptor.json', descriptor], ['preparation.json', Buffer.from(JSON.stringify(preparation) + '\n')],
    ['inputs.json', Buffer.from(JSON.stringify({ sourceCommit: source, role, version, rendererBuildLiteralVersion: '0.6.0',
      fixtureOnly: true, diagnosticOnly: true, overlaySHA256, releaseAcceptance: false, archive: { path: archive, ...expected, identity: identity(archiveStat) },
      sourceRoot: root, sourceInventory: actual, sourceIdentities: sourcePins, envelopeRoot: plan.outputRoot,
      descriptorSHA256: plan.descriptorSHA256, inventorySHA256: plan.inventorySHA256 }) + '\n')]])
  {
    fs.writeFileSync(records + '/' + name, raw, { flag: 'wx', mode: 0o600 });
    assert.ok(fs.readFileSync(records + '/' + name).equals(raw));
  }
}
verifyDiagnosticSource();
