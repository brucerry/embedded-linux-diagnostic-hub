#!/bin/busybox sh
set -eu
export PATH=/bin:/usr/bin HOME=/home/tester LANG=C LC_ALL=C
. /fixture/ids
export HUB_EXPECT_UID HUB_EXPECT_GID HUB_RECORDS_MODE
test "$(id -g)" = "$HUB_EXPECT_GID"
test "$(id -u)" = "$HUB_EXPECT_UID"
test "$(stat -c %u /proc/$$/stat)" = "$HUB_EXPECT_UID"
/bin/busybox sha256sum -c /runtime.sha256 >/dev/null
echo GUEST_RUNTIME_MANIFEST_REHASHED
printf '%s  %s\n' c73c2e98ad556a412dd6eef44b857dbd3cc02f191db8af30968084565f60f311 /lib/x86_64-linux-gnu/libX11-xcb.so.1 | /bin/busybox sha256sum -c - >/dev/null
echo GUEST_X11_XCB_RUNTIME_PROVIDER_VERIFIED
umask 077
display=:171
test ! -e /tmp/.X171-lock
test ! -e /tmp/.X11-unix/X171
auth=/home/tester/.display-auth
: > "$auth"
cookie="$(hexdump -n 16 -e '16/1 "%02x"' /dev/urandom)"
xauth -f "$auth" add "$display" MIT-MAGIC-COOKIE-1 "$cookie"
unset cookie
LIBGL_DRIVERS_PATH=/lib/x86_64-linux-gnu/dri Xvfb "$display" +extension GLX -auth "$auth" -nolisten tcp -screen 0 1024x768x24 -noreset >/home/tester/xvfb.log 2>&1 &
pid=$!
wm=
retire_guest_display(){
  if test -n "$wm"; then kill "$wm" 2>/dev/null || :; wait "$wm" || :; fi
  kill "$pid" 2>/dev/null || :; wait "$pid" || :; rm -f "$auth"
}
trap retire_guest_display EXIT
ok=0
for count in 1 2 3 4 5 6 7 8 9 10; do
  if DISPLAY="$display" XAUTHORITY="$auth" xset q >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
if test "$ok" -ne 1; then cat /home/tester/xvfb.log; exit 1; fi
test "$(stat -c %u /proc/$pid/stat)" = "$HUB_EXPECT_UID"
if DISPLAY="$display" XAUTHORITY=/home/tester/absent xset q >/dev/null 2>&1; then exit 1; fi
echo GUEST_X11_COOKIE_CHECKS_PASSED
export DISPLAY="$display" XAUTHORITY="$auth"
XDG_DATA_DIRS=/usr/share openbox --config-file /fixture/openbox-rc.xml >/home/tester/openbox.log 2>&1 &
wm=$!
id=
for n in 1 2 3 4 5 6 7 8 9 10; do
  kill -0 "$wm"
  id="$(xprop -root _NET_SUPPORTING_WM_CHECK | sed -n 's/^_NET_SUPPORTING_WM_CHECK(WINDOW): window id # \(0x[0-9a-f][0-9a-f]*\)$/\1/p')"
  if test -n "$id"; then break; fi
  sleep 0.2
done
test -n "$id"
test "$(stat -c %u "/proc/$wm/stat")" = "$HUB_EXPECT_UID"
case "$(xprop -id "$id" _NET_SUPPORTING_WM_CHECK)" in
  "_NET_SUPPORTING_WM_CHECK(WINDOW): window id # $id") ;;
  *) exit 1;;
esac
if XAUTHORITY=/home/tester/absent xprop -root _NET_SUPPORTING_WM_CHECK >/dev/null 2>&1; then exit 1; fi
echo GUEST_ISOLATED_WINDOW_MANAGER_READY
PYTHONDONTWRITEBYTECODE=1 /usr/bin/python3.13 -B /fixture/observer-preflight.py
# The launch controller deliberately demands zero pre-existing root windows.
# Retire only the window manager created above; preserve the original launch gate.
kill "$wm"
rc=0
wait "$wm" || rc=$?
test "$rc" -eq 0 || test "$rc" -eq 143
test ! -e "/proc/$wm"
wm=
xwininfo -root -children | grep -q '^[[:space:]]*0 children'
echo GUEST_MODAL_OBSERVER_RETIRED_DISPLAY_EMPTY
DISPLAY="$display" XAUTHORITY="$auth" LIBGL_DRIVERS_PATH=/lib/x86_64-linux-gnu/dri PYTHONDONTWRITEBYTECODE=1 /usr/bin/python3.13 -B /fixture/glx_probe.py || { /bin/busybox tail -n 20 /home/tester/xvfb.log; exit 1; }
/bin/busybox sha256sum -c /font.sha256 >/dev/null
FONTCONFIG_FILE=/etc/fonts/fonts.conf /usr/bin/python3.13 -B /fixture/font_probe.py
case "$HUB_RECORDS_MODE" in
 synthetic) echo GUEST_SYNTHETIC_RECORDS_DIAGNOSTIC_ONLY;;
 authentic) echo GUEST_AUTHENTIC_HOST_INSTALL_RECORDS;;
 *) exit 1;;
esac
DISPLAY="$display" XAUTHORITY="$auth" test -s "/usr/share/glib-2.0/schemas/gschemas.compiled"
echo GUEST_SCHEMA_FILE_CHECK_PASSED
GSETTINGS_SCHEMA_DIR=/usr/share/glib-2.0/schemas XDG_DATA_DIRS=/usr/share XDG_RUNTIME_DIR=/home/tester/runtime PYTHONDONTWRITEBYTECODE=1 DBUS_SYSTEM_BUS_ADDRESS=unix:path=/home/tester/runtime/no-system-bus /usr/bin/dbus-run-session --config-file=/fixture/a11y/session.conf -- /bin/busybox sh /fixture/stock-session.sh
