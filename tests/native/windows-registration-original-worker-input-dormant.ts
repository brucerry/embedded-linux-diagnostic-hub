// Dormant pure original setup-worker lock capture adapter. No product import
// or native launch. Serialization equivalence only; not review authority.
// The future private engine call must provide its actual already-reviewed root,
// original processIdentity() result and internally minted original UUID.
import { INSTALLATION_PRODUCT } from '../../shared/installation';

const IDENTITY_FIELDS = [
    'pid',
    'executable',
    'createdAt',
    'handle',
    'visible',
    'minimized',
    'title',
    'version',
] as const;
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$/;

type Identity = {
    pid: number;
    executable: string;
    createdAt: string;
    handle: number;
    visible: boolean;
    minimized: boolean;
    title: string;
    version: string | null;
};

function fail(): never {
    throw Error('SETUP_GUARDIAN_ORIGINAL_LOCK_SHAPE');
}

/** Preserve the bytes of the frozen original JSON.stringify lock; do not
 * claim this helper has checked the filesystem, caller, identity, or consent.
 * Input identity must be the original worker's own JSON.parse result, never
 * a message-supplied object or untrusted callback. Native must independently
 * decode exact captured bytes, bind actual live worker and trusted reviewed
 * root/token, and keep original authority; matching metadata alone is not it.
 */
export function captureOriginalSetupLockText(
    reviewedRoot: string,
    originalToken: string,
    actualOriginalIdentity: unknown,
): string {
    if (
        typeof reviewedRoot !== 'string' ||
        reviewedRoot.length < 4 ||
        reviewedRoot.length > 240 ||
        typeof originalToken !== 'string' ||
        !UUID4.test(originalToken) ||
        !actualOriginalIdentity ||
        typeof actualOriginalIdentity !== 'object' ||
        Object.getPrototypeOf(actualOriginalIdentity) !== Object.prototype
    )
        fail();
    const descriptors = Object.getOwnPropertyDescriptors(actualOriginalIdentity);
    const keys = Reflect.ownKeys(descriptors);
    if (
        keys.length !== IDENTITY_FIELDS.length ||
        keys.some((key, i) => key !== IDENTITY_FIELDS[i])
    )
        fail();
    const fixed = {} as Record<(typeof IDENTITY_FIELDS)[number], unknown>;
    for (const key of IDENTITY_FIELDS) {
        const d = descriptors[key];
        if (!d || !Object.hasOwn(d, 'value') || d.enumerable !== true) fail();
        fixed[key] = d.value;
    }
    if (
        typeof fixed.pid !== 'number' ||
        !Number.isSafeInteger(fixed.pid) ||
        fixed.pid < 1 ||
        fixed.pid > 0xffffffff ||
        typeof fixed.executable !== 'string' ||
        !fixed.executable ||
        typeof fixed.createdAt !== 'string' ||
        !DATE.test(fixed.createdAt) ||
        typeof fixed.handle !== 'number' ||
        !Number.isSafeInteger(fixed.handle) ||
        typeof fixed.visible !== 'boolean' ||
        typeof fixed.minimized !== 'boolean' ||
        typeof fixed.title !== 'string' ||
        !(fixed.version === null || typeof fixed.version === 'string')
    )
        fail();
    // Exact property order from frozen original PS ordered object; copied
    // data only, no second read/getter or caller-selected extra field.
    const identity: Identity = {
        pid: fixed.pid,
        executable: fixed.executable,
        createdAt: fixed.createdAt,
        handle: fixed.handle,
        visible: fixed.visible,
        minimized: fixed.minimized,
        title: fixed.title,
        version: fixed.version,
    };
    const text = JSON.stringify({
        product: INSTALLATION_PRODUCT,
        root: reviewedRoot,
        token: originalToken,
        ...identity,
    });
    if (!text || Buffer.byteLength(text, 'utf8') > 16384) fail();
    return text; // immutable JS string; future private native entry copies UTF8 once
}
