import assert from 'node:assert/strict';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { checkFrozenNativeCancelSupplement } from './memory-product-frozen-native-cancel-supplement';
import { prepareFrozenNativeCancelMainTransform } from './memory-product-frozen-native-cancel-main-transform';
import { prepareFrozenCancelTapTransform } from './memory-product-frozen-native-cancel-tap-transform';
import type { Plugin } from 'esbuild';

const profile = 'frozen-v060-25940ec-results-cancel' as const;
const main = 'electron/main.ts';
const host = 'electron/capture-host.ts';
const faults = 'tests/fixtures/memory-product-worker-faults.ts';
const taps = [main, host, faults] as const;
type Base = Parameters<typeof checkFrozenNativeCancelSupplement>[1];
type Extra = Parameters<typeof checkFrozenNativeCancelSupplement>[2];
const equalDigest = (text: string, expected: string) =>
    createHash('sha256').update(text, 'utf8').digest('hex') === expected;
const exactTransforms = [
    '22ec8241ab7ae99a3803e2ba76da64e6b5a5a952f662b4d08cb512c3daca552f',
    '73f6ec7bd09b1c84cbd4dbb042bef1cea9fba5abcf86beb28c890cfbe4e3bc5c',
    '99b29531e92f667e695cab375322cc635a3e46d435e42a4aafb0f1b583fffd97',
] as const;

/** Private compile machinery only. The independent whole-tree checker must run before compilation. */
export function prepareFrozenCancelDesktopCompiler(
    selectedProfile: typeof profile, root: string, base: Base, extra: Extra,
) {
    assert.equal(selectedProfile, profile);
    assert.ok(process.platform === 'linux' && path.isAbsolute(root) && root === path.resolve(root));
    checkFrozenNativeCancelSupplement(profile, base, extra);
    const a = prepareFrozenNativeCancelMainTransform(profile, base);
    const b = prepareFrozenCancelTapTransform(profile, base);
    const pending = new Map(taps.map((relative, i) => {
        const rows = base.files.filter((candidate) => candidate.path === relative);
        assert.equal(rows.length, 1);
        const bytes = Buffer.from(rows[0].bytes);
        const contents = relative === main ? a(relative, bytes) : b(relative, bytes);
        assert.ok(equalDigest(contents, exactTransforms[i]));
        return [path.join(root, relative), contents] as const;
    }));
    let registered = false;
    const seen = new Set<string>();
    const plugin: Plugin = {
        name: 'private-frozen-cancel-compile-only',
        setup(builder) {
            assert.equal(registered, false);
            registered = true;
            builder.onLoad({
                namespace: 'file',
                filter: /(?:\/electron\/(?:main|capture-host)|\/tests\/fixtures\/memory-product-worker-faults)\.ts$/,
            }, ({ path: selected }) => {
                const contents = pending.get(selected);
                assert.ok(contents !== undefined && !seen.has(selected));
                seen.add(selected);
                return { contents, loader: 'ts', resolveDir: path.dirname(selected) };
            });
        },
    };
    return Object.freeze({
        plugin,
        checkComplete() {
            assert.ok(registered && seen.size === taps.length);
        },
    });
}
