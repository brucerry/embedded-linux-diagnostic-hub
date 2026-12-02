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
  transition)
    for f in smoke.py firstboot.sh firstboot.py window-close.py upgrade-rollback.py; do
      sed -e 's@/home/hub-install-ci@/home/hub-transition-ci@g' -e 's/21394/21396/g' -e 's/181/183/g' -- "$here/$f" >"$2/$f"
    done
    for f in smoke.py firstboot.py; do
      sed -i -e "s@'envelope/@'envelope-a/@g" -e "s@'envelope'@'envelope-a'@g" \
        -e 's/0\.6\.0/0.6.0-qualification.0/g' -- "$2/$f"
    done
    sed -i -e 's/2192dccd5eb17772f632e64d27ead4a6698a51d1/f30d8780919ea777fd72952b3e4442bb896e39d2/g' -- "$2/smoke.py"
    ;;
  *) exit 64 ;;
esac
