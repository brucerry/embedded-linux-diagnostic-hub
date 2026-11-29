// Inert fixture; does not import or execute the renderer.
const {spawnSync} = require('node:child_process');
const assert = require('node:assert/strict');
const root=process.cwd();
assert.equal(process.env.WEB_BASE_PATH, './');
assert.deepEqual(process.argv.slice(2), ['build','--config',root+'/vite.config.mts','--mode','web','--outDir',root+'/validation/test/site']);
const child = spawnSync(process.execPath,['-e','process.stdout.write("inert child\\n")'],{encoding:'utf8'});
assert.equal(child.status,0);
assert.equal(child.stdout,'inert child\n');
process.stdout.write('inert build complete\n');
