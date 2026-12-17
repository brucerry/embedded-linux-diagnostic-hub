set -euo pipefail
test "$(id -u)" = 10001
test "$(getconf GNU_LIBC_VERSION)" = 'glibc 2.35'
test "$(readlink -f /usr/bin/cc)" = /usr/bin/x86_64-linux-gnu-gcc-11
sha256sum -c --status /case/compiler.sha256
printf '%s  %s\n' 7fde7b8afa198da66257f42ee2001d874c7355631e6d1579a5fb5ef1f246df4c /opt/node/bin/node | sha256sum -c --status -
h="$(cd /opt/node/include/node; find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum)"
test "$h" = '5d22e858981781478246519810f11a56de580f249295e9fc69bc806599f1cb99  -'
test "$(/opt/node/bin/node -v)" = v24.21.0
export PATH=/opt/node/bin:/usr/bin:/bin LANG=C LC_ALL=C HOME=/case/scratch
prefix=/opt/node
cd /case/product
stage=container-preflight
trap 'printf "::error title=Full Linux build stage::%s\n" "$stage" >&2' ERR
test "$(node -v)" = v24.21.0
stage=glibc-version
test "$(getconf GNU_LIBC_VERSION)" = 'glibc 2.35'
stage=compiler-present
test -x /usr/bin/cc
stage=lock-hash
printf '%s  %s\n' 8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d package-lock.json | sha256sum -c -
stage=isolated-scratch
umask 077
scratch="$(mktemp -d /case/scratch/hub-linux-exact.XXXXXXXX)"
export npm_config_cache="$scratch/npm" electron_config_cache="$scratch/electron" ELECTRON_BUILDER_CACHE="$scratch/builder" TMPDIR="$scratch/tmp"
mkdir "$TMPDIR"
stage=dependency-install
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund --fetch-retries=0
stage=electron-identity
node - <<'NODE'
const a=require('node:assert/strict'), f=require('node:fs'), c=require('node:crypto');
a.equal(require('./package.json').scripts['package:linux'],'umask 022 && npm run build && npm run build:linux-native && electron-builder --linux AppImage tar.gz --x64 --publish never');
a.equal(require('./node_modules/electron/package.json').version,'44.5.1');
a.equal(require('./node_modules/electron-builder/package.json').version,'26.15.3');
a.equal(require('./node_modules/electron/checksums.json')['electron-v44.5.1-linux-x64.zip'],'5bcd217611d6843ececd6c9e9c1fcd1da3ab066c43d8b1a9e4b44689a1fba6f5');
a.equal(c.createHash('sha256').update(f.readFileSync('node_modules/electron/install.js')).digest('hex'),'3b9e0c3c9070edbdb732dc05ed23c6f1c6b7a404bd623033a2f0b71052534e93');
for(const key of Object.keys(process.env)) {
  const name=key.replaceAll('_','').toLowerCase();
  a.ok(!/^(?:electron|npmconfigelectron|npmpackageconfigelectron)(?:nightlymirror|mirror|customdir|customfilename|customversion|useremotechecksums|overridedistpath)$/.test(name));
}
NODE
stage=electron-install
ELECTRON_INSTALL_PLATFORM=linux ELECTRON_INSTALL_ARCH=x64 node node_modules/electron/install.js
stage=shipping-dependency
node scripts/verify-shipping-ssh2.cjs
stage=linux-package-hooks
node -e 'const p=require("./package.json").scripts; if(p["prepackage:linux"] || p["postpackage:linux"]) process.exit(1)'
umask 022
stage=linux-web-desktop
npm run build
stage=linux-native-ancestors
"$prefix/bin/node" --input-type=module - <<'NODE'
import path from 'node:path';
import { linuxNativeBuildAncestorCategory as classify } from './scripts/lib/linux-native-build-ancestors.mjs';
const uid=process.getuid();
const pairs=[['output',process.cwd()],['node-headers',path.resolve(path.dirname(process.execPath),'../include/node')]];
let blocked=false;
for(const [kind,local] of pairs) {
  const result=classify(local,uid);
  if(result!=='accepted') {
    console.error('::error title=Linux native build ancestry::'+kind+'-refused');
    blocked=true;
  }
}
if(blocked) process.exit(1);
NODE
stage=linux-native-helper
"$prefix/bin/node" scripts/build-linux-native.mjs --output-dir "$PWD/dist-linux-native"
stage=exact-native-before-package
printf '%s  %s\n' e7d1308b23ebfa24e831149c505b6319ea84515163b84e89866e965aba90a18e dist-linux-native/diagnostic_hub_rename_noreplace.node | sha256sum -c --status -
printf '%s\n' '::notice title=Native helper before packaging::exact'
stage=private-icon-mode
test -f public/app-icon.png && test ! -L public/app-icon.png
test "$(stat -c %a /case/scratch)" = 700
printf '%s  %s\n' d022375d1b59ea9af3a23b9b8f54d03b23281a592e99a28b520d28337d1cd85a public/app-icon.png | sha256sum -c --status -
test "$(stat -c %a public/app-icon.png)" = 600
chmod 0664 public/app-icon.png
test "$(stat -c %a public/app-icon.png)" = 664
stage=linux-electron-builder
./node_modules/.bin/electron-builder --linux AppImage tar.gz --x64 --publish never
stage=packaged-dependency
node scripts/verify-shipping-ssh2.cjs release/linux-unpacked/resources/app.asar
stage=artifact-hashes
cd /case
rc=0
python3 -IB /case/observe/verify.py /case/product/release || rc=$?
if printf '%s  %s\n' d662d8c79b9c0cd730f80dcdfb8dbaaf5d2411bdebfe1990f0e59c4fc4de823d /case/observe/tar_observer.py | sha256sum -c --status -; then
  timeout 45s python3 -IB /case/observe/tar_observer.py /case/product/release/Diagnostic-Hub-linux-x64.tar.gz || :
fi
# Diagnostic only; the ordinary checksum status above still decides this step.
bash /case/observe/tar_fresh.sh /case/product/release/Diagnostic-Hub-linux-x64.tar.gz "$ELECTRON_BUILDER_CACHE" "$scratch" || printf '%s\n' '::notice title=Fresh stock tar normalization::not-verified'
bash /case/observe/fresh-stage.sh || printf '%s\n' '::notice title=Fresh source-derived AppImage proof::not-verified'
bash /case/observe/packed.sh || printf '%s\n' '::notice title=Packed inode observer::not-exact-or-unavailable'
python3 -IB /case/observe/content.py || :
# Exact section summary is auxiliary, not an admission check.
python3 -IB /case/observe/sections.py | sed 's/^::notice title=/section-observation /' || :
exit "$rc"
