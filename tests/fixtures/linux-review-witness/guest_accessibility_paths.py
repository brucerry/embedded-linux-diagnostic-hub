"""Explicit additions to the isolated test guest, not a product policy."""
EXEC_PATHS=frozenset(("usr/bin/dbus-run-session","usr/bin/dbus-daemon","usr/bin/gdbus",
 "usr/libexec/at-spi-bus-launcher","usr/libexec/at-spi2-registryd"))
DATA_PATHS=frozenset(("usr/share/glib-2.0/schemas/gschemas.compiled","usr/share/dbus-1/accessibility-services/org.a11y.atspi.Registry.service",
 "usr/share/defaults/at-spi2/accessibility.conf","fixture/a11y/org.a11y.Bus.service",
 "fixture/a11y/session.conf"))
def classify(path):
    if path in EXEC_PATHS:return 'elf'
    if path in DATA_PATHS:return 'data'
    return None
