import AppKit
import Darwin

// Calibration payload only: report code-body reach on precisely the same single startup flag.
private func recordControlBody() {
    let prefix = "--hub-mac-startup-witness="
    let flags = CommandLine.arguments.filter { $0.hasPrefix(prefix) }
    guard flags.count == 1 else { return }
    let root = String(flags[0].dropFirst(prefix.count))
    let dirURL = URL(fileURLWithPath: root, isDirectory: true)
    let name = dirURL.lastPathComponent
    guard root.hasPrefix("/"), root.utf8.count <= 700,
          dirURL.resolvingSymlinksInPath().path == root,
          name.range(of: "^hub-mac-startup-[a-f0-9]{32}$", options: .regularExpression) != nil,
          getuid() != 0 else { return }
    let dir = Darwin.open(root, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
    guard dir >= 0 else { return }
    defer { _ = Darwin.close(dir) }
    var info = stat()
    guard fstat(dir, &info) == 0 && info.st_uid == getuid() && (info.st_mode & 0o777) == 0o700
    else { return }
    let file = openat(dir, "startup.ndjson", O_WRONLY | O_EXCL | O_CREAT | O_NOFOLLOW | O_CLOEXEC, 0o600)
    guard file >= 0 else { return }
    defer { _ = Darwin.close(file) }
    let nonce = name.dropFirst("hub-mac-startup-".count)
    let bytes = Array("{\"schema\":1,\"run\":\"\(nonce)\",\"pid\":\(getpid()),\"seq\":0,\"stage\":\"module-body\"}\n".utf8)
    _ = bytes.withUnsafeBytes { Darwin.write(file, $0.baseAddress, bytes.count) }
}

final class Control: NSObject, NSApplicationDelegate {
    private var window: NSWindow?
    func applicationDidFinishLaunching(_ notification: Notification) {
        let w = NSWindow(contentRect: NSRect(x: 100, y: 100, width: 420, height: 280),
                         styleMask: [.titled, .closable], backing: .buffered, defer: false)
        w.isReleasedWhenClosed = false
        self.window = w
        w.center()
        w.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }
}
recordControlBody()
let app = NSApplication.shared
let control = Control()
app.delegate = control
app.setActivationPolicy(.regular)
withExtendedLifetime(control) { app.run() }
