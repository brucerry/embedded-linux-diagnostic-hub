import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

// Only the private profile root's Chromium singleton metadata. Never follow a link.
const singletonNames = new Set(['SingletonLock', 'SingletonSocket', 'SingletonCookie']);
export async function measureNativeProfileBytes(profile: string, linuxSingletonMetadata: boolean) {
    assert.ok(path.isAbsolute(profile));
    const root = await fs.lstat(profile);
    assert.ok(root.isDirectory() && !root.isSymbolicLink(), 'Native profile root must be a directory.');
    let bytes = 0;
    const singletonLinks: string[] = [];
    async function visit(dir: string) {
        for (const name of await fs.readdir(dir)) {
            const file = path.join(dir, name);
            const st = await fs.lstat(file);
            if (st.isSymbolicLink()) {
                assert.ok(linuxSingletonMetadata && dir === profile && singletonNames.has(name),
                    'Unexpected alias inside native profile: ' + path.relative(profile, file));
                singletonLinks.push(name);
                bytes += st.size;
            } else if (st.isDirectory()) await visit(file);
            else {
                assert.ok(st.isFile(), 'Unexpected special entry inside native profile.');
                bytes += st.size;
            }
        }
    }
    await visit(profile);
    return { bytes, singletonLinks: singletonLinks.sort() };
}
