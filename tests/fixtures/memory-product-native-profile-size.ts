import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const chromiumSingleton = new Set(['SingletonLock', 'SingletonCookie', 'SingletonSocket']);
export async function measureLinuxNativeProfile(root: string) {
    assert.equal(process.platform, 'linux');
    assert.ok(path.isAbsolute(root) && (await fs.realpath(root)) === root);
    let bytes = 0,
        entries = 0;
    const singletonLinks: string[] = [];
    async function read(directory: string, relative: string[]) {
        assert.ok(relative.length <= 48, 'Private native profile depth exceeded.');
        const handle = await fs.open(
            directory,
            constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
        );
        try {
            // Use the opened directory, not a re-resolved name. Never read link targets.
            const owned = '/proc/self/fd/' + handle.fd;
            for (const entry of await fs.readdir(owned)) {
                assert.ok(++entries <= 65536, 'Private native profile entry bound exceeded.');
                const name = [...relative, entry];
                const file = path.join(owned, entry);
                const stat = await fs.lstat(file);
                if (stat.isSymbolicLink()) {
                    if (relative.length !== 0 || !chromiumSingleton.has(entry))
                        throw Error(
                            'Unreviewed native profile link: ' + JSON.stringify(name.join('/')),
                        );
                    singletonLinks.push(entry);
                } else if (stat.isDirectory()) await read(file, name);
                else {
                    assert.ok(
                        stat.isFile(),
                        'Unexpected native profile entry: ' + JSON.stringify(name.join('/')),
                    );
                    bytes += stat.size;
                    assert.ok(Number.isSafeInteger(bytes), 'Native profile byte tally overflow.');
                }
            }
        } finally {
            await handle.close();
        }
    }
    await read(root, []);
    return {
        bytes,
        singletonLinks: singletonLinks.sort(),
        logicalRegularFilesOnly: true as const,
        linkTargetsFollowed: false as const,
    };
}
