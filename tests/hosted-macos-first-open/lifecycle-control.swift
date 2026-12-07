import AppKit
import Darwin

// The workflow inserts its fresh, canonical, private output directory
// before compiling. No arguments are read from the app or observer.
private let markerRoot = "__WITNESS_MARKER_ROOT__"
private let fd = Darwin.open(markerRoot, O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC | O_RDONLY)
private func mark(_ phase: String) {
    guard fd >= 0 else { return }
    var status = stat()
    guard fstat(fd, &status) == 0 && status.st_uid == getuid() &&
          (status.st_mode & 0o077) == 0 else { return }
    let name = "launch-\(getpid())-\(phase)"
    let file = openat(fd, name, O_WRONLY | O_CLOEXEC | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600)
    guard file >= 0 else { return }
    defer { Darwin.close(file) }
    let bytes = Array("hub-lifecycle-v1\n".utf8)
    _ = bytes.withUnsafeBytes { Darwin.write(file, $0.baseAddress, bytes.count) }
}

final class MarkerControl: NSObject, NSApplicationDelegate {
    private var window: NSWindow?
    func applicationDidFinishLaunching(_ notification: Notification) {
        mark("delegate")
        let w = NSWindow(contentRect: NSRect(x:100,y:100,width:420,height:280),
            styleMask:[.titled,.closable],backing:.buffered,defer:false)
        w.isReleasedWhenClosed = false
        self.window = w
        w.center()
        w.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        if w.isVisible { mark("window-requested") }
    }
}
mark("body")
let app = NSApplication.shared
let delegate = MarkerControl()
app.delegate = delegate
app.setActivationPolicy(.regular)
withExtendedLifetime(delegate) { app.run() }
