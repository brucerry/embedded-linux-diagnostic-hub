import assert from 'node:assert/strict';
import { isAbsolute, normalize, join } from 'node:path';
import { ownedGitRequestKind } from '../../../scripts/lib/owned-git-read.mjs';

const canonical = (path) => typeof path === 'string' && isAbsolute(path) &&
    normalize(path) === path && !/[\x00-\x1f\x7f]/.test(path);

export function selectedWebLaunch(selection, spawn) {
    const {gitPath, nodePath, sourceRoot, outDir, profile} = structuredClone(selection);
    for (const p of [gitPath, nodePath, sourceRoot, outDir])
        assert.ok(canonical(p), 'Expected a canonical launch path');
    assert.notEqual(gitPath, nodePath);
    assert.ok(outDir.startsWith(join(sourceRoot, 'validation') + '/'));
    assert.equal(typeof spawn, 'function');
    const argsForBuild = [
        join(sourceRoot,'node_modules/vite/bin/vite.js'), 'build',
        '--config', join(sourceRoot,'vite.config.mts'),
        '--mode', 'web', '--outDir', outDir,
    ];
    const gitEnv = Object.freeze(profile.git);
    const buildEnv = Object.freeze(profile.build);
    let buildStarted = false;
    return function launch(executable, args, options) {
        assert.deepEqual(Object.keys(options).sort(), ['cwd','env','shell','stdio']);
        assert.equal(options.cwd, sourceRoot);
        assert.equal(options.shell, false);
        if (executable === gitPath) {
            const kind = ownedGitRequestKind(args);
            assert.deepEqual(options.env, gitEnv);
            assert.deepEqual(options.stdio, [kind === 'batch' ? 'pipe' : 'ignore', 'pipe','pipe']);
            return spawn(gitPath, [...args], {cwd:sourceRoot,env:gitEnv,shell:false,stdio:[...options.stdio]});
        }
        assert.equal(executable, nodePath);
        assert.equal(buildStarted, false, 'Only one observed build is allowed');
        assert.deepEqual(args, argsForBuild);
        assert.deepEqual(options.env, buildEnv);
        assert.deepEqual(options.stdio, ['ignore','pipe','pipe']);
        buildStarted = true;
        return spawn(nodePath, [...argsForBuild], {cwd:sourceRoot,env:buildEnv,shell:false,
            stdio:['ignore','pipe','pipe']});
    };
}
