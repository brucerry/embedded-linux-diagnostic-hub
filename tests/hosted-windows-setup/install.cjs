'use strict';
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const locationBind = require('./location-prebind.cjs');
const { prepareNamedPin } = require('./location-pin-bridge.cjs');
const {
    assertFreshChannel,
    stableRequest,
    probeToken,
    currentInstallFailure,
    currentRepairFailure,
    readRollbackProbe,
    currentRollbackResponse,
} = require('./location-probe-channel.cjs');
const { parseProbe } = require('./location-probe-response.cjs');
const stage = __dirname;
const name = 'Diagnostic-Hub-Windows-x64-Setup.exe';
const entry = 'Diagnostic Hub.exe';
const descriptor = 'diagnostic-hub-setup-payload.json';
const manifest = '.diagnostic-hub-release.json';
const record = '.diagnostic-hub-installation.json';
const ownerFile = '.diagnostic-hub-ownership.json';
const removal = 'Uninstall Diagnostic Hub.exe';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const safeName = /^[^<>:"|?*\\\x00-\x1f\x7f]+$/;
const hashPattern = /^[a-f0-9]{64}$/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const samePath = (a, b) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();
function plain(name, directory = false) {
    const stat = fs.lstatSync(name, { bigint: true });
    assert.ok(
        !stat.isSymbolicLink() &&
            (directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1n),
    );
    assert.ok(samePath(fs.realpathSync.native(name), name));
    return stat;
}
function identity(file, max = 2147483648, retain = false) {
    const before = plain(file);
    const stamp = (s) => [s.dev, s.ino, s.mode, s.nlink, s.size, s.mtimeNs, s.ctimeNs];
    assert.ok(before.size >= 0 && before.size <= BigInt(max));
    const fd = fs.openSync(file, 'r');
    try {
        const after = fs.fstatSync(fd, { bigint: true });
        assert.deepEqual(stamp(after), stamp(before));
        const h = createHash('sha256'),
            block = Buffer.allocUnsafe(65536),
            result = [];
        let sum = 0;
        for (;;) {
            const count = fs.readSync(fd, block, 0, block.length, null);
            if (!count) break;
            sum += count;
            assert.ok(sum <= max && BigInt(sum) <= before.size);
            const chunk = block.subarray(0, count);
            h.update(chunk);
            if (retain) result.push(Buffer.from(chunk));
        }
        assert.equal(BigInt(sum), before.size);
        assert.deepEqual(stamp(fs.fstatSync(fd, { bigint: true })), stamp(before));
        assert.deepEqual(stamp(plain(file)), stamp(before));
        return {
            bytes: sum,
            sha256: h.digest('hex'),
            ...(retain ? { body: Buffer.concat(result) } : {}),
        };
    } finally {
        fs.closeSync(fd);
    }
}
const json = (file, max = 16384) => {
    const data = identity(file, max, true);
    return {
        value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data.body)),
        ...data,
    };
};
function isMissing(file) {
    try {
        fs.lstatSync(file);
        return false;
    } catch (e) {
        if (e.code === 'ENOENT') return true;
        throw e;
    }
}
function inventory(root, expected, metadata) {
    const seen = new Set(),
        queue = [''],
        prefixes = new Set();
    for (const rel of [...expected.keys(), ...metadata])
        for (let i = rel.indexOf('/'); i >= 0; i = rel.indexOf('/', i + 1))
            prefixes.add(rel.slice(0, i));
    for (const current of queue) {
        assert.ok(queue.length < 20000 && seen.size < 20000);
        const dir = path.join(root, current);
        plain(dir, true);
        for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
            const rel = current ? current + '/' + item.name : item.name,
                abs = path.join(root, rel);
            if (prefixes.has(rel)) {
                plain(abs, true);
                queue.push(rel);
            } else {
                assert.ok(!seen.has(rel));
                seen.add(rel);
                const exp = expected.get(rel);
                if (exp)
                    assert.deepEqual(identity(abs, exp.bytes), {
                        bytes: exp.bytes,
                        sha256: exp.sha256,
                    });
                else {
                    assert.ok(metadata.includes(rel));
                    plain(abs);
                }
            }
        }
    }
    assert.deepEqual([...seen].sort(), [...expected.keys(), ...metadata].sort());
}
function files(rows) {
    assert.ok(Array.isArray(rows) && rows.length > 0 && rows.length < 20000);
    const by = new Map(),
        insensitive = new Set();
    for (const x of rows) {
        assert.equal(x.kind, 'file');
        assert.ok(
            typeof x.path === 'string' &&
                x.path.length <= 1024 &&
                x.path
                    .split('/')
                    .every(
                        (s) =>
                            safeName.test(s) &&
                            s !== '.' &&
                            s !== '..' &&
                            !s.endsWith('.') &&
                            !s.endsWith(' ') &&
                            !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/i.test(s),
                    ),
        );
        assert.ok(!insensitive.has(x.path.toLowerCase()));
        insensitive.add(x.path.toLowerCase());
        assert.ok(Number.isSafeInteger(x.bytes) && x.bytes >= 0 && x.bytes <= 2147483648);
        assert.match(x.sha256, hashPattern);
        by.set(x.path, x);
    }
    /* A bounded complete package comparison, never only EXE/ASAR. */
    assert.ok(by.has(entry) && by.has('resources/app.asar'));
    return by;
}
// Classic IDD_VERIFY has only IDC_STR. The pinned modern resource has
// exactly IDC_STR (1030), a nontext SS_ICON (-1), and loading static (76).
// These labels describe observation only, never control activation.
function startupProgress(visible) {
    const labels = ['nsis-verifying', 'nsis-unpacking'];
    const progress = visible.filter(
        (x) => x.className === 'static' && x.controlId === 1030 && labels.includes(x.label),
    );
    if (progress.length !== 1) return null;
    if (visible.length === 1) return progress[0].label;
    if (visible.length !== 3) return null;
    const icon = visible.filter(
        (x) => x.className === 'static' && x.controlId === -1 && x.label === 'nsis-verify-icon',
    );
    const loading = visible.filter(
        (x) => x.className === 'static' && x.controlId === 76 && x.label === 'nsis-loading-label',
    );
    return icon.length === 1 && loading.length === 1 ? progress[0].label : null;
}
function passiveFault(problem) {
    const allowed = new Set([
        'SETUP_CREATED_PROCESS_REQUIRED',
        'SETUP_CAPABILITY_REQUIRED',
        'SETUP_CONTROL_STORAGE_REQUIRED',
        'SETUP_WINDOW_ENUMERATION_LIMIT',
        'SETUP_DIALOG_CHANGED',
        'SETUP_CLASS_UNCONFIRMED',
        'SETUP_CALLBACK_UNCONFIRMED',
        'SETUP_CONTROL_CHANGED',
        'SETUP_CONTROL_LIMIT',
        'SETUP_CONTROL_PROCESS_CHANGED',
        'SETUP_CONTROL_REPEATED',
        'SETUP_CONTROL_ID_BOUND',
        'SETUP_CONTROL_STYLE_UNCONFIRMED',
        'SETUP_CONTROL_TEXT_UNCONFIRMED',
        'SETUP_CONTROL_TEXT_BOUND',
        'SETUP_DIALOG_ENUMERATION_UNCONFIRMED',
        'SETUP_ROOT_ENDED_DURING_SAMPLE',
        'SETUP_CONTROL_SAMPLE_LIMIT',
        'CANCELLED_RETAINED',
        'ERR_ASSERTION',
    ]);
    for (const value of [problem?.code, problem?.message]) {
        if (typeof value !== 'string') continue;
        const normalized = value.startsWith('WINDOWS_NATIVE_')
            ? value.slice('WINDOWS_NATIVE_'.length)
            : value;
        if (allowed.has(normalized)) return normalized;
    }
    return 'OTHER';
}
// Separate diagnostic harness startup readiness; no product startup SLA is
// asserted. The real Setup CRC/full packaged payload extraction precedes MUI
// welcome. Keep the shared sample cap and independently revalidate Next.
async function awaitOwnedWelcome(
    invoke,
    bound,
    root,
    started,
    reserve,
    wait = sleep,
    now = () => performance.now(),
    emit = console.log,
) {
    // The real packaged startup may outlast the earlier 33s sampling span.
    // Ten fixed slots, no catch-up, no extra observations or product SLA.
    const slots = [3300, 6600, 9900, 13200, 16500, 22000, 27500, 33000, 42000, 50000];
    const remaining = () => 55000 - (now() - started);
    async function read() {
        const ms = remaining();
        if (ms <= 0) throw Error('SETUP_WELCOME_READINESS_TIMEOUT');
        let timer;
        try {
            const s = await Promise.race([
                invoke('observeSetupStartupControls'),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(Error('SETUP_WELCOME_READINESS_TIMEOUT')), ms);
                }),
            ]);
            if (remaining() <= 0) throw Error('SETUP_WELCOME_READINESS_TIMEOUT');
            return s;
        } finally {
            clearTimeout(timer);
        }
    }
    for (let i = 1; i <= slots.length; i++) {
        const delay = started + slots[i - 1] - now();
        if (delay < 0) continue; // Launch or a previous read consumed this slot.
        if (remaining() <= 0) break;
        if (delay > 0) await wait(delay);
        if (remaining() <= 0) break;
        reserve();
        let snapshot;
        try {
            snapshot = await read();
        } catch (problem) {
            const fault = passiveFault(problem);
            emit('HUB_ASSISTED_SETUP_STARTUP fault=' + fault);
            if (fault === 'SETUP_CONTROL_TEXT_UNCONFIRMED') {
                const kinds = [
                    'zero-unconfirmed',
                    'timeout',
                    'window-invalid',
                    'access-denied',
                    'other',
                ];
                emit(
                    'HUB_ASSISTED_SETUP_STARTUP_TEXT subtype=' +
                        (kinds.includes(problem?.setupTextError)
                            ? problem.setupTextError
                            : 'other'),
                );
            }
            throw problem;
        }
        bound(snapshot.root);
        if (snapshot.reason === 'startup-text-timeout') {
            assert.equal(snapshot.association, 'owned-root-dialog');
            assert.equal(snapshot.rootWindow?.pid, root.pid);
            assert.match(snapshot.rootWindow.handle, /^[1-9][0-9]{0,19}$/);
            assert.ok(Array.isArray(snapshot.controls) && snapshot.controls.length === 0);
            emit('HUB_ASSISTED_SETUP_STARTUP sample=' + i + ' category=text-timeout');
            continue;
        }
        if (snapshot.reason === 'no-root-dialog') {
            emit('HUB_ASSISTED_SETUP_STARTUP sample=' + i + ' category=absent');
            continue;
        }
        assert.equal(snapshot.reason, 'sampled');
        assert.equal(snapshot.association, 'owned-root-dialog');
        assert.equal(snapshot.rootWindow?.pid, root.pid);
        assert.match(snapshot.rootWindow.handle, /^[1-9][0-9]{0,19}$/);
        assert.ok(Array.isArray(snapshot.controls));
        const visible = snapshot.controls.filter((x) => x.visible);
        const nextId = visible.filter((x) => x.controlId === 1);
        const next = nextId.filter(
            (x) => x.enabled && x.className === 'button' && x.label === 'next',
        );
        const caption = visible.filter(
            (x) => x.className === 'static' && x.label === 'welcome-body',
        );
        assert.ok(nextId.length <= 1 && caption.length <= 1);
        const ready = next.length === 1 && caption.length === 1; // native action rechecks independently
        const category = ready ? 'welcome' : (startupProgress(visible) ?? 'owned-unclassified');
        emit('HUB_ASSISTED_SETUP_STARTUP sample=' + i + ' category=' + category);
        if (ready) {
            if (remaining() <= 0) throw Error('SETUP_WELCOME_READINESS_TIMEOUT');
            return;
        }
    }
    throw Error('SETUP_WELCOME_NOT_OBSERVED');
}

function emitLocation(raw, readClosed, ini) {
    let w;
    try {
        w = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
        w = undefined;
    }
    const choose = (v, a, f) => (a.includes(v) ? v : f);
    const click = choose(
        w?.click,
        ['returned', 'timeout', 'unconfirmed', 'not-sent'],
        'unconfirmed',
    );
    const candidate = choose(
        w?.candidate,
        [
            'unseen',
            'ambiguous',
            'identity-refused',
            'live-after-return',
            'exit-zero',
            'exit-nonzero',
            'unknown',
        ],
        'unknown',
    );
    const closed = w?.observationClosed === true && readClosed === true;
    const named =
        closed &&
        ['live-after-return', 'exit-zero', 'exit-nonzero'].includes(candidate) &&
        w?.named === 'verified'
            ? 'verified'
            : 'unverified';
    console.log(
        'HUB_ASSISTED_SETUP_LOCATION click=' +
            click +
            ' candidate=' +
            candidate +
            ' named=' +
            named +
            ' ini=' +
            (ini && click === 'returned' ? 'schema-matched' : 'unverified') +
            ' custody=' +
            (closed ? 'closed' : 'unknown'),
    );
}
const locationAdmissionStages = Object.freeze([
    'budget-before',
    'bind',
    'channel-before',
    'budget-before-pin',
    'prepare-pin',
    'pin',
    'budget-after-pin',
    'namespace-after-pin',
    'channel-after-pin',
    'dispatch',
    'post-probe-read',
]);
const locationAdmissionReasons = new Set([
    'other',
    'REPARSE_OR_TYPE_REFUSED',
    'HARD_LINK_REFUSED',
    'LOCAL_FIXED_VOLUME_REQUIRED',
    'LOCAL_VOLUME_GUID',
    'THREAD_TOKEN_QUERY',
    'NAPI_FAILURE',
    'PREPARE_ARGUMENTS',
    'DIGEST_INVALID',
    'unverified-name',
    'size',
    'identity',
    'changed',
    'namespace-bound',
    'unexpected-namespace',
    'namespace-identity-unknown',
    'ambiguous-name',
    'replaced-namespace',
    'fresh-namespace-absent',
    'fresh-namespace-multiple',
    'read-close-unconfirmed',
    'namespace-close-unconfirmed',
    'manifest-digest',
    'manifest-shape',
    'member-shape',
    'duplicate-member',
    'member-missing',
    'pin-facts-unconfirmed',
    'pin-member-unconfirmed',
    'pin-release-unconfirmed',
    'pin-not-fresh',
    'location-dispatch-not-fresh',
    'release-not-fresh',
    'namespace-unverified',
    'channel-not-fresh',
    'ERR_ASSERTION',
    'ENOENT',
    'EACCES',
    'EPERM',
    'EBUSY',
    'EISDIR',
    'ENOTDIR',
    'EINVAL',
    'EMFILE',
    'ENFILE',
    'EIO',
    'ENOSPC',
    'ASYNC_COMPLETION_RETAINED',
    'ASYNC_QUEUE_UNCONFIRMED',
    'CAPABILITY_INVALIDATED',
    'CAPABILITY_NOT_ACTIVE',
    'CAPABILITY_UNISSUED',
    'FILE_ATTRIBUTES',
    'FILE_DIGEST',
    'FILE_GROWTH',
    'FILE_ID',
    'FILE_ID_CHANGED',
    'FILE_LINK_INFO',
    'FILE_PARENT_MISMATCH',
    'FILE_PINS_REQUIRED',
    'FILE_READ',
    'FILE_SIZE',
    'FILE_SIZE_BOUND',
    'FILE_SIZE_QUERY',
    'FINAL_PATH_UNAVAILABLE',
    'HASH_CLOSE_UNCONFIRMED',
    'HASH_CREATE',
    'HASH_DATA',
    'HASH_FINISH',
    'HASH_OBJECT',
    'HASH_OBJECT_BOUND',
    'HASH_PROVIDER',
    'HASH_PROVIDER_CLOSE_UNCONFIRMED',
    'HOST_ACQUISITION_UNCONFIRMED',
    'HOST_ADMIN_MEMBER',
    'HOST_CAP_REFERENCE_UNKNOWN',
    'HOST_ELEVATED',
    'HOST_FINALIZER_BOOKKEEPING_UNCONFIRMED',
    'HOST_HOOK_REMOVAL_ALREADY_SUBMITTED',
    'HOST_IMPERSONATION_UNSUPPORTED',
    'HOST_INTEGRITY',
    'HOST_INTEGRITY_SID',
    'HOST_LIFETIME_ALREADY_SUBMITTED',
    'HOST_LIFETIME_ARGUMENTS',
    'HOST_LIFETIME_NOT_ACTIVE',
    'HOST_LIFETIME_REFERENCE_REQUIRED',
    'HOST_LIFETIME_RESOURCE_UNKNOWN',
    'HOST_SPLIT_TOKEN',
    'HOST_TOKEN',
    'LOCATION_ADMIN_MEMBER',
    'LOCATION_ADMIN_SID',
    'LOCATION_ADMISSION_UNCONFIRMED',
    'LOCATION_BASELINE_REFUSED',
    'LOCATION_BUDGET_ARGUMENTS',
    'LOCATION_BUDGET_NOT_ADMITTED',
    'LOCATION_BUDGET_UNCONFIRMED',
    'LOCATION_CAP_REFERENCE_MISSING',
    'LOCATION_CHILD_BIRTH',
    'LOCATION_CHILD_CHANGED',
    'LOCATION_CHILD_CONTRADICTION',
    'LOCATION_CHILD_EXIT',
    'LOCATION_CHILD_NOT_LIVE',
    'LOCATION_CHILD_PARENT_UNCONFIRMED',
    'LOCATION_CHILD_TOKEN',
    'LOCATION_CURRENT_IMAGE_REFUSED',
    'LOCATION_DUPLICATE_PROCESS',
    'LOCATION_GROUP_BOUND',
    'LOCATION_HANDLE',
    'LOCATION_HOST_CLOCK',
    'LOCATION_HOST_DEADLINE',
    'LOCATION_HOST_RESERVE',
    'LOCATION_IMAGE_CLOSE',
    'LOCATION_IMAGE_NAME',
    'LOCATION_IMAGE_REFUSED',
    'LOCATION_LEDGER_BOUND',
    'LOCATION_MESSAGE_UNCONFIRMED',
    'LOCATION_PARENT_TOKEN',
    'LOCATION_PAYLOAD_SCOPE',
    'LOCATION_PIN_CHANGED',
    'LOCATION_PROCESS_TIMES',
    'LOCATION_READ_CANCELLED',
    'LOCATION_READ_CAP_INACTIVE',
    'LOCATION_READ_PIN_MISSING',
    'LOCATION_READ_RELEASE_RESERVED',
    'LOCATION_RESULT_SHAPE',
    'LOCATION_ROOT_REFUSED',
    'LOCATION_SNAPSHOT_BOUND',
    'LOCATION_SNAPSHOT_CLOSE',
    'LOCATION_SNAPSHOT_END',
    'LOCATION_SNAPSHOT_FIRST',
    'LOCATION_TEMP_IDENTITY',
    'LOCATION_TEMP_SCOPE',
    'LOCATION_TOKEN_CLOSE',
    'LOCATION_TOKEN_ELEVATION',
    'LOCATION_TOKEN_IDENTITY',
    'LOCATION_TOKEN_INTEGRITY',
    'LOCATION_TRANSITION_NOT_ACKNOWLEDGED',
    'LOCATION_WATCHER_JOIN_ALREADY_ATTEMPTED',
    'LOCATION_WATCHER_JOIN_UNCONFIRMED',
    'LOCATION_WATCHER_NOT_ARMED',
    'LOCATION_WATCHER_RELEASE_UNCONFIRMED',
    'LOCATION_WITNESS_ARGUMENTS',
    'LOCATION_WITNESS_CUSTODY_UNCONFIRMED',
    'LOCATION_WITNESS_REQUIRED',
    'NATIVE_EXCEPTION_RETAINED',
    'NATIVE_SETUP_EXCEPTION_RETAINED',
    'OPEN_PIN',
    'OP_ALREADY_SUBMITTED',
    'OP_ARGUMENTS',
    'PIN_CHANGED_BEFORE_CREATION',
    'ROOT_CHARACTER_INVALID',
    'ROOT_COMPONENT_INVALID',
    'ROOT_DEPTH',
    'ROOT_DEVICE_REFUSED',
    'ROOT_INVALID',
    'SETUP_ACTION_ALREADY_SUBMITTED',
    'SETUP_ACTION_BUTTON_MISMATCH',
    'SETUP_ACTION_BUTTON_NOT_READY',
    'SETUP_ACTION_CHOICES_REQUIRED',
    'SETUP_ACTION_CHOICES_STYLE_UNCONFIRMED',
    'SETUP_ACTION_CHOICES_TEXT_REQUIRED',
    'SETUP_ACTION_CONTROL_AMBIGUOUS',
    'SETUP_ACTION_CONTROL_MISSING',
    'SETUP_ACTION_CONTROL_NOT_READY',
    'SETUP_ACTION_EDIT_REQUIRED',
    'SETUP_ACTION_LAUNCH_CHOICE_MISMATCH',
    'SETUP_ACTION_MESSAGE_UNCONFIRMED',
    'SETUP_ACTION_READONLY_EDIT_REQUIRED',
    'SETUP_ACTION_REVIEW_REQUIRED',
    'SETUP_ACTION_ROOT_CHANGED',
    'SETUP_ACTION_ROOT_ENDED',
    'SETUP_ACTION_TARGET_MISMATCH',
    'SETUP_ACTION_TEXT_BOUND',
    'SETUP_ACTION_TEXT_UNCONFIRMED',
    'SETUP_CALLBACK_FRAME_BOUND',
    'SETUP_CALLBACK_FRAME_LIMIT',
    'SETUP_CALLBACK_UNCONFIRMED',
    'SETUP_CANARY_FIXED_IMAGE',
    'SETUP_CANARY_VARIANT',
    'SETUP_CAPABILITY_INVALIDATED',
    'SETUP_CAPABILITY_REQUIRED',
    'SETUP_CAPABILITY_UNISSUED',
    'SETUP_CHECK_INVALID',
    'SETUP_CHECK_UNCONFIRMED',
    'SETUP_CLASS_UNCONFIRMED',
    'SETUP_COMMAND_BOUND',
    'SETUP_CONTROL_CHANGED',
    'SETUP_CONTROL_ID_BOUND',
    'SETUP_CONTROL_LIMIT',
    'SETUP_CONTROL_PROCESS_CHANGED',
    'SETUP_CONTROL_REPEATED',
    'SETUP_CONTROL_SAMPLE_LIMIT',
    'SETUP_CONTROL_STORAGE_REQUIRED',
    'SETUP_CONTROL_STYLE_UNCONFIRMED',
    'SETUP_CONTROL_TEXT_BOUND',
    'SETUP_CONTROL_TEXT_UNCONFIRMED',
    'SETUP_CREATED_IMAGE_IDENTITY',
    'SETUP_CREATED_IMAGE_PATH',
    'SETUP_CREATED_IMAGE_QUERY',
    'SETUP_CREATED_PROCESS_REQUIRED',
    'SETUP_DIALOG_CHANGED',
    'SETUP_DIALOG_ENUMERATION_UNCONFIRMED',
    'SETUP_DRIVE_MAPPING',
    'SETUP_DRIVE_MAPPING_CHANGED',
    'SETUP_ENVIRONMENT_BOUND',
    'SETUP_ENVIRONMENT_UNAVAILABLE',
    'SETUP_FILE_DIGEST',
    'SETUP_FILE_ID_CHANGED',
    'SETUP_FILE_PARENT_MISMATCH',
    'SETUP_FILE_SIZE',
    'SETUP_FILE_SIZE_BOUND',
    'SETUP_FILE_SIZE_QUERY',
    'SETUP_FIXED_IMAGE',
    'SETUP_INSTALL_PLAN_REQUIRED',
    'SETUP_INSTALL_TARGET_IS_STAGE',
    'SETUP_LAUNCH_DOS_IDENTITY',
    'SETUP_LAUNCH_PATH_ALIAS',
    'SETUP_NATIVE_ARCHITECTURE_UNCONFIRMED',
    'SETUP_NEXT_BUTTON_CHANGED',
    'SETUP_NEXT_BUTTON_NOT_READY',
    'SETUP_NEXT_LIMIT',
    'SETUP_NEXT_LOCATION_AMBIGUOUS',
    'SETUP_NEXT_LOCATION_CHANGED',
    'SETUP_NEXT_LOCATION_MISSING',
    'SETUP_NEXT_LOCATION_UNCONFIRMED',
    'SETUP_NEXT_MESSAGE_UNCONFIRMED',
    'SETUP_NEXT_NONDEFAULT_OPTIONS',
    'SETUP_NEXT_NOT_ADMITTED',
    'SETUP_NEXT_WRONG_PAGE',
    'SETUP_OBSERVER_ENABLE_UNCONFIRMED',
    'SETUP_PARENT_ARCHITECTURE_UNCONFIRMED',
    'SETUP_PIN_CHANGED',
    'SETUP_PIN_REQUIRED',
    'SETUP_PREPARE_ARGUMENTS',
    'SETUP_ROOT_ENDED_DURING_SAMPLE',
    'SETUP_STARTUP_NOT_ADMITTED',
    'SETUP_WINDOW_ENUMERATION_LIMIT',
    'TOKEN_BOUND',
    'TOKEN_INFO',
]);
function emitLocationAdmission(stage, problem) {
    const safeStage = locationAdmissionStages.includes(stage) ? stage : 'unknown';
    let reason = 'other';
    for (const value of [problem?.code, problem?.message]) {
        if (typeof value !== 'string') continue;
        const normalized = value.startsWith('WINDOWS_NATIVE_')
            ? value.slice('WINDOWS_NATIVE_'.length)
            : value;
        if (locationAdmissionReasons.has(normalized)) {
            reason = normalized;
            break;
        }
    }
    console.log('HUB_ASSISTED_SETUP_LOCATION_ADMISSION stage=' + safeStage + ' reason=' + reason);
}
let phase;
let finishDetail;
let finishAmbiguityCallback;
const finishWorkerStages = Object.freeze([
    'unknown',
    'platform-elevation',
    'profile-singleton',
    'ready',
    'context',
    'transaction',
    'post-transaction',
    'response-write',
    'txn-review',
    'txn-lock',
    'txn-recheck',
    'txn-space',
    'txn-verify-source',
    'txn-uninstaller',
    'txn-stage-meta',
    'txn-copy',
    'txn-verify-stage',
    'txn-activate',
    'txn-integrate',
    'txn-release',
    'lock-parent',
    'lock-work',
    'lock-existing',
    'lock-owner-live',
    'lock-stale-remove',
    'lock-identity',
    'lock-create',
    'lock-write',
    'lock-sync',
    'lock-close',
    'identity-root',
    'identity-image',
    'identity-spawn',
    'identity-timeout',
    'identity-nonzero',
    'identity-query',
    'identity-module',
    'identity-time',
    'identity-serialize',
    'identity-nonjson',
    'identity-shape',
    'identity-pid',
    'identity-path',
    'identity-time-reply',
    'identity-absent',
    'identity-self-path',
    'identity-lock-serialize',
    'txn-recheck-busy-query',
    'txn-recheck-busy-timeout',
    'txn-recheck-busy-json',
    'txn-recheck-busy-paths',
    'txn-recheck-busy-uninspectable',
    'txn-recheck-busy-compare',
    'txn-recheck-busy-live',
    'txn-recheck-probe',
    'txn-recheck-token',
    'txn-recheck-recovery',
    'txn-recheck-owned',
    'txn-recheck-inventory',
    'txn-int-prior',
    'txn-int-shortcut-read',
    'txn-int-shortcut-remove',
    'txn-int-shortcut-parent',
    'txn-int-shortcut-ancestry',
    'txn-int-shortcut-write',
    'txn-int-shortcut-digest',
    'txn-int-shortcut-save',
    'txn-int-reg-read',
    'txn-int-reg-write',
    'txn-int-reg-save',
    'txn-int-final-owner',
    'txn-reg-key',
    'txn-reg-root',
    'txn-reg-image',
    'txn-reg-spawn',
    'txn-reg-timeout',
    'txn-reg-nonzero',
    'txn-reg-json',
    'txn-reg-conflict',
]);
const finishStreams = Object.freeze(['reported', 'pending', 'unconfirmed']);
const finishWorkerFailures = Object.freeze([
    'status-not-zero',
    'response-not-ok',
    'both',
    'conflicting',
    'not-reported',
]);
const finishWorkerDetails = Object.freeze([
    'reported',
    'pending',
    'unconfirmed',
    'conflicting',
    'not-reported',
]);
const finishWorkerLaunches = Object.freeze(['launch-error', 'exit-zero', 'exit-nonzero']);
const finishWorkerResponses = Object.freeze([
    'unconfirmed',
    'not-visible',
    'unbound',
    'mismatch',
    'ambiguous',
    'current-invalid',
    'current-not-ok',
    'current-ok',
]);
const finishAmbiguityFields = Object.freeze([
    'streamStatus',
    'reviewMessageAttempted',
    'reviewLeaveReported',
    'installWorkerOkReported',
    'finishMessageReturned',
    'finishLeaveReported',
    'installWorkerFailureReport',
    'installWorkerDetailStatus',
    'installWorkerLaunchClass',
    'installWorkerResponseClass',
    'installWorkerStageClass',
]);
function finishAmbiguityDiagnostic(state, snapshot) {
    // Only a fixed projection of one existing read. Do not echo error or window/INI data.
    const unknown = (kind) =>
        ' callback=' +
        kind +
        ' stream=unknown reviewLeave=unknown workerOk=unknown finishLeave=unknown' +
        ' worker=unknown detail=unknown launch=unknown response=unknown stage=unknown';
    if (state === 'native-read-refused' || state === 'validation-refused') return unknown(state);
    if (state !== 'observed') return unknown('unknown');
    const checked = Object.create(null);
    try {
        if (!snapshot || Object.getPrototypeOf(snapshot) !== Object.prototype)
            return unknown('projection-refused');
        for (const field of finishAmbiguityFields) {
            const descriptor = Object.getOwnPropertyDescriptor(snapshot, field);
            if (!descriptor || !Object.hasOwn(descriptor, 'value'))
                return unknown('projection-refused');
            checked[field] = descriptor.value;
        }
    } catch {
        return unknown('projection-refused');
    }
    const {
        streamStatus: stream,
        reviewMessageAttempted: reviewAttempted,
        reviewLeaveReported: reviewLeave,
        installWorkerOkReported: workerOk,
        finishMessageReturned: finishReturned,
        finishLeaveReported: finishLeave,
        installWorkerFailureReport: worker,
        installWorkerDetailStatus: detail,
        installWorkerLaunchClass: launch,
        installWorkerResponseClass: response,
        installWorkerStageClass: stage,
    } = checked;
    if (
        reviewAttempted !== true ||
        finishReturned !== false ||
        typeof reviewLeave !== 'boolean' ||
        typeof workerOk !== 'boolean' ||
        typeof finishLeave !== 'boolean' ||
        !finishStreams.includes(stream) ||
        !finishWorkerFailures.includes(worker) ||
        !finishWorkerDetails.includes(detail)
    )
        return unknown('projection-refused');
    if (
        detail === 'reported'
            ? stream !== 'reported' ||
              workerOk ||
              finishLeave ||
              !['status-not-zero', 'response-not-ok', 'both'].includes(worker) ||
              !finishWorkerLaunches.includes(launch) ||
              !finishWorkerResponses.includes(response) ||
              !finishWorkerStages.includes(stage)
            : launch !== 'unknown' || response !== 'unknown' || stage !== 'unknown'
    )
        return unknown('projection-refused');
    const flag = (value) => (value ? 'yes' : 'no');
    return (
        ' callback=observed stream=' +
        stream +
        ' reviewLeave=' +
        flag(reviewLeave) +
        ' workerOk=' +
        flag(workerOk) +
        ' finishLeave=' +
        flag(finishLeave) +
        ' worker=' +
        worker +
        ' detail=' +
        detail +
        ' launch=' +
        launch +
        ' response=' +
        response +
        ' stage=' +
        stage
    );
}
function finishFailureLine(currentPhase, code, ambiguity) {
    const suffix =
        currentPhase === 'finish' && code === 'FINISH_PAGE_AMBIGUOUS'
            ? (ambiguity ?? finishAmbiguityDiagnostic('unknown'))
            : '';
    return 'HUB_ASSISTED_SETUP_FAILURE phase=' + currentPhase + ' code=' + code + suffix;
}
const finishDetails = new Set([
    'FINISH_PAGE_WAIT',
    'FINISH_PAGE_SAMPLE',
    'FINISH_PAGE_TRACE',
    'FINISH_PAGE_ROOT',
    'FINISH_PAGE_AMBIGUOUS',
    'FINISH_PAGE_ASSOCIATION',
    'FINISH_PAGE_WINDOW',
    'FINISH_PAGE_BUTTON_COUNT',
    'FINISH_PAGE_CAPTION_COUNT',
    'FINISH_PAGE_NOT_OBSERVED',
    'FINISH_MID_CALL',
    'FINISH_MID_REPORT',
    'FINISH_MID_ROOT',
    'FINISH_MID_REVIEW_RETURN',
    'FINISH_MID_REVIEW_LEAVE',
    'FINISH_MID_WORKER_OK',
    'FINISH_MID_WORKER_FAILURE',
    'FINISH_MID_WORKER_DETAIL',
    'FINISH_MID_FINISH_LEAVE',
    'FINISH_ACTION_CALL',
    'FINISH_ACTION_REPORT',
    'FINISH_ACTION_ROOT',
    'FINISH_ACTION_NAME',
    'FINISH_ACTION_RETURN',
]);
function finishFailureCode(currentPhase, detail, code) {
    return currentPhase === 'finish' &&
        finishDetails.has(detail) &&
        (code === 'ERR_ASSERTION' || code === 'OTHER')
        ? detail
        : code;
}
function enter(value) {
    phase = value;
    console.log('HUB_ASSISTED_SETUP_NODE_PHASE ' + value);
}
enter('preflight');
async function main() {
    const [
        commit,
        tree,
        run,
        sid,
        setupSha,
        setupBytes,
        addonSha,
        expectedVersion,
        hostDeadline,
        witness,
    ] = process.argv.slice(2);
    assert.match(hostDeadline, /^[1-9][0-9]{0,18}$/);
    assert.ok(['busy', 'repair', 'recovery', 'remove'].includes(witness));
    assert.equal(process.platform, 'win32');
    assert.equal(process.arch, 'x64');
    for (const hex of [commit, tree]) assert.match(hex, /^[a-f0-9]{40}$/);
    for (const hex of [setupSha, addonSha]) assert.match(hex, hashPattern);
    assert.match(run, /^[1-9][0-9]{0,20}$/);
    assert.match(sid, /^S-1-5-21-[0-9-]+$/);
    assert.match(expectedVersion, /^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i);
    const home = fs.realpathSync.native(process.env.USERPROFILE);
    const local = fs.realpathSync.native(process.env.LOCALAPPDATA);
    const roaming = fs.realpathSync.native(process.env.APPDATA);
    const temp = fs.realpathSync.native(process.env.TEMP);
    for (const dir of [home, local, roaming, temp, stage]) plain(dir, true);
    assert.ok(
        samePath(local, path.join(home, 'AppData', 'Local')) &&
            samePath(roaming, path.join(home, 'AppData', 'Roaming')) &&
            samePath(temp, path.join(local, 'Temp')),
    );
    assert.ok(samePath(fs.realpathSync.native(process.env.TMP), temp));
    const tempBaseline = locationBind.snapshot(temp);
    const target = path.join(local, 'HubObservedSetup-' + run);
    let setupNamespace;
    function reportCurrentFailure() {
        let category = 'unavailable';
        try {
            if (setupNamespace) {
                const { prebound, token, probeSHA256 } = setupNamespace;
                locationBind.recheckFresh(tempBaseline, prebound, locationBind.snapshot(temp));
                const current = currentInstallFailure(prebound.dir, {
                    root: target,
                    token,
                    probeSHA256,
                });
                locationBind.recheckFresh(tempBaseline, prebound, locationBind.snapshot(temp));
                category = current;
            }
        } catch {
            // Unavailable state cannot attribute the worker failure or admit another action.
        }
        console.error('HUB_ASSISTED_SETUP_CURRENT_FAILURE category=' + category);
    }
    assert.ok(target.length <= 220 && isMissing(target));
    const archive = path.join(stage, name),
        addonPath = path.join(stage, 'windows_installer_authority.node');
    assert.deepEqual(identity(archive), { bytes: Number(setupBytes), sha256: setupSha });
    assert.equal(identity(addonPath, 16777216).sha256, addonSha);
    const info = json(archive + '.info.json').value;
    assert.deepEqual(
        Object.keys(info).sort(),
        [
            'schemaVersion',
            'product',
            'platform',
            'arch',
            'version',
            'commit',
            'asset',
            'bytes',
            'sha256',
            'payloadManifestSHA256',
        ].sort(),
    );
    for (const [k, v] of Object.entries({
        schemaVersion: 1,
        product: 'dev.diagnostichub.desktop',
        platform: 'win32',
        arch: 'x64',
        version: expectedVersion,
        commit,
        asset: name,
        bytes: Number(setupBytes),
        sha256: setupSha,
    }))
        assert.equal(info[k], v);
    assert.match(info.payloadManifestSHA256, hashPattern);
    const native = require(addonPath);
    const cap = native.prepareSetupInstall({
        root: stage,
        bytes: info.bytes,
        sha256: setupSha,
        expectedInstallRoot: target,
    });
    const invoke = async (op) => {
        const raw = await native[op](cap);
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
    };
    enter('native-pin');
    await invoke('pinSetup');
    await invoke('acquireSetupLifetime');
    enter('native-launch');
    let root;
    const startupStarted = performance.now();
    try {
        root = await invoke('launchSetupProcess');
        assert.ok(
            root.createdByThisOwner && root.processHandleRetained && !root.processExitObserved,
        );
        assert.match(root.creationTime100ns, /^[1-9]\d+$/);
        assert.ok(Number.isSafeInteger(root.pid) && root.pid > 0);
    } catch (problem) {
        const stage =
            /^(?:precheck|environment|token|stdio|win32-create|handle-adoption|root-sample)$/.test(
                problem?.setupLaunchPhase,
            )
                ? problem.setupLaunchPhase
                : 'unknown';
        const system = [
            0, 2, 3, 5, 6, 50, 87, 123, 126, 193, 206, 267, 577, 740, 1314, 1326, 1385, 1450, 1816,
        ].includes(problem?.setupSystemError)
            ? problem.setupSystemError
            : 'OTHER';
        console.error('HUB_ASSISTED_SETUP_LAUNCH_NATIVE stage=' + stage + ' win32=' + system);
        let custody = 'unverified';
        try {
            const terminal = await invoke('sampleSetupProcess');
            if (
                terminal.unconfirmedHandleOutput ||
                (terminal.creationAttempted && !terminal.creationReturned)
            )
                custody = 'creation-unknown';
            else if (
                !terminal.createdByThisOwner &&
                terminal.pid === null &&
                !terminal.processHandleRetained &&
                !terminal.threadHandleRetained
            ) {
                custody = 'not-created';
                // Native release independently verifies terminal authority and never closes a live process.
                const released = await invoke('releaseSetupHandles');
                if (released.ownedHandlesClosed && !released.retainedUnknown)
                    custody = 'never-created-observer-released';
            } else if (terminal.processExitObserved) {
                custody = 'early-exit';
                const observed = await invoke('observeSetupCallbacks');
                if (observed.stdoutEOF && observed.stderrEOF) {
                    const released = await invoke('releaseSetupHandles');
                    if (released.ownedHandlesClosed && !released.retainedUnknown)
                        custody = 'early-exit-observer-released';
                }
            } else if (terminal.createdByThisOwner) custody = 'live-retained';
        } catch {
            // No force, fallback, close retry, or unknown lifecycle claim.
        }
        console.error('HUB_ASSISTED_SETUP_LAUNCH_CUSTODY ' + custody);
        throw problem;
    }
    const bound = (candidate, live = true) => {
        assert.equal(candidate.pid, root.pid);
        assert.equal(candidate.creationTime100ns, root.creationTime100ns);
        assert.ok(candidate.createdByThisOwner && candidate.processHandleRetained);
        assert.equal(candidate.processExitObserved, !live);
    };
    let samples = 0;
    function finishTrace(snapshot, attempt) {
        const r = snapshot?.root;
        const identity =
            r &&
            r.pid === root.pid &&
            r.creationTime100ns === root.creationTime100ns &&
            r.createdByThisOwner === true &&
            r.processHandleRetained === true
                ? r.processExitObserved === true
                    ? 'exited'
                    : r.processExitObserved === false
                      ? 'live'
                      : 'unknown'
                : 'identity-mismatch';
        const reason = [
            'root-exited',
            'no-root-dialog',
            'ambiguous-root-dialog',
            'sampled',
        ].includes(snapshot?.reason)
            ? snapshot.reason
            : 'unknown';
        const association =
            snapshot?.association === 'owned-root-dialog' ? 'owned-root-dialog' : 'other';
        const rows = Array.isArray(snapshot?.controls) ? snapshot.controls : [];
        const ids = rows.filter((x) => x?.visible === true && x.controlId === 1);
        const count = ids.length === 0 ? '0' : ids.length === 1 ? '1' : '2plus';
        const b = ids.length === 1 ? ids[0] : null;
        const label = ['finish', 'close', 'install', 'next', 'cancel', 'back'].includes(b?.label)
            ? b.label
            : 'other';
        const enabled = b?.enabled === true ? 'yes' : b?.enabled === false ? 'no' : 'unknown';
        const clas = b?.className === 'button' ? 'button' : 'other';
        const progress = rows.some((x) => x?.visible === true && x.label === 'progress')
            ? 'yes'
            : 'no';
        const review = rows.some((x) => x?.visible === true && x.label === 'review') ? 'yes' : 'no';
        const topology =
            identity === 'live' &&
            reason === 'ambiguous-root-dialog' &&
            snapshot?.association === 'unassociated' &&
            snapshot?.rootWindow === null &&
            Array.isArray(snapshot.controls) &&
            rows.length === 0 &&
            [
                'owner-linked-modal-like',
                'owner-linked-other',
                'no-pair-link-observed',
                'many-unclassified',
                'unstable',
            ].includes(snapshot?.finishTopology)
                ? snapshot.finishTopology
                : 'not-applicable';
        console.log(
            'HUB_ASSISTED_SETUP_FINISH_SAMPLE sample=' +
                String(attempt) +
                ' root=' +
                identity +
                ' reason=' +
                reason +
                ' association=' +
                association +
                ' id1=' +
                count +
                ' label=' +
                label +
                ' enabled=' +
                enabled +
                ' class=' +
                clas +
                ' progress=' +
                progress +
                ' review=' +
                review +
                ' topology=' +
                topology,
        );
    }
    function finishCallbacks(snapshot) {
        const bool = (value) => (value === true ? 'yes' : value === false ? 'no' : 'unknown');
        const stream = ['reported', 'pending', 'unconfirmed'].includes(snapshot?.streamStatus)
            ? snapshot.streamStatus
            : 'unknown';
        const workerFailure = [
            'status-not-zero',
            'response-not-ok',
            'both',
            'conflicting',
            'not-reported',
        ].includes(snapshot?.installWorkerFailureReport)
            ? snapshot.installWorkerFailureReport
            : 'unknown';
        const detailStatus = [
            'reported',
            'pending',
            'unconfirmed',
            'conflicting',
            'not-reported',
        ].includes(snapshot?.installWorkerDetailStatus)
            ? snapshot.installWorkerDetailStatus
            : 'unknown';
        const detailField = (value, allowed) =>
            detailStatus === 'reported' && allowed.includes(value) ? value : 'unknown';
        const detailLaunch = detailField(snapshot?.installWorkerLaunchClass, [
            'launch-error',
            'exit-zero',
            'exit-nonzero',
        ]);
        const detailResponse = detailField(snapshot?.installWorkerResponseClass, [
            'unconfirmed',
            'not-visible',
            'unbound',
            'mismatch',
            'ambiguous',
            'current-invalid',
            'current-not-ok',
            'current-ok',
        ]);
        const detailStage = detailField(snapshot?.installWorkerStageClass, finishWorkerStages);
        console.log(
            'HUB_ASSISTED_SETUP_WORKER_DETAIL status=' +
                detailStatus +
                ' launch=' +
                detailLaunch +
                ' response=' +
                detailResponse +
                ' stage=' +
                detailStage,
        );
        console.log(
            'HUB_ASSISTED_SETUP_FINISH_CALLBACKS reviewAttempted=' +
                bool(snapshot?.reviewMessageAttempted) +
                ' reviewReturned=' +
                bool(snapshot?.reviewMessageReturned) +
                ' reviewLeave=' +
                bool(snapshot?.reviewLeaveReported) +
                ' installWorkerOk=' +
                bool(snapshot?.installWorkerOkReported) +
                ' finishAttempted=' +
                bool(snapshot?.finishMessageAttempted) +
                ' finishLeave=' +
                bool(snapshot?.finishLeaveReported) +
                ' stream=' +
                stream +
                ' workerFailure=' +
                workerFailure,
        );
    }
    async function observePage(marker, button) {
        const isFinish = marker === null && button === 'finish';
        const isReview = marker === 'review' && button === 'install';
        for (let attempt = 0; attempt < 5 && samples < 25; attempt++) {
            await sleep(600);
            samples++;
            if (isFinish) finishDetail = 'FINISH_PAGE_SAMPLE';
            let s;
            try {
                s = await invoke('observeSetupControls');
            } catch (problem) {
                if (isReview) traceReviewTextFault('observe', problem);
                if (marker === null && button === 'finish')
                    console.log(
                        'HUB_ASSISTED_SETUP_FINISH_SAMPLE sample=' +
                            String(attempt + 1) +
                            ' root=unknown reason=sampling-failure association=other id1=0 label=other enabled=unknown class=other progress=no review=no topology=not-applicable',
                    );
                if (marker === 'welcome-body')
                    console.log(
                        'HUB_ASSISTED_SETUP_WELCOME sample=' +
                            String(attempt + 1) +
                            ' dialog=sampling-failure nextId=0 nextMatch=0 captionMatch=0',
                    );
                throw problem;
            }
            if (isFinish) {
                finishDetail = 'FINISH_PAGE_TRACE';
                finishTrace(s, attempt + 1);
                finishDetail = 'FINISH_PAGE_ROOT';
            }
            try {
                bound(s.root);
            } catch (problem) {
                if (marker === 'welcome-body')
                    console.log(
                        'HUB_ASSISTED_SETUP_WELCOME sample=' +
                            String(attempt + 1) +
                            ' dialog=identity-mismatch nextId=0 nextMatch=0 captionMatch=0',
                    );
                throw problem;
            }
            if (marker === 'welcome-body') {
                const dialog =
                    s.reason === 'no-root-dialog'
                        ? 'absent'
                        : s.reason === 'ambiguous-root-dialog'
                          ? 'ambiguous'
                          : s.reason === 'sampled' &&
                              s.association === 'owned-root-dialog' &&
                              s.rootWindow?.pid === root.pid &&
                              /^[1-9][0-9]{0,19}$/.test(s.rootWindow.handle)
                            ? 'owned-32770'
                            : 'identity-mismatch';
                const rows =
                    dialog === 'owned-32770' && Array.isArray(s.controls) ? s.controls : [];
                const nextId = rows.filter((x) => x.visible && x.controlId === 1);
                const next = nextId.filter(
                    (x) => x.enabled && x.className === 'button' && x.label === 'next',
                );
                const caption = rows.filter(
                    (x) => x.visible && x.className === 'static' && x.label === 'welcome-body',
                );
                const visible = rows.filter((x) => x.visible);
                const readonly = visible.filter(
                    (x) =>
                        x.className === 'static' &&
                        [
                            'stock-refused-architecture',
                            'stock-refused-windows-version',
                            'stock-refused-allusers',
                            'nsis-temp-error',
                        ].includes(x.label),
                );
                const startup =
                    startupProgress(visible) ??
                    (readonly.length === 1 ? readonly[0].label : 'unclassified');
                const count = (a) => (a.length === 0 ? '0' : a.length === 1 ? '1' : '2plus');
                console.log(
                    'HUB_ASSISTED_SETUP_WELCOME sample=' +
                        String(attempt + 1) +
                        ' dialog=' +
                        dialog +
                        ' nextId=' +
                        count(nextId) +
                        ' nextMatch=' +
                        count(next) +
                        ' captionMatch=' +
                        count(caption) +
                        ' startup=' +
                        startup,
                );
            }
            if (s.reason === 'no-root-dialog') continue;
            if (isReview && s.reason === 'review-text-timeout') {
                assert.equal(s.association, 'owned-root-dialog');
                assert.equal(s.rootWindow.pid, root.pid);
                assert.match(s.rootWindow.handle, /^[1-9][0-9]{0,19}$/);
                assert.deepEqual(s.controls, []);
                console.log(
                    'HUB_ASSISTED_SETUP_REVIEW sample=' +
                        String(attempt + 1) +
                        ' category=text-timeout',
                );
                continue;
            }
            const ambiguousFinish =
                isFinish &&
                s.reason === 'ambiguous-root-dialog' &&
                s.association === 'unassociated' &&
                s.rootWindow === null &&
                Array.isArray(s.controls) &&
                s.controls.length === 0;
            if (ambiguousFinish) {
                let outcome,
                    observation = 'native-read-refused';
                try {
                    outcome = await invoke('observeSetupCallbacks');
                    observation = 'validation-refused';
                    bound(outcome.root);
                    assert.equal(outcome.reviewMessageReturned, true);
                    assert.equal(outcome.finishMessageAttempted, false);
                    observation = 'observed';
                } catch {
                    // No second read or error content. The existing assertion still refuses.
                }
                finishAmbiguityCallback = finishAmbiguityDiagnostic(observation, outcome);
                if (
                    observation === 'observed' &&
                    outcome.reviewLeaveReported &&
                    !outcome.installWorkerOkReported
                )
                    reportCurrentFailure();
                // Terminal regardless of the report; no action, retry or promotion.
            }
            if (isFinish)
                finishDetail = ambiguousFinish
                    ? 'FINISH_PAGE_AMBIGUOUS'
                    : 'FINISH_PAGE_ASSOCIATION';
            assert.equal(s.association, 'owned-root-dialog');
            if (isFinish) finishDetail = 'FINISH_PAGE_WINDOW';
            assert.equal(s.rootWindow.pid, root.pid);
            if (isFinish) finishDetail = 'FINISH_PAGE_BUTTON_COUNT';
            const b = s.controls.filter((x) => x.visible && x.controlId === 1);
            assert.ok(b.length <= 1);
            if (isFinish) finishDetail = 'FINISH_PAGE_CAPTION_COUNT';
            const captions = s.controls.filter(
                (x) => x.visible && x.className === 'static' && x.label === marker,
            );
            assert.ok(captions.length <= 1);
            if (
                b.length === 1 &&
                b[0].enabled &&
                b[0].label === button &&
                b[0].className === 'button' &&
                (!marker || captions.length === 1)
            ) {
                if (isReview)
                    console.log(
                        'HUB_ASSISTED_SETUP_REVIEW sample=' +
                            String(attempt + 1) +
                            ' category=verified',
                    );
                return;
            }
        }
        if (isFinish) finishDetail = 'FINISH_PAGE_NOT_OBSERVED';
        throw Error(
            marker === 'welcome-body'
                ? 'SETUP_WELCOME_NOT_OBSERVED'
                : 'Owned expected page not observed',
        );
    }
    function traceReviewTextFault(stage, problem) {
        const tags = ['zero-unconfirmed', 'timeout', 'window-invalid', 'access-denied', 'other'];
        const subtype = tags.includes(problem?.setupTextError) ? problem.setupTextError : 'other';
        console.error('HUB_ASSISTED_SETUP_REVIEW_READ stage=' + stage + ' subtype=' + subtype);
    }
    for (const [i, marker] of [
        'welcome-body',
        'application-location',
        'options-maintenance',
    ].entries()) {
        enter(marker);
        if (i === 0) {
            await awaitOwnedWelcome(invoke, bound, root, startupStarted, () => {
                assert.ok(samples < 25);
                samples++;
            });
        } else await observePage(marker, 'next');
        assert.ok(isMissing(target));
        let x;
        try {
            if (i !== 1) x = await invoke('requestSetupNext');
            else {
                let prebound,
                    pin,
                    admissionStage = 'budget-before';
                const notSent = {
                    click: 'not-sent',
                    candidate: 'unseen',
                    named: 'unverified',
                    observationClosed: true,
                };
                try {
                    assert.equal(native.checkSetupLocationBudget(cap, hostDeadline), 'ready');
                    admissionStage = 'bind';
                    prebound = locationBind.bind(temp, tempBaseline, info.payloadManifestSHA256);
                    admissionStage = 'channel-before';
                    assertFreshChannel(prebound.dir, target);
                    admissionStage = 'budget-before-pin';
                    assert.equal(native.checkSetupLocationBudget(cap, hostDeadline), 'ready');
                    admissionStage = 'prepare-pin';
                    pin = prepareNamedPin(native, prebound, commit, info.version);
                    admissionStage = 'pin';
                    await pin.pin();
                    admissionStage = 'budget-after-pin';
                    assert.equal(native.checkSetupLocationBudget(cap, hostDeadline), 'ready');
                    admissionStage = 'namespace-after-pin';
                    locationBind.recheckFresh(tempBaseline, prebound, locationBind.snapshot(temp));
                    admissionStage = 'channel-after-pin';
                    assertFreshChannel(prebound.dir, target);
                } catch (error) {
                    let closed = !pin;
                    if (pin) {
                        try {
                            closed = await pin.release();
                        } catch {
                            closed = false;
                        }
                    }
                    emitLocationAdmission(admissionStage, error);
                    if (
                        ['read-close-unconfirmed', 'namespace-close-unconfirmed'].includes(
                            error?.message,
                        )
                    )
                        closed = false;
                    emitLocation(notSent, closed, false);
                    throw error;
                }
                try {
                    const outcome = await pin.dispatch(cap, hostDeadline);
                    x = typeof outcome === 'string' ? JSON.parse(outcome) : outcome;
                } catch (problem) {
                    let readClosed = problem?.locationReadClosed;
                    if (problem?.locationReleaseEligible === true) {
                        try {
                            readClosed = await pin.release();
                        } catch {
                            readClosed = false;
                        }
                    }
                    emitLocationAdmission('dispatch', problem);
                    emitLocation(
                        problem?.locationWitness ??
                            (problem?.locationReleaseEligible === true ? notSent : undefined),
                        readClosed,
                        false,
                    );
                    throw problem;
                }
                const w = x.locationWitness;
                let schemaMatched = false;
                try {
                    // Schema comparison is an annotation only: it is not secure writer attribution.
                    locationBind.recheckFresh(tempBaseline, prebound, locationBind.snapshot(temp));
                    stableRequest(prebound.dir, { root: target, namespace: prebound.dir });
                    const response = locationBind.read(
                        path.join(prebound.dir, 'setup-response.ini'),
                        65536,
                        true,
                    );
                    assert.equal(
                        parseProbe(response.body, {
                            root: target,
                            profile: path.join(
                                roaming,
                                'DiagnosticHub',
                                'profiles',
                                '(new installation)',
                            ),
                            version: info.version,
                        }),
                        'new-probe-returned',
                    );
                    locationBind.recheckFresh(tempBaseline, prebound, locationBind.snapshot(temp));
                    schemaMatched = isMissing(target);
                    if (schemaMatched)
                        setupNamespace = {
                            prebound,
                            token: probeToken(response.body),
                            probeSHA256: response.sha256,
                        };
                } catch (problem) {
                    // Schema mismatch alone is annotation-only. Unknown JS
                    // file/dir closure is a separate terminal custody fault.
                    if (
                        ['read-close-unconfirmed', 'namespace-close-unconfirmed'].includes(
                            problem?.message,
                        )
                    ) {
                        emitLocationAdmission('post-probe-read', problem);
                        emitLocation(w, false, false);
                        throw problem;
                    }
                    // No raw response or claim of authenticated writer.
                }
                emitLocation(w, x.locationReadClosed, schemaMatched);
                // Original independent synchronous action and owned Options-page gates remain authoritative.
                assert.ok(
                    w &&
                        w.click === 'returned' &&
                        w.observationClosed === true &&
                        x.locationReadClosed === true,
                );
                assert.ok(
                    !(
                        ['live-after-return', 'exit-nonzero'].includes(w.candidate) &&
                        w.named === 'verified'
                    ),
                );
                assert.ok(isMissing(target));
            }
        } catch (problem) {
            if (problem?.message === 'WINDOWS_NATIVE_SETUP_NEXT_MESSAGE_UNCONFIRMED') {
                const tags = [
                    'zero-unconfirmed',
                    'timeout',
                    'window-invalid',
                    'access-denied',
                    'handle-invalid',
                    'parameter-invalid',
                    'other',
                ];
                const subtype = tags.includes(problem?.setupNextMessageError)
                    ? problem.setupNextMessageError
                    : 'other';
                console.error('HUB_ASSISTED_SETUP_NEXT_RETURN phase=' + i + ' subtype=' + subtype);
            }
            throw problem; // no retry, no later page as acknowledgement
        }
        bound(x.root);
        assert.deepEqual([x.action, x.phase, x.messageReturned], ['next', i, true]);
    }
    enter('review');
    await observePage('review', 'install');
    assert.ok(isMissing(target));
    let install;
    try {
        install = await invoke('requestSetupReviewApply');
    } catch (problem) {
        traceReviewTextFault('apply', problem);
        throw problem;
    }
    bound(install.root);
    assert.equal(install.action, 'review-install');
    assert.equal(install.messageReturned, true);
    enter('finish');
    // Worker copying may legitimately need much longer than a page transition.
    finishDetail = 'FINISH_PAGE_WAIT';
    await sleep(45000);
    await observePage(null, 'finish');
    finishDetail = 'FINISH_MID_CALL';
    console.log('HUB_ASSISTED_SETUP_FINISH_PHASE page-observed');
    const mid = await invoke('observeSetupCallbacks');
    finishDetail = 'FINISH_MID_REPORT';
    finishCallbacks(mid);
    finishDetail = 'FINISH_MID_ROOT';
    bound(mid.root);
    finishDetail = 'FINISH_MID_REVIEW_RETURN';
    assert.ok(mid.reviewMessageReturned);
    finishDetail = 'FINISH_MID_REVIEW_LEAVE';
    assert.ok(mid.reviewLeaveReported);
    finishDetail = 'FINISH_MID_WORKER_OK';
    assert.ok(mid.installWorkerOkReported);
    finishDetail = 'FINISH_MID_WORKER_FAILURE';
    assert.ok(mid.installWorkerFailureReport === 'not-reported');
    finishDetail = 'FINISH_MID_WORKER_DETAIL';
    assert.ok(mid.installWorkerDetailStatus === 'not-reported');
    finishDetail = 'FINISH_MID_FINISH_LEAVE';
    assert.ok(!mid.finishLeaveReported);
    console.log('HUB_ASSISTED_SETUP_FINISH_PHASE callback-guard-passed');
    finishDetail = 'FINISH_ACTION_CALL';
    const finish = await invoke('requestSetupFinish');
    finishDetail = 'FINISH_ACTION_REPORT';
    console.log('HUB_ASSISTED_SETUP_FINISH_PHASE action-returned');
    finishDetail = 'FINISH_ACTION_ROOT';
    bound(finish.root, !finish.root.processExitObserved);
    finishDetail = 'FINISH_ACTION_NAME';
    assert.equal(finish.action, 'finish');
    finishDetail = 'FINISH_ACTION_RETURN';
    assert.equal(finish.messageReturned, true);
    enter('normal-exit');
    let closed;
    for (let i = 0; i < 20; i++) {
        await sleep(300);
        const result = await invoke('sampleSetupProcess');
        if (result.processExitObserved) {
            closed = result;
            break;
        }
        bound(result);
    }
    assert.ok(closed);
    bound(closed, false);
    assert.equal(closed.exitCode, 0);
    enter('callback-retirement');
    const final = await invoke('observeSetupCallbacks');
    bound(final.root, false);
    assert.ok(
        final.finishMessageReturned &&
            final.finishLeaveReported &&
            final.reviewLeaveReported &&
            final.installWorkerOkReported &&
            final.installWorkerFailureReport === 'not-reported' &&
            final.installWorkerDetailStatus === 'not-reported',
    );
    assert.deepEqual(
        final.reportedFrames.map((x) => x.event),
        ['review-leave', 'install-worker-ok', 'finish-leave'],
    );
    enter('handle-release');
    await invoke('releaseSetupHandles');
    enter('postimage');
    const candidate = json(path.join(target, descriptor), 4194304),
        installed = json(path.join(target, manifest), 4194304);
    assert.equal(candidate.sha256, info.payloadManifestSHA256);
    const { files: sourceFiles, ...sourceMeta } = candidate.value,
        { files: installedFiles, ...installedMeta } = installed.value;
    assert.deepEqual(sourceMeta, {
        schemaVersion: 1,
        product: 'dev.diagnostichub.desktop',
        layout: 'windows-nsis',
        platform: 'win32',
        arch: 'x64',
        version: info.version,
        sourceCommit: commit,
        entryPoint: entry,
    });
    assert.deepEqual(installedMeta, sourceMeta);
    const source = files(sourceFiles),
        actual = files(installedFiles);
    assert.equal(actual.size, source.size + 2);
    assert.ok(
        !source.has(descriptor) &&
            !source.has(removal) &&
            !source.has(ownerFile) &&
            !source.has(manifest) &&
            !source.has(record),
    );
    for (const [k, v] of source) assert.deepEqual(actual.get(k), v);
    assert.deepEqual(actual.get(descriptor), {
        kind: 'file',
        path: descriptor,
        bytes: candidate.bytes,
        sha256: candidate.sha256,
    });
    assert.ok(actual.has(removal));
    inventory(target, actual, [manifest, ownerFile, record]);
    const observedRecord = json(path.join(target, record)),
        observedOwner = json(path.join(target, ownerFile));
    const r = observedRecord.value,
        o = observedOwner.value,
        id = r.installationId;
    assert.match(id, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
    assert.deepEqual(r, {
        schemaVersion: 1,
        product: sourceMeta.product,
        installationId: id,
        manifestSHA256: installed.sha256,
        profile: 'dedicated',
    });
    assert.equal(o.schemaVersion, 1);
    assert.equal(o.product, r.product);
    assert.equal(o.installationId, id);
    assert.equal(o.root, target);
    assert.deepEqual(o.options, { startMenu: true, desktop: false, launch: false });
    assert.ok(Array.isArray(o.integrations) && o.integrations.length === 2);
    const label = 'Diagnostic Hub (' + id.slice(0, 8) + ').lnk';
    const menu = path.join(
        roaming,
        'Microsoft',
        'Windows',
        'Start Menu',
        'Programs',
        'Diagnostic Hub',
        label,
    );
    enter('integrations');
    const values = {
        DisplayName: 'Diagnostic Hub ' + info.version + ' (' + id.slice(0, 8) + ')',
        DisplayVersion: info.version,
        Publisher: 'Diagnostic Hub contributors',
        InstallLocation: target,
        DisplayIcon: path.join(target, entry),
        UninstallString: '"' + path.join(target, removal) + '" /ROOT="' + target + '"',
        NoModify: '1',
        NoRepair: '1',
    };
    const nativePath = 'resources/diagnostic-hub-setup-native.exe';
    const installedHelper = path.join(target, ...nativePath.split('/'));
    assert.ok(source.has(nativePath));
    assert.equal(identity(installedHelper, 1048576).sha256, source.get(nativePath).sha256);
    function readNativeRegistration(selectedId) {
        const result = spawnSync(installedHelper, ['registration', selectedId], {
            encoding: 'utf8',
            timeout: 15000,
            maxBuffer: 65536,
            windowsHide: true,
        });
        assert.equal(result.status, 0);
        assert.equal(result.stderr, '');
        return result.stdout.replaceAll('\r\n', '\n');
    }
    assert.equal(readNativeRegistration(randomUUID()), 'HUB-WINDOWS-SETUP-1 REGISTRY ABSENT\n');
    const asHex = (value) =>
        value
            .split('')
            .map((unit) => unit.charCodeAt(0).toString(16).padStart(4, '0'))
            .join('');
    const [nativeHeader, ...nativeValues] = readNativeRegistration(id).split('\n');
    assert.equal(nativeHeader, 'HUB-WINDOWS-SETUP-1 REGISTRY PRESENT');
    assert.equal(nativeValues.pop(), '');
    assert.deepEqual(
        nativeValues.sort(),
        Object.entries(values)
            .map(([name, value]) => `1 ${asHex(name)} ${asHex(value)}`)
            .sort(),
    );
    console.log('HUB_ASSISTED_SETUP_NATIVE_REGISTRY present=verified absence=verified');
    const shell = path.join(
        process.env.WINDIR,
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
    );
    function liveIntegrations() {
        const result = spawnSync(
            shell,
            [
                '-NoProfile',
                '-NonInteractive',
                '-File',
                path.join(stage, 'integrations.ps1'),
                '-ExpectedSid',
                sid,
                '-InstallId',
                id,
                '-Menu',
                menu,
            ],
            { encoding: 'utf8', timeout: 12000, maxBuffer: 8192, windowsHide: true },
        );
        assert.equal(result.status, 0);
        assert.equal(result.stderr, '');
        return JSON.parse(result.stdout);
    }
    const live = liveIntegrations();
    assert.deepEqual(live.shortcut, { target: path.join(target, entry), cwd: target });
    assert.deepEqual(live.values, values);
    assert.deepEqual(o.integrations, [
        { kind: 'shortcut', path: menu, sha256: identity(menu, 1048576).sha256 },
        { kind: 'registry', path: live.key, values },
    ]);
    assert.deepEqual(identity(archive), { bytes: info.bytes, sha256: setupSha });
    console.log(
        'HUB_ASSISTED_SETUP_DIAGNOSTIC ' +
            JSON.stringify({
                commit,
                tree,
                run,
                version: info.version,
                setupSha,
                payloadManifestSha: candidate.sha256,
                installedManifestSha: installed.sha256,
                payloadMembers: actual.size,
                reviewObserved: true,
                normalSetupExit: true,
                startMenuVerified: true,
                hkcuVerified: true,
                nativeHKCUVerified: true,
                missingHKCUVerified: true,
                dedicatedProfileDeclared: true,
                applicationLaunched: false,
                releaseAcceptance: false,
            }),
    );

    const payloadIdentity = {
        manifest: installed.sha256,
        owner: observedOwner.sha256,
        record: observedRecord.sha256,
        exe: identity(path.join(target, entry)),
        asar: identity(path.join(target, 'resources', 'app.asar')),
    };
    const installedState = {
        id,
        transaction: o.transactionId,
        setup: { bytes: info.bytes, sha256: setupSha },
        payloadManifest: candidate.sha256,
        payloadIdentity,
        registration: digest(JSON.stringify(live.values)),
        menu: identity(menu, 1048576),
        observer: identity(process.execPath),
        setupProcess: { pid: root.pid, birth: root.creationTime100ns, exitCode: closed.exitCode },
        callbacks: final.reportedFrames.map((x) => x.event),
    };
    function publish(outcome) {
        const record = {
            witness,
            run,
            commit,
            tree,
            version: info.version,
            installedState,
            outcome,
        };
        const value = JSON.stringify(record);
        assert.ok(value.length <= 5400);
        console.log('HUB_INSTALLER_RECORD ' + value);
    }
    function postimage() {
        return {
            manifest: identity(path.join(target, manifest)).sha256,
            owner: identity(path.join(target, ownerFile)).sha256,
            record: identity(path.join(target, record)).sha256,
            exe: identity(path.join(target, entry)),
            asar: identity(path.join(target, 'resources', 'app.asar')),
        };
    }
    const observer = path.join(stage, 'windows-maintenance-witness.exe');
    const observerIdentity = identity(observer, 1048576);
    const safeObservation =
        /^HUB_WINDOWS_MAINTENANCE (?:public-window-observed|public-exit-zero|busy-repair-dispatched|busy-refusal-observed|busy-modal-acknowledged|repair-dispatched|repair-finish-exit-zero|interrupt-repair-dispatched|interrupted-owned-job-retired|recovery-review-observed|recovery-dispatched|recovery-finish-exit-zero|refused-[a-z-]{3,40})$/;
    const modalObservation =
        /^HUB_WINDOWS_BUSY_MODAL sample=[1-6] process=(?:live|exited) windows=[0-9]{1,3} dialogs=[0-9]{1,3} owned=(?:yes|no) primary=(?:none|enabled|disabled) body=(?:none|other|partial|exact) button=(?:none|caption|id-ok)$/;
    const controlObservation =
        /^HUB_WINDOWS_BUSY_CONTROL id=(?:-1|[0-9]{1,5}) owner=verified thread=verified$/;
    const wizardCloseObservation =
        /^HUB_WINDOWS_MAINTENANCE busy-wizard-(?:close-control|cancel-control|window-close)$/;
    const wizardConfirmation = 'HUB_WINDOWS_MAINTENANCE busy-wizard-confirmed-close';
    const wizardExitObservation = /^HUB_WINDOWS_BUSY_WIZARD_EXIT code=[12]$/;
    const busyCloseSample =
        /^HUB_WINDOWS_BUSY_CLOSE sample=[1-6] parent=(?:enabled|unconfirmed) modal=(?:yes|no) close=(?:disabled|enabled|absent) cancel=(?:disabled|enabled|absent) system=(?:enabled|unconfirmed)$/;
    const repairWindowSample =
        /^HUB_WINDOWS_REPAIR_WINDOWS sample=[1-7] dialogs=[0-9]{1,3} owned=(?:yes|no) primary=(?:none|enabled|disabled) button=(?:none|finish|close|repair|other) progress=(?:yes|no) review=(?:yes|no)$/;
    const repairFinishControl =
        /^HUB_WINDOWS_REPAIR_FINISH_CONTROL id=(?:-1|[0-9]{1,5}) wizard=verified thread=verified$/;
    const profile = path.join(roaming, 'DiagnosticHub', 'profiles', id);
    function verifyBusyPostimage() {
        plain(profile, true);
        inventory(target, actual, [manifest, ownerFile, record]);
        assert.equal(json(path.join(target, manifest), 4194304).sha256, installed.sha256);
        assert.equal(json(path.join(target, ownerFile)).sha256, observedOwner.sha256);
        assert.equal(json(path.join(target, record)).sha256, observedRecord.sha256);
        assert.deepEqual(liveIntegrations(), live);
        assert.equal(identity(menu, 1048576).sha256, o.integrations[0].sha256);
        assert.deepEqual(identity(archive), { bytes: info.bytes, sha256: setupSha });
    }
    function maintenance(mode, expected, timeout) {
        assert.deepEqual(identity(observer, 1048576), observerIdentity);
        assert.deepEqual(identity(archive), { bytes: info.bytes, sha256: setupSha });
        const before = locationBind.snapshot(temp);
        const result = spawnSync(observer, [mode, run, info.version], {
            cwd: stage,
            encoding: 'utf8',
            timeout,
            maxBuffer: 8192,
            windowsHide: true,
        });
        const lines = (result.stdout ?? '').trim().split(/\r?\n/);
        for (const line of lines)
            if (
                safeObservation.test(line) ||
                modalObservation.test(line) ||
                controlObservation.test(line) ||
                wizardCloseObservation.test(line) ||
                line === wizardConfirmation ||
                wizardExitObservation.test(line) ||
                busyCloseSample.test(line) ||
                repairWindowSample.test(line) ||
                repairFinishControl.test(line)
            )
                console.log(line);
        if (
            result.status !== 0 &&
            lines.includes(
                'HUB_WINDOWS_MAINTENANCE ' +
                    (mode === 'repair' ? 'repair-dispatched' : 'busy-repair-dispatched'),
            )
        ) {
            let category = 'unavailable';
            try {
                const bound = locationBind.bind(temp, before, info.payloadManifestSHA256);
                locationBind.verifyNamed(bound, commit, info.version);
                category = currentRepairFailure(bound.dir, target);
                locationBind.recheckFresh(before, bound, locationBind.snapshot(temp));
            } catch {
                category = 'unavailable';
            }
            console.log('HUB_ASSISTED_SETUP_REPAIR_RESPONSE category=' + category);
            if (
                mode === 'public-busy' &&
                category === 'busy-live' &&
                lines.includes('HUB_WINDOWS_MAINTENANCE public-window-observed') &&
                lines.includes('HUB_WINDOWS_MAINTENANCE public-exit-zero')
            ) {
                verifyBusyPostimage();
                console.log('HUB_WINDOWS_MAINTENANCE busy-protected-reply-postimage-unchanged');
            }
        }
        assert.equal(result.stderr, '');
        assert.equal(result.status, 0);
        if (mode === 'public-busy') {
            assert.equal(lines.filter((line) => controlObservation.test(line)).length, 1);
            assert.equal(lines.filter((line) => wizardCloseObservation.test(line)).length, 1);
            assert.equal(lines.filter((line) => wizardExitObservation.test(line)).length, 1);
        }
        if (mode === 'repair')
            assert.equal(lines.filter((line) => repairFinishControl.test(line)).length, 1);
        assert.deepEqual(
            lines.filter(
                (line) =>
                    !busyCloseSample.test(line) &&
                    !repairWindowSample.test(line) &&
                    !repairFinishControl.test(line) &&
                    !modalObservation.test(line) &&
                    !controlObservation.test(line) &&
                    !wizardCloseObservation.test(line) &&
                    line !== wizardConfirmation &&
                    !wizardExitObservation.test(line),
            ),
            expected.map((value) => 'HUB_WINDOWS_MAINTENANCE ' + value),
        );
    }
    async function observeRecovery(diskState) {
        assert.deepEqual(identity(observer, 1048576), observerIdentity);
        assert.deepEqual(identity(archive), { bytes: info.bytes, sha256: setupSha });
        const before = locationBind.snapshot(temp);
        const child = spawn(observer, ['recover', run, info.version], {
            cwd: stage,
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe'],
            timeout: 220000,
        });
        const observed = [],
            samples = [];
        const reviewLine = 'HUB_WINDOWS_MAINTENANCE recovery-review-observed';
        const dispatchLine = 'HUB_WINDOWS_MAINTENANCE recovery-dispatched';
        const finishLine = 'HUB_WINDOWS_MAINTENANCE recovery-finish-exit-zero';
        const samplePattern =
            /^HUB_WINDOWS_RECOVERY_WINDOW sample=([1-4]|finish-present|finish-missing) elapsedMs=[0-9]{1,6} setup=(?:live|exit-zero|exit-nonzero|unknown) wizard=(?:enabled|disabled|absent|unknown) modal=(?:ok|other|absent|unknown) title=(?:initial|other|unread|unknown) buttonId1=(?:finish|close|recover|next|unread|other|absent|unknown) buttonEnabled=(?:yes|no|unknown) finishId=(?:-1|[0-9]{1,5}|absent|unknown) progress=(?:yes|no|unknown) completed=(?:yes|no|unknown)$/;
        let bound,
            review,
            fault,
            partial = '',
            outputBytes = 0;
        const closed = new Promise((resolve) =>
            child.once('close', (code, signal) => resolve({ code, signal })),
        );
        const fail = (problem) => {
            fault ??= problem;
            if (!child.stdin.writableEnded) child.stdin.end();
        };
        child.on('error', fail);
        for (const stream of [child.stdin, child.stdout, child.stderr]) stream.on('error', fail);
        child.stderr.on('data', () => fail(Error('SETUP_RECOVERY_UNEXPECTED_STDERR')));
        function observeLine(line) {
            if (safeObservation.test(line)) {
                observed.push(line);
                console.log(line);
                if (line !== reviewLine) return;
                assert.equal(observed.length, 1);
                try {
                    bound = locationBind.bind(temp, before, info.payloadManifestSHA256);
                    locationBind.verifyNamed(bound, commit, info.version);
                    review = readRollbackProbe(bound.dir, {
                        namespace: bound.dir,
                        root: target,
                        profile,
                        version: info.version,
                    });
                    locationBind.recheckFresh(before, bound, locationBind.snapshot(temp));
                } catch (problem) {
                    console.log('HUB_WINDOWS_RECOVERY_REVIEW protected-probe-unverified');
                    throw problem;
                }
                console.log('HUB_WINDOWS_RECOVERY_REVIEW protected-probe-verified');
                child.stdin.end('ROLLBACK_REVIEW_ADMITTED\n');
                return;
            }
            const sample = samplePattern.exec(line)?.[1];
            assert.ok(sample && !samples.includes(sample) && observed.at(-1) === dispatchLine);
            samples.push(sample);
            console.log(line);
            let reply = 'unavailable';
            try {
                locationBind.recheckFresh(before, bound, locationBind.snapshot(temp));
                const current = currentRollbackResponse(bound.dir, { ...review, root: target });
                locationBind.recheckFresh(before, bound, locationBind.snapshot(temp));
                reply = current;
            } catch {
                /* An absent or unbound reply carries no outcome. */
            }
            const { journal, lock, staged } = diskState();
            console.log(
                `HUB_WINDOWS_RECOVERY_EVIDENCE sample=${sample} reply=${reply} journal=${journal} lock=${lock} staged=${staged}`,
            );
        }
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => {
            if (fault) return;
            try {
                outputBytes += Buffer.byteLength(chunk);
                assert.ok(outputBytes <= 8192, 'SETUP_RECOVERY_OUTPUT_BOUND');
                const lines = (partial + chunk).split('\n');
                partial = lines.pop();
                for (const line of lines) observeLine(line.replace(/\r$/, ''));
            } catch (problem) {
                fail(problem);
            }
        });
        const result = await closed;
        assert.equal(fault, undefined);
        assert.equal(partial, '');
        assert.deepEqual(result, { code: 0, signal: null });
        assert.deepEqual(observed, [reviewLine, dispatchLine, finishLine]);
        assert.equal(samples.at(-1), 'finish-present');
    }
    assert.ok(isMissing(profile));
    if (witness === 'busy') {
        enter('public-launch-busy');
        maintenance(
            'public-busy',
            [
                'public-window-observed',
                'busy-repair-dispatched',
                'busy-refusal-observed',
                'busy-modal-acknowledged',
                'public-exit-zero',
            ],
            165000,
        );
        verifyBusyPostimage();
        publish({
            postimage: postimage(),
            menu: identity(menu, 1048576),
            registration: digest(JSON.stringify(liveIntegrations().values)),
        });
        console.log('HUB_WINDOWS_MAINTENANCE busy-postimage-unchanged');
        return;
    }

    enter(witness === 'remove' ? 'owned-removal' : 'repair');
    for (const directory of [path.dirname(path.dirname(profile)), path.dirname(profile), profile]) {
        if (isMissing(directory)) fs.mkdirSync(directory);
        plain(directory, true);
    }
    const reportDir = path.join(profile, 'update-reports');
    if (isMissing(reportDir)) fs.mkdirSync(reportDir);
    plain(reportDir, true);
    const profileMarkers = [
        path.join(profile, 'setup-retention-witness.txt'),
        path.join(reportDir, 'setup-retention-witness.txt'),
    ];
    const markerIdentities = profileMarkers.map((file) => {
        fs.writeFileSync(file, randomUUID() + '\n', { flag: 'wx' });
        return identity(file, 128);
    });
    const saved = [
        path.join(profile, 'known-hosts.json'),
        path.join(reportDir, 'report-72c58ad8-a284-44ba-adaa-2b546460dbb7.json'),
    ];
    const originals = ['known-hosts.json', 'saved-report.json'].map((x) => path.join(stage, x));
    const savedBefore = originals.map((file, index) => {
        fs.copyFileSync(file, saved[index], fs.constants.COPYFILE_EXCL);
        const expected = identity(file, 1048576);
        assert.deepEqual(identity(saved[index], 1048576), expected);
        return expected;
    });
    function retained() {
        const savedAfter = saved.map((file) => identity(file, 1048576));
        const markerAfter = profileMarkers.map((file) => identity(file, 128));
        assert.deepEqual(savedAfter, savedBefore);
        assert.deepEqual(markerAfter, markerIdentities);
        return { savedBefore, savedAfter, markerBefore: markerIdentities, markerAfter };
    }
    if (witness === 'remove') {
        const unrelatedMenu = path.join(path.dirname(menu), 'unrelated-retention-witness.txt');
        fs.writeFileSync(unrelatedMenu, randomUUID() + '\n', { flag: 'wx' });
        const unrelatedIdentity = identity(unrelatedMenu, 128);
        const unrelatedId = randomUUID();
        function registrationWitness(mode) {
            const receipt = spawnSync(
                shell,
                [
                    '-NoProfile',
                    '-NonInteractive',
                    '-File',
                    path.join(stage, 'removal-registry.ps1'),
                    '-ExpectedSid',
                    sid,
                    '-InstallId',
                    id,
                    '-UnrelatedId',
                    unrelatedId,
                    '-Mode',
                    mode,
                ],
                { encoding: 'utf8', timeout: 12000, maxBuffer: 2048, windowsHide: true },
            );
            assert.equal(receipt.status, 0);
            assert.equal(receipt.stderr, '');
            assert.equal(receipt.stdout.trim(), mode);
        }
        registrationWitness('prepare');
        const observed = spawnSync(observer, ['remove', run, info.version], {
            cwd: stage,
            encoding: 'utf8',
            timeout: 220000,
            maxBuffer: 8192,
            windowsHide: true,
        });
        assert.deepEqual(identity(observer, 1048576), observerIdentity);
        assert.equal(observed.status, 0);
        assert.equal(observed.signal, null);
        assert.equal(observed.stderr, '');
        const lines = observed.stdout.trim().split(/\r?\n/);
        assert.deepEqual(
            lines,
            [
                'uninstaller-owned-copy-verified',
                'uninstall-confirmed',
                'uninstall-finish-exit-zero',
            ].map((x) => 'HUB_WINDOWS_MAINTENANCE ' + x),
        );
        lines.forEach((line) => console.log(line));
        assert.ok(isMissing(target));
        assert.ok(isMissing(menu));
        const retired = path.join(
            local,
            '.DiagnosticHub-maintenance-' + digest(target.toLowerCase()).slice(0, 20),
        );
        assert.ok(
            isMissing(path.join(retired, 'journal.json')) &&
                isMissing(path.join(retired, 'lock.json')),
        );
        assert.deepEqual(identity(unrelatedMenu, 128), unrelatedIdentity);
        registrationWitness('verify');

        publish({
            preservation: retained(),
            unrelatedBefore: unrelatedIdentity,
            unrelatedAfter: identity(unrelatedMenu, 128),
            absent: [
                target,
                menu,
                path.join(retired, 'journal.json'),
                path.join(retired, 'lock.json'),
            ].map((file) => isMissing(file)),
        });
        console.log(
            'HUB_WINDOWS_MAINTENANCE owned-remove-profile-and-unrelated-integrations-verified',
        );
        return;
    }
    if (witness === 'recovery') {
        enter('interrupted-recovery');
        const neighbor = path.join(path.dirname(menu), 'DiagnosticHub-Unrelated-Retention.txt');
        fs.writeFileSync(neighbor, randomUUID() + '\n', { flag: 'wx' });
        const neighborBytes = identity(neighbor, 128);
        const workKey = digest(path.resolve(target).toLowerCase()).slice(0, 20);
        const work = path.join(path.dirname(target), '.DiagnosticHub-maintenance-' + workKey);
        const journalPath = path.join(work, 'journal.json'),
            lockPath = path.join(work, 'lock.json');
        const rootBefore = plain(target, true);
        const existing = json(journalPath);
        assert.equal(existing.value.phase, 'candidate-active');
        assert.equal(existing.value.oldDigest, null);
        assert.ok(isMissing(lockPath));
        assert.deepEqual(identity(observer, 1048576), observerIdentity);
        const namespacesBefore = locationBind.snapshot(temp);
        const running = spawn(observer, ['interrupt-repair', run, info.version], {
            cwd: stage,
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        let output = '',
            errors = '',
            observerFault = null,
            ended = false;
        for (const [stream, save] of [
            [
                running.stdout,
                (bytes) => {
                    output += bytes;
                },
            ],
            [
                running.stderr,
                (bytes) => {
                    errors += bytes;
                },
            ],
        ]) {
            stream.setEncoding('utf8');
            stream.on('error', (fault) => {
                observerFault ??= fault;
            });
            stream.on('data', (bytes) => {
                if (output.length + errors.length + bytes.length > 8192) {
                    observerFault ??= Error('SETUP_RECOVERY_OUTPUT_BOUND');
                    return;
                }
                save(bytes);
            });
        }
        running.stdin.on('error', (fault) => {
            observerFault ??= fault;
        });
        const closed = new Promise((resolve) => {
            running.once('error', (fault) => {
                observerFault ??= fault;
            });
            running.once('close', (code, signal) => {
                ended = true;
                resolve({ code, signal });
            });
        });
        let checkpoint, ownerLock, freshPayload, checkpointError;
        const expires = performance.now() + 110000;
        try {
            while (!ended && !observerFault && performance.now() < expires) {
                if (output.includes('HUB_WINDOWS_MAINTENANCE interrupt-repair-dispatched')) {
                    let sample;
                    try {
                        sample = json(journalPath);
                    } catch (fault) {
                        if (fault?.code !== 'ENOENT') throw fault;
                    }
                    if (sample?.value.phase === 'copying') {
                        const transaction = sample.value;
                        assert.equal(transaction.schemaVersion, 1);
                        assert.equal(transaction.product, 'dev.diagnostichub.desktop');
                        assert.equal(transaction.root, target);
                        assert.equal(transaction.installationId, id);
                        assert.match(transaction.transactionId, uuidPattern);
                        assert.notEqual(transaction.transactionId, o.transactionId);
                        assert.equal(transaction.oldDigest, installed.sha256);
                        assert.equal(transaction.candidateDigest, installed.sha256);
                        assert.equal(transaction.candidateVersion, info.version);
                        assert.equal(transaction.integrationsComplete, false);
                        const stageSlot = path.join(work, 'stage-' + transaction.transactionId);
                        assert.equal(
                            json(path.join(stageSlot, manifest), 4194304).sha256,
                            transaction.candidateDigest,
                        );
                        assert.equal(
                            json(path.join(stageSlot, ownerFile)).value.transactionId,
                            transaction.transactionId,
                        );
                        assert.ok(
                            isMissing(path.join(work, 'previous-' + transaction.transactionId)),
                        );
                        const rootNow = plain(target, true);
                        assert.deepEqual(
                            [rootNow.dev, rootNow.ino],
                            [rootBefore.dev, rootBefore.ino],
                        );
                        const lock = json(lockPath);
                        assert.equal(lock.value.product, 'dev.diagnostichub.desktop');
                        assert.equal(lock.value.root, target);
                        assert.match(lock.value.token, uuidPattern);
                        assert.ok(
                            Number.isInteger(lock.value.pid) &&
                                lock.value.pid > 0 &&
                                lock.value.pid <= 0xffffffff,
                        );
                        const birth = /^windows-utc-microseconds:([1-9][0-9]{0,15})$/.exec(
                            lock.value.createdAt,
                        );
                        assert.ok(birth && Number.isSafeInteger(Number(birth[1])));
                        freshPayload = locationBind.bind(
                            temp,
                            namespacesBefore,
                            info.payloadManifestSHA256,
                        );
                        assert.ok(
                            samePath(lock.value.executable, path.join(freshPayload.payload, entry)),
                        );
                        checkpoint = sample;
                        ownerLock = lock;
                        running.stdin.end(
                            `${lock.value.pid} ${birth[1]} ${workKey} ${sample.sha256} ${lock.sha256} ${lock.value.executable}\n`,
                            'utf8',
                        );
                        break;
                    }
                }
                await sleep(8);
            }
            assert.ok(
                checkpoint && ownerLock && freshPayload && !observerFault,
                'SETUP_RECOVERY_CHECKPOINT_UNOBSERVED',
            );
        } catch (error) {
            checkpointError = error;
        } finally {
            if (!running.stdin.writableEnded) running.stdin.end();
        }
        const cutWait = new AbortController();
        let result;
        try {
            result = await Promise.race([closed, sleep(15000, null, { signal: cutWait.signal })]);
        } finally {
            cutWait.abort();
        }
        for (const line of output.trim().split(/\r?\n/))
            if (safeObservation.test(line)) console.log(line);
        if (checkpointError) throw checkpointError;
        assert.deepEqual(result, { code: 0, signal: null });
        assert.equal(errors, '');
        assert.equal(observerFault, null);
        assert.deepEqual(output.trim().split(/\r?\n/), [
            'HUB_WINDOWS_MAINTENANCE interrupt-repair-dispatched',
            'HUB_WINDOWS_MAINTENANCE interrupted-owned-job-retired',
        ]);
        assert.equal(json(journalPath).sha256, checkpoint.sha256);
        assert.equal(json(lockPath).sha256, ownerLock.sha256);
        locationBind.recheckFresh(namespacesBefore, freshPayload, locationBind.snapshot(temp));
        locationBind.verifyNamed(freshPayload, commit, info.version);
        verifyBusyPostimage();
        const transaction = checkpoint.value.transactionId;
        const stageSlot = path.join(work, 'stage-' + transaction);
        function readRecoveryState() {
            let journal = 'unknown',
                lock = 'unknown',
                staged = 'unknown';
            try {
                plain(work, true);
                if (isMissing(journalPath)) journal = 'absent';
                else {
                    const current = json(journalPath);
                    if (current.sha256 === checkpoint.sha256) journal = 'checkpoint';
                    else if (
                        current.value.transactionId === transaction &&
                        current.value.installationId === id &&
                        current.value.root === target &&
                        current.value.oldDigest === installed.sha256 &&
                        current.value.candidateDigest === installed.sha256 &&
                        current.value.phase === 'rolling-back'
                    )
                        journal = 'rolling-back';
                }
                lock = isMissing(lockPath)
                    ? 'absent'
                    : json(lockPath).sha256 === ownerLock.sha256
                      ? 'interrupted-owner'
                      : 'changed';
                if (isMissing(stageSlot)) staged = 'absent';
                else {
                    plain(stageSlot, true);
                    staged = 'present';
                }
            } catch {
                /* Concurrent writes or unbound names leave unknown facts. */
            }
            return { journal, lock, staged };
        }
        function verifyRecoveredPostimage() {
            inventory(target, actual, [manifest, ownerFile, record]);
            assert.equal(json(path.join(target, manifest), 4194304).sha256, installed.sha256);
            assert.equal(json(path.join(target, record)).sha256, observedRecord.sha256);
            const restored = json(path.join(target, ownerFile)).value;
            assert.equal(restored.transactionId, o.transactionId);
            assert.equal(restored.installationId, id);
            assert.deepEqual(restored.options, o.options);
            assert.deepEqual(liveIntegrations(), live);
            assert.deepEqual(restored.integrations, [
                { kind: 'shortcut', path: menu, sha256: identity(menu, 1048576).sha256 },
                { kind: 'registry', path: live.key, values },
            ]);
            for (const leaf of [
                'journal.json',
                'lock.json',
                'stage-' + transaction,
                'previous-' + transaction,
                'cleanup-' + transaction + '.json',
            ])
                assert.ok(isMissing(path.join(work, leaf)));
            assert.deepEqual(
                profileMarkers.map((file) => identity(file, 128)),
                markerIdentities,
            );
            assert.deepEqual(identity(neighbor, 128), neighborBytes);
        }
        try {
            await observeRecovery(readRecoveryState);
        } catch (fault) {
            let postimage = 'unverified';
            try {
                verifyRecoveredPostimage();
                postimage = 'verified';
            } catch {
                /* Keep the native failure while reporting independent readback. */
            }
            console.log('HUB_WINDOWS_RECOVERY_POSTIMAGE afterNativeFailure=' + postimage);
            throw fault;
        }
        verifyRecoveredPostimage();
        publish({
            postimage: postimage(),
            preservation: retained(),
            oldTransaction: o.transactionId,
            interruptedTransaction: transaction,
            restoredTransaction: json(path.join(target, ownerFile)).value.transactionId,
            checkpoint: checkpoint.sha256,
            phase: checkpoint.value.phase,
            oldDigest: checkpoint.value.oldDigest,
            candidateDigest: checkpoint.value.candidateDigest,
            workerPid: ownerLock.value.pid,
            ownerLock: ownerLock.sha256,
            registration: digest(JSON.stringify(liveIntegrations().values)),
            neighborBefore: neighborBytes,
            neighborAfter: identity(neighbor, 128),
            absent: [
                'journal.json',
                'lock.json',
                'stage-' + transaction,
                'previous-' + transaction,
                'cleanup-' + transaction + '.json',
            ].map((leaf) => isMissing(path.join(work, leaf))),
        });
        console.log('HUB_WINDOWS_MAINTENANCE recovery-exact-payload-profile-integrations-verified');
        console.log(
            'HUB_WINDOWS_INTERRUPTION_DIAGNOSTIC ' +
                JSON.stringify({
                    run,
                    commit,
                    tree,
                    setupSha,
                    checkpointSHA256: checkpoint.sha256,
                    originalManifestSHA256: installed.sha256,
                    stockRollback: true,
                    stagedRemoved: true,
                    releaseAcceptance: false,
                }),
        );
        return;
    }
    const missingMember = 'locales/fr.pak';
    const damaged = source.get(missingMember);
    assert.ok(damaged);
    const damagedPath = path.join(target, ...missingMember.split('/'));
    plain(path.dirname(damagedPath), true);
    assert.deepEqual(identity(damagedPath, damaged.bytes), {
        bytes: damaged.bytes,
        sha256: damaged.sha256,
    });
    fs.unlinkSync(damagedPath);
    const missingBeforeRepair = isMissing(damagedPath);
    assert.ok(missingBeforeRepair);
    maintenance('repair', ['repair-dispatched', 'repair-finish-exit-zero'], 220000);
    inventory(target, actual, [manifest, ownerFile, record]);
    const after = json(path.join(target, ownerFile)).value;
    assert.deepEqual(json(path.join(target, record)).value, r);
    assert.equal(json(path.join(target, manifest), 4194304).sha256, installed.sha256);
    assert.equal(after.installationId, id);
    assert.notEqual(after.transactionId, o.transactionId);
    assert.deepEqual(after.options, o.options);
    assert.deepEqual(after.integrations, [
        { kind: 'shortcut', path: menu, sha256: identity(menu, 1048576).sha256 },
        { kind: 'registry', path: live.key, values },
    ]);
    assert.deepEqual(liveIntegrations(), live);
    assert.deepEqual(
        profileMarkers.map((file) => identity(file, 128)),
        markerIdentities,
    );
    publish({
        postimage: postimage(),
        preservation: retained(),
        transaction: after.transactionId,
        damagedMember: 'fr.pak',
        before: { bytes: damaged.bytes, sha256: damaged.sha256 },
        missingAtRepair: missingBeforeRepair,
        repaired: identity(damagedPath),
        registration: digest(JSON.stringify(liveIntegrations().values)),
        menu: identity(menu, 1048576),
    });
    console.log('HUB_WINDOWS_MAINTENANCE repair-payload-profile-integrations-verified');
}
main().catch((problem) => {
    // Only existing finite native reason codes; never print the Error message or values.
    const nativeCode =
        /^(?:WINDOWS_NATIVE_)?(?:CAP|SETUP|NATIVE|HOST|CREATE|CREATED|STDIO|HANDLE|CANCELLED|ASYNC|TOKEN|PIPE|DRIVE|LAUNCH|PROCESS|VOLUME|ATTR|WAIT)_[A-Z0-9_]{1,80}$/;
    const code =
        [problem?.code, problem?.message].find(
            (value) => typeof value === 'string' && nativeCode.test(value),
        ) ?? (problem?.code === 'ERR_ASSERTION' ? 'ERR_ASSERTION' : 'OTHER');
    console.error(
        finishFailureLine(
            phase,
            finishFailureCode(phase, finishDetail, code),
            finishAmbiguityCallback,
        ),
    );
    process.exitCode = 1;
});
