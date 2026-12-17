set -euo pipefail
umask 077
source_tar="$1"
cache="$2"
scratch="$3"
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
test -d "$cache" && test ! -L "$cache"
test -d "$scratch" && test ! -L "$scratch" && test "$(stat -c %a "$scratch")" = 700
cd -- "$here"
sha256sum -c --status <<'SUM'
36f84ad8258bb0a82096ccb2c7c614b2ae5842469b9b5b80f267d26ec3f9c2ad  tar_admit.py
c371c276e7c7e41acb0fdcce1a5ad09dc817c746a758af329f884b5cf8a2c857  tar_normalize.py
d6df1b4a7d0bd2d3bc99054d81561684e5b11531669a5cb7c79c9a48545d0034  tar_mtimes.tsv
SUM
work="$(mktemp -d "$scratch/tar-diagnostic.XXXXXXXX")"
trap 'rm -f -- "$work/1.tar" "$work/normalized.tar.gz" "$work/candidates"; rmdir -- "$work"' EXIT
timeout 10s find "$cache" -xdev -maxdepth 9 -type f -name 7zz -size 2869808c -print0 >"$work/candidates"
count=0
seven=
while IFS= read -r -d '' path; do
    (( ++count <= 8 )) || exit 1
    if printf '%s  %s\n' 9a556170350dafb60a97348b86a94b087d97fd36007760691576cac0d88b132b "$path" | sha256sum -c --status -; then
        [[ -z "$seven" && -x "$path" ]] || exit 1
        seven="$path"
    fi
done <"$work/candidates"
test -n "$seven"
timeout 45s python3 -IB "$here/tar_admit.py" "$source_tar" "$work/1.tar"
timeout 45s python3 -IB "$here/tar_normalize.py" "$work/1.tar" "$here/tar_mtimes.tsv" d6df1b4a7d0bd2d3bc99054d81561684e5b11531669a5cb7c79c9a48545d0034 >/dev/null
printf '%s\n' '::notice title=Fresh stock tar normalized inner archive::exact'
cd -- "$work"
touch -m -d @1797378941 1.tar
timeout -k 5s 185s "$seven" a -tgzip -mx=9 -bd -bso0 -bsp0 normalized.tar.gz 1.tar >/dev/null
test "$(stat -c %s normalized.tar.gz)" = 125098367
printf '%s  %s\n' ea50ccc87710bd9e2ab08c8384cc8fb4c4153c7d4fdd37ea161d3369934d0d22 normalized.tar.gz | sha256sum -c --status -
printf '%s\n' '::notice title=Fresh stock tar normalized outer archive::exact-diagnostic-only'
