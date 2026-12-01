import assert from 'node:assert/strict';

export function linuxDesktopSshAlias({ lane, platform, arch }) {
    if (lane !== 'linux-desktop') return [];
    assert.equal(platform, 'linux');
    assert.equal(arch, 'x64');
    return [{
        name: 'linux-desktop-ssh-external',
        resolveId(id) {
            if (id === 'ssh2') return { id: '@automattic/ssh2', external: true };
            assert.ok(!id.startsWith('ssh2/') && !id.startsWith('@automattic/ssh2/'),
                'Unexpected SSH deep import');
            return null;
        },
    }];
}
