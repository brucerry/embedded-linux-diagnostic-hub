const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { verifyPackagedSsh } = require('./verify-shipping-ssh2.cjs');
const qualifyLinuxAssets = require('./linux-after-pack.cjs');

module.exports = async (context) => {
    const { electronPlatformName, appOutDir, packager } = context;
    const resources =
        electronPlatformName === 'darwin'
            ? path.join(
                  appOutDir,
                  packager.appInfo.productFilename + '.app',
                  'Contents',
                  'Resources',
              )
            : path.join(appOutDir, 'resources');
    verifyPackagedSsh(path.join(resources, 'app.asar'));
    if (electronPlatformName === 'darwin') {
        const executable = path.join(resources, '..', 'MacOS', 'diagnostic-hub-macos-activate');
        // The pinned Electron Builder Arch enum uses x64=1 and arm64=3.
        const architecture = { 1: 'x86_64', 3: 'arm64' }[context.arch];
        if (!architecture)
            throw Error('The macOS installer companion needs a native architecture.');
        const minimum = packager.config.mac.minimumSystemVersion;
        execFileSync(
            '/usr/bin/clang',
            [
                '-std=c11',
                '-O2',
                '-Wall',
                '-Wextra',
                '-Werror',
                '-arch',
                architecture,
                '-mmacosx-version-min=' + minimum,
                path.join(__dirname, 'macos-activation.c'),
                '-o',
                executable,
            ],
            { stdio: 'inherit' },
        );
        execFileSync(
            '/usr/bin/codesign',
            ['--force', '--sign', '-', '--timestamp=none', executable],
            {
                stdio: 'inherit',
            },
        );
    }
    await qualifyLinuxAssets(context);
};
