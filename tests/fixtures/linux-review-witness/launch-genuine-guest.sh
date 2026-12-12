#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$(id -u)" -ne 0 && test "$(id -g)" -ne 0
test "$(stat -c '%u:%g:%a' /work)" = "$(id -u):$(id -g):700"
test ! -e /work/serial.log
test "$(sha256sum /kernel/guest-vmlinuz | cut -d' ' -f1)" = "$HUB_EXPECTED_KERNEL_SHA"
sha256sum /hub-guest-packages.tsv
python3 -BEs /fixture/derive-static.py /work/closure.json /source /product-elf.py
python3 -BEs /fixture/collect.py --xvfb /usr/bin/Xvfb --busybox /usr/bin/busybox \
   --elf-closure /work/closure.json --output /work/runtime.json
python3 -BEs /fixture/pack.py --runtime /work/runtime.json --archive /handoff/install.cpio \
   --receipt /handoff/install-handoff.json --descriptor /source/diagnostic-hub-setup-payload.json \
   --output /work/guest.initramfs.gz
qrc=0
timeout --kill-after=5s 240s /usr/bin/qemu-system-x86_64 \
    -machine pc,accel=tcg -cpu max -smp 2 -m 2560 \
    -nic none -nodefaults -display none -serial file:/work/serial.log -monitor none -no-reboot \
    -L /usr/share/qemu -bios /usr/share/seabios/bios-256k.bin \
    -kernel /kernel/guest-vmlinuz -initrd /work/guest.initramfs.gz \
    -append 'console=ttyS0 quiet loglevel=3 panic=-1' || qrc=$?
python3 -BEs /fixture/guest-verdict.py /work/serial.log "$qrc"
