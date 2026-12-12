#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ "$RUNNER_ENVIRONMENT:$RUNNER_OS:$RUNNER_ARCH" = github-hosted:Linux:X64 ]]
[[ "$HUB_REVIEW_WORK" = "$RUNNER_TEMP"/hub-frozen-replay.* && -d "$HUB_REVIEW_WORK" && ! -L "$HUB_REVIEW_WORK" ]]
[[ "$HUB_RUNTIME_IMAGE" =~ ^sha256:[0-9a-f]{64}$ ]]
work="$HUB_REVIEW_WORK"
fixture="$GITHUB_WORKSPACE/control/tests/fixtures/linux-review-witness"
( cd "$fixture"; sha256sum -c vm-runtime.sha256 )
kernel="$work/guest-kernel"
out="$work/guest-output"
build="$work/guest-image"
install -d -m 0700 "$kernel" "$out" "$build"
kernel_deb="$kernel/cloud-kernel.deb"
curl --proto '=https' --tlsv1.2 --fail --location --silent --show-error --max-time 75 --max-filesize 40000000 \
    'https://deb.debian.org/debian/pool/main/l/linux-signed-amd64/linux-image-6.12.117+deb13-cloud-amd64_6.12.117-1_amd64.deb' -o "$kernel_deb"
printf '%s  %s\n' e9893e5295d0549b8852611f12a4b8b5f6cc4b8128dcc2086b9847793b904ab7 "$kernel_deb" | sha256sum -c --status -
dpkg-deb -x "$kernel_deb" "$kernel/extracted"
install -m 0444 "$kernel/extracted/boot/vmlinuz-6.12.117+deb13-cloud-amd64" "$kernel/guest-vmlinuz"
for feature in USER_NS PID_NS NET_NS SECCOMP SECCOMP_FILTER; do
    grep -Fxq "CONFIG_$feature=y" "$kernel/extracted/boot/config-6.12.117+deb13-cloud-amd64"
done
guest_sha="$(sha256sum "$kernel/guest-vmlinuz" | cut -d' ' -f1)"
tag="hub-v060-real-guest-base:$GITHUB_RUN_ID"
docker tag "$HUB_RUNTIME_IMAGE" "$tag"
test "$(docker image inspect "$tag" --format '{{.Id}}')" = "$HUB_RUNTIME_IMAGE"
{
  printf 'FROM %s\n' "$tag"
  cat <<'DOCKERFILE'
RUN set -eux; test "$(dpkg --print-architecture)" = amd64; . /etc/os-release; test "$VERSION_CODENAME" = trixie; apt-get update; DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends bash binutils at-spi2-core busybox-static coreutils dbus-daemon fontconfig fonts-dejavu-core gsettings-desktop-schemas libglib2.0-bin libegl1 libgl1 libgl1-mesa-dri libglx-mesa0 libx11-xcb1 openbox python3 qemu-system-x86 seabios util-linux x11-utils x11-xkb-utils x11-xserver-utils xauth xvfb; for exe in bash gdbus python3.13 unshare xauth xset xkbcomp Xvfb busybox qemu-system-x86_64 openbox xprop xwininfo; do test -x "/usr/bin/$exe"; done; test -s /usr/share/glib-2.0/schemas/gschemas.compiled; test -r /usr/share/themes/Clearlooks/openbox-3/themerc; test -r /usr/share/seabios/bios-256k.bin; test -r /usr/lib/x86_64-linux-gnu/dri/swrast_dri.so; test -r /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf; rm -rf /var/lib/apt/lists/*; dpkg-query -W | LC_ALL=C sort > /hub-guest-packages.tsv
DOCKERFILE
} > "$build/Dockerfile"
docker build --pull=false --platform linux/amd64 --iidfile "$build/image.id" "$build"
iid="$(cat "$build/image.id")"
[[ "$iid" =~ ^sha256:[0-9a-f]{64}$ ]]
printf 'Guest VM test image: %s\n' "$iid" >> "$GITHUB_STEP_SUMMARY"
cidfile="$work/guest-run.cid"
test ! -e "$cidfile"
cleanup() {
  local id left
  test -f "$cidfile" || return 98
  id="$(cat "$cidfile")"
  [[ "$id" =~ ^[0-9a-f]{64}$ ]] || return 98
  left="$(docker ps -aq --no-trunc --filter "id=$id")" || return 98
  if test "$left" = "$id"; then timeout 10s docker rm -f "$id" >/dev/null || return 98
  elif test -n "$left"; then return 98; fi
  left="$(docker ps -aq --no-trunc --filter "id=$id")" || return 98
  test -z "$left"
}
trap 'cleanup || { echo GUEST_VM_CONTAINER_RETIREMENT_UNVERIFIED; exit 98; }' EXIT
timeout --foreground --kill-after=5s 350s docker run --init --rm --cidfile "$cidfile" --pull=never \
  --network none --platform linux/amd64 --read-only --cap-drop ALL --security-opt no-new-privileges \
  --pids-limit 80 --memory 4096m --user "$(id -u):$(id -g)" \
  --env "HUB_EXPECTED_KERNEL_SHA=$guest_sha" --env HOME=/work --tmpfs /tmp:rw,nosuid,nodev,mode=1777 \
  --mount "type=bind,src=$work/guest-input,dst=/handoff,readonly" \
  --mount "type=bind,src=$work/runtime-project/envelope,dst=/source,readonly" \
  --mount "type=bind,src=$out,dst=/work" \
  --mount "type=bind,src=$kernel/guest-vmlinuz,dst=/kernel/guest-vmlinuz,readonly" \
  --mount "type=bind,src=$fixture,dst=/fixture,readonly" \
  --mount "type=bind,src=$GITHUB_WORKSPACE/product/scripts/ci/linux-native-elf.py,dst=/product-elf.py,readonly" \
  --entrypoint /bin/bash "$iid" /fixture/launch-genuine-guest.sh | tee -a "$GITHUB_STEP_SUMMARY"
cleanup
trap - EXIT
printf '%s\n' GENUINE_INSTALLED_VM_CONTAINER_RETIRED >> "$GITHUB_STEP_SUMMARY"
