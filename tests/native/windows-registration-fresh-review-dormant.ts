// Dormant exact fresh-only Setup review adapter. Pure capture/validation;
// no filesystem, process, Electron, native, registry or authority. The
// actual original worker must supply the private original observations.
import { createHash } from 'node:crypto';
import path from 'node:path';

const HEX = /^[0-9a-f]{64}$/;
const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
function fail(): never { throw Error('SETUP_GUARDIAN_FRESH_REVIEW_REFUSED'); }

interface Probe {
    root: string;
    state: string;
    installedVersion: string | null;
    candidateVersion: string;
    actions: string[];
    reviewToken: string;
    needsRepair: boolean;
}
interface Choices {
    startMenu: boolean;
    desktop: boolean;
    launch: boolean;
}
export interface ActualSingletonObservation {
    readonly acquiredKey: string;
    readonly acquiredProfile: string;
    readonly appData: string;
    readonly currentUserData: string;
    readonly held: boolean;
}
interface Capture {
    readonly root: string;
    readonly raw: string;
    readonly token: string;
    readonly candidate: string;
    readonly candidateVersion: string;
    readonly actions: readonly string[];
}
export interface FreshAccepted {
    readonly root: string;
    readonly reviewPreimage: string;
    readonly reviewToken: string;
    readonly candidateDigest: string;
    readonly action: 'install';
    readonly consent: true;
    readonly choices: Readonly<Choices>;
    readonly singletonKey: string;
    readonly singletonProfile: string;
}
function localAbsoluteRoot(root: string): boolean {
    return typeof root === 'string' && root.length >= 4 && root.length <= 240 &&
        /^[A-Za-z]:\\/.test(root) && root === path.win32.resolve(root);
}
function fresh(probe: Probe): boolean {
    return probe.state === 'new' && probe.installedVersion === null &&
        probe.needsRepair === false && typeof probe.candidateVersion === 'string' &&
        Array.isArray(probe.actions) && probe.actions.includes('install');
}
function privatePreimage(probe: Probe, raw: string): Capture {
    if (!fresh(probe) || !localAbsoluteRoot(probe.root) ||
        typeof raw !== 'string' || Buffer.byteLength(raw, 'utf8') > 8192 ||
        typeof probe.reviewToken !== 'string' || !HEX.test(probe.reviewToken) ||
        digest(raw) !== probe.reviewToken) fail();
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return fail(); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
        Object.getPrototypeOf(parsed) !== Object.prototype) fail();
    const p = parsed as Record<string, unknown>;
    const keys = Object.keys(p);
    if (keys.join(',') !== 'root,digest,id,candidate,journal' ||
        p.root !== probe.root || p.digest !== null || p.id !== null || p.journal !== null ||
        typeof p.candidate !== 'string' || !HEX.test(p.candidate) || JSON.stringify(p) !== raw) fail();
    return Object.freeze({
        root: probe.root,raw,token: probe.reviewToken,candidate: p.candidate,
        candidateVersion: probe.candidateVersion,
        actions: Object.freeze([...probe.actions]),
    });
}
function sameProbe(probe: Probe, captured: Capture): boolean {
    return fresh(probe) && probe.root === captured.root && probe.reviewToken === captured.token &&
        probe.candidateVersion === captured.candidateVersion &&
        probe.actions.length === captured.actions.length &&
        probe.actions.every((value, i) => value === captured.actions[i]);
}
function freezeChoices(input: Choices): Readonly<Choices> {
    if (!input || typeof input !== 'object' || Object.getPrototypeOf(input)!==Object.prototype) fail();
    const descriptors = Object.getOwnPropertyDescriptors(input);
    if (Reflect.ownKeys(descriptors).length!==3) fail();
    if (!['startMenu','desktop','launch'].every(key => {
        const d = descriptors[key];
        return d && d.enumerable === true && Object.hasOwn(d,'value') && typeof d.value === 'boolean';
    })) fail();
    return Object.freeze({
        startMenu: descriptors.startMenu.value as boolean,
        desktop: descriptors.desktop.value as boolean,
        launch: descriptors.launch.value as boolean,
    });
}
function singletonFor(root: string, actual: ActualSingletonObservation) {
    // The actual private original worker calls app.hasSingleInstanceLock()
    // and app.getPath('userData') in its own scope; this pure check never
    // treats a supplied bool as proof of OS ownership or native authority.
    if (!actual || actual.held !== true || typeof actual.appData !== 'string' ||
        !localAbsoluteRoot(actual.appData)) fail();
    const key = digest(path.win32.resolve(root).toLowerCase());
    const profile = path.win32.join(actual.appData,'DiagnosticHub','setup-locks',key);
    if (actual.acquiredKey !== key || actual.acquiredProfile !== profile ||
        actual.currentUserData !== profile) fail();
    return {key,profile};
}
function candidateDigest(candidate: unknown): string {
    if (!candidate || typeof candidate !== 'object') fail();
    const raw = JSON.stringify(candidate);
    if (typeof raw !== 'string' || !raw) fail();
    return digest(raw); // exact same operation as frozen probe candidate hash
}
/** This private map is for original engine probe instances in a future
 * isolated diagnostic-only build. It cannot mint native authority. */
export class FreshReviewCapture {
    #records = new WeakMap<Probe,Capture>();
    #seen = new WeakSet<Probe>();
    #accepted = new WeakSet<FreshAccepted>();
    rememberOriginalProbe(probe: Probe, originalRawPreimage: string): void {
        if(this.#seen.has(probe)) { this.#records.delete(probe); fail(); }
        this.#seen.add(probe);
        // Non-fresh or recovery captures are never eligible.
        if (!fresh(probe)) return;
        this.#records.set(probe,privatePreimage(probe,originalRawPreimage));
    }
    accept(
        probe: Probe,
        action: string,
        token: string,
        consent: boolean,
        secondActualCandidate: unknown,
        selected: Choices,
        singletonActual: ActualSingletonObservation,
    ): FreshAccepted {
        const captured = this.#records.get(probe);
        this.#records.delete(probe); // exact single-use even on refusal
        if (!captured || !sameProbe(probe,captured) || action !== 'install' ||
            consent !== true || token !== captured.token || !captured.actions.includes('install') ||
            candidateDigest(secondActualCandidate) !== captured.candidate) fail();
        const choices = freezeChoices(selected);
        const singleton = singletonFor(captured.root,singletonActual);
        const accepted: FreshAccepted = Object.freeze({
            root: captured.root,reviewPreimage: captured.raw,reviewToken: captured.token,
            candidateDigest: captured.candidate,action:'install',consent:true,choices,
            singletonKey: singleton.key,singletonProfile: singleton.profile,
        });
        this.#accepted.add(accepted);
        return accepted;
    }
    /** New original probe and new actual payload read; no original capture
     * reuse after acceptance. Call only in exact original worker scope. */
    recheck(
        before: FreshAccepted,
        current: Probe,
        candidateNow: unknown,
        singletonNow: ActualSingletonObservation,
    ): void {
        if(!this.#accepted.has(before)) fail();
        this.#accepted.delete(before);
        const now = this.accept(current,before.action,before.reviewToken,before.consent,candidateNow,
            before.choices,singletonNow);
        this.#accepted.delete(now);
        if (now.root !== before.root || now.reviewPreimage !== before.reviewPreimage ||
            now.reviewToken !== before.reviewToken || now.candidateDigest !== before.candidateDigest ||
            now.singletonKey !== before.singletonKey || now.singletonProfile !== before.singletonProfile ||
            now.choices.startMenu !== before.choices.startMenu || now.choices.desktop !== before.choices.desktop ||
            now.choices.launch !== before.choices.launch) fail();
    }
}
