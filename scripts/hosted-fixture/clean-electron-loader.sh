#!/bin/bash
set -euo pipefail
export LC_ALL=C
[[ $UID == 65532 && $EUID == 65532 ]]
grep -Eq '^CapEff:[[:blank:]]+0+$' /proc/self/status
grep -Eq '^NoNewPrivs:[[:blank:]]+1$' /proc/self/status
printf '%s  %s\n' 9155dd17c16f0edeaadb74db4fd91e2730511cca83e8b130d59bab57aa4d4e4b /verified/electron | sha256sum --check --status
loader=/lib64/ld-linux-x86-64.so.2
"$loader" --verify /verified/electron
# Report an allowlisted result. --list inspects loaded dependencies, not the application entry.
set +e
output=$("$loader" --library-path /verified --list /verified/electron 2>&1)
rc=$?
set -e
if [[ $rc == 0 ]]; then
    printf 'closure=present\n'
elif [[ $output =~ error\ while\ loading\ shared\ libraries:\ ([A-Za-z0-9_.-]+):\ cannot\ open\ shared\ object\ file ]]; then
    missing="${BASH_REMATCH[1]}"
    case "$missing" in
        libglib-2.0.so.0|libgobject-2.0.so.0|libgio-2.0.so.0) printf 'closure=missing-glib\n' ;;
        libgtk-3.so.0|libgdk-3.so.0) printf 'closure=missing-gtk\n' ;;
        *) printf 'closure=missing-other\n' ;;
    esac
else
    printf 'closure=loader-refused\n'
fi
