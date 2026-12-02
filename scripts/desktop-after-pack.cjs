const path = require('node:path');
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
    await qualifyLinuxAssets(context);
};
