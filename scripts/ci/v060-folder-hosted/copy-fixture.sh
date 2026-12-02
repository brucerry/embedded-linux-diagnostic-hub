#!/bin/bash
set -euo pipefail
[[ $# == 2 && -d $2 && ! -L $2 ]]
shopt -s nullglob dotglob
prior=("$2"/*)
[[ ${#prior[@]} == 0 ]]
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
case "$1" in
  maintenance)
    for f in smoke.py firstboot.sh firstboot.py window-close.py busy.py repair.py transition.py; do
      cp -- "$here/$f" "$2/$f"
    done
    ;;
  removal)
    for f in smoke.py firstboot.sh firstboot.py window-close.py remove.py transition.py; do
      sed -e 's@/home/hub-install-ci@/home/hub-remove-ci@g' -e 's/21394/21395/g' -e 's/181/182/g' -- "$here/$f" >"$2/$f"
    done
    ;;
  *) exit 64 ;;
esac
