set -euo pipefail
test "$(id -u)" = 10001
test "$(getconf GNU_LIBC_VERSION)" = 'glibc 2.35'
test "$(readlink -f /usr/bin/cc)" = /usr/bin/x86_64-linux-gnu-gcc-11
sha256sum -c --status /case/compiler.sha256
printf '%s  %s\n' 7fde7b8afa198da66257f42ee2001d874c7355631e6d1579a5fb5ef1f246df4c /opt/node/bin/node | sha256sum -c --status -
h="$(cd /opt/node/include/node; find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum)"
test "$h" = '5d22e858981781478246519810f11a56de580f249295e9fc69bc806599f1cb99  -'
test "$(/opt/node/bin/node -v)" = v24.21.0
umask 022
/opt/node/bin/node /case/source/scripts/build-linux-native.mjs --output-dir /work/native >/dev/null
printf '%s  %s\n' e7d1308b23ebfa24e831149c505b6319ea84515163b84e89866e965aba90a18e /work/native/diagnostic_hub_rename_noreplace.node | sha256sum -c --status -
printf '%s\n' '::notice title=Exact Linux native helper::matched-without-load'
