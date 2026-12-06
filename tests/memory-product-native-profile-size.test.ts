import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { measureLinuxNativeProfile } from './fixtures/memory-product-native-profile-size';

test(
    'records only Chromium root singleton links separately and never follows them',
    { skip: process.platform !== 'linux' },
    async (t) => {
        const root = await fs.mkdtemp(
            path.join(await fs.realpath(os.tmpdir()), 'hub-profile-bytes-'),
        );
        const profile = path.join(root, 'profile');
        await fs.mkdir(profile);
        t.after(() => fs.rm(root, { recursive: true, force: true }));
        await fs.mkdir(path.join(profile, 'Default'));
        await fs.writeFile(path.join(profile, 'Default', 'cache'), 'five!');
        await fs.writeFile(path.join(root, 'outside'), Buffer.alloc(2000));
        await fs.symlink('../outside', path.join(profile, 'SingletonSocket'));
        await fs.symlink('../not-present', path.join(profile, 'SingletonLock'));
        await fs.symlink('..', path.join(profile, 'SingletonCookie'));
        assert.deepEqual(await measureLinuxNativeProfile(profile), {
            bytes: 5,
            singletonLinks: ['SingletonCookie', 'SingletonLock', 'SingletonSocket'],
            logicalRegularFilesOnly: true,
            linkTargetsFollowed: false,
        });
        await fs.symlink('../outside', path.join(profile, 'other'));
        await assert.rejects(
            measureLinuxNativeProfile(profile),
            /Unreviewed native profile link: "other"/,
        );
        await fs.unlink(path.join(profile, 'other'));
        await fs.symlink('../../outside', path.join(profile, 'Default', 'SingletonLock'));
        await assert.rejects(
            measureLinuxNativeProfile(profile),
            /Unreviewed native profile link: "Default\/SingletonLock"/,
        );
        assert.equal((await fs.stat(path.join(root, 'outside'))).size, 2000);
    },
);
