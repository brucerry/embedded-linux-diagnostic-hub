import assert from 'node:assert/strict';

export const scopedSsh = '@automattic/ssh2';

export function checkScopedSshBoundary({ runtimeImports, directImports, moduleIds, mustKeepExternal }) {
    const imports = [...runtimeImports, ...directImports];
    assert.ok(!imports.some((name) => name === 'ssh2' || name.startsWith('ssh2/') ||
        name.startsWith(scopedSsh + '/')), 'Unapproved SSH import');
    assert.ok(moduleIds.every((id) => !/(?:^|\/)node_modules\/(?:@automattic\/)?ssh2(?:\/|$)/.test(
        id.replaceAll('\\', '/'))), 'SSH runtime must never be inlined');
    if (mustKeepExternal) assert.ok(runtimeImports.includes(scopedSsh),
        'Scoped SSH runtime boundary missing');
}
