#!/bin/busybox sh
set -eu
export PATH=/bin:/usr/bin HOME=/root LANG=C LC_ALL=C
test "$(stat -c %u:%g:%a /)" = 0:0:755
echo HUB_GUEST_TEST_ROOT_0755_VERIFIED
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t devtmpfs devtmpfs /dev
/bin/busybox mkdir -m 1777 /dev/shm
mount -t tmpfs -o mode=1777,size=256m tmpfs /dev/shm
/bin/busybox mkdir -p /dev/pts
mount -t devpts devpts /dev/pts
for path in /sys/class/net/*; do test "$path" = /sys/class/net/lo; done
test "$(stat -c %u /proc/1/stat)" = 0
. /fixture/ids
export HUB_EXPECT_UID HUB_EXPECT_GID HUB_RECORDS_MODE
if su tester -s /bin/sh -c /verify; then
  echo HUB_GUEST_X11_AUTH_READY
else
  echo HUB_GUEST_X11_REFUSED
fi
poweroff -f
