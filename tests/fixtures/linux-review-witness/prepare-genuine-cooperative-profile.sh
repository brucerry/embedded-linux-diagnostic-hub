#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$(id -u)" -ne 0
test "$(id -g)" -ne 0
test "$(stat -c '%u:%g:%a' /work)" = "$(id -u):$(id -g):700"
test ! -e /work/serial.log
test ! -L /work/serial.log
test ! -e /work/guest.cooperative-profile.initramfs.gz
test ! -L /work/guest.cooperative-profile.initramfs.gz
(cd /fixture; sha256sum --strict -c cooperative-profile.sha256)
test "$(sha256sum /kernel/guest-vmlinuz | cut -d' ' -f1)" = "$HUB_EXPECTED_KERNEL_SHA"
sha256sum /hub-guest-packages.tsv
python3 -BEs /fixture/derive-static.py /work/closure.json /source /product-elf.py
python3 -BEs /fixture/collect.py --xvfb /usr/bin/Xvfb --busybox /usr/bin/busybox \
   --elf-closure /work/closure.json --output /work/runtime.json
timeout --kill-after=2s 35s /usr/bin/python3.13 -IBS /fixture/check_bound_runtime.py /work/runtime.json /work/closure.json
python3 -BEs /fixture/prepare_cooperative_profile.py --fixture /fixture --source /source \
    --runtime /work/runtime.json --archive /handoff/install.cpio --receipt /handoff/install-handoff.json \
    --output /work/guest.cooperative-profile.initramfs.gz
test -s /work/guest.cooperative-profile.initramfs.gz
python3 -Bs /fixture/verify_cooperative_archive.py /work/guest.cooperative-profile.initramfs.gz /fixture/cooperative-guest-files.sha256 /handoff/install.cpio
test ! -L /work/guest.cooperative-profile.initramfs.gz
test ! -e /work/serial.log
test ! -L /work/serial.log
printf 'COOPERATIVE_PROFILE_PREPARED_NOT_BOOTED %s\n' "$(sha256sum /work/guest.cooperative-profile.initramfs.gz | cut -d' ' -f1)"
