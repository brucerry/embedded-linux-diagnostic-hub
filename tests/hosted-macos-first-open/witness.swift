import AppKit
import Foundation
import CoreGraphics

// Observe one ordinary NSWorkspace request. This helper never clicks a dialog,
// changes an attribute, bypasses a refusal, or starts the executable directly.
// Standard output is a private bridge for the caller, not a public CI notice.
struct Receipt: Codable {
    let outcome: String
    var pid: Int32? = nil
    var executable: String? = nil
    var runtimeBundle: String? = nil
    var launchEpochMs: Int64? = nil
    var errorKind: String? = nil
    var errorCode: Int? = nil
}

final class CompletionBox: @unchecked Sendable {
    private let lock = NSLock()
    private var value: Receipt?
    func put(_ x: Receipt) {
        lock.lock()
        defer { lock.unlock() }
        if value == nil { value = x }
    }
    func get() -> Receipt? {
        lock.lock()
        defer { lock.unlock() }
        return value
    }
}

func launchOnce(path: String) -> Receipt {
    let requested = URL(fileURLWithPath: path, isDirectory: true)
    guard path.hasPrefix("/"), requested.lastPathComponent == "Diagnostic Hub.app",
          requested.resolvingSymlinksInPath().path == path,
          let b = Bundle(url: requested), let identifier = b.bundleIdentifier,
          let executable = b.executableURL,
          executable.deletingLastPathComponent().path ==
            requested.appendingPathComponent("Contents/MacOS", isDirectory: true).path
    else { return Receipt(outcome: "bundle-path-unverified") }
    guard NSRunningApplication.runningApplications(withBundleIdentifier: identifier).isEmpty
    else { return Receipt(outcome: "matching-app-already-running") }

    let box = CompletionBox()
    let requestedAt = Date()
    NSWorkspace.shared.openApplication(at: requested, configuration: NSWorkspace.OpenConfiguration()) { app, error in
        if let error {
            let e = error as NSError
            let kind = e.domain == NSOSStatusErrorDomain ? "osstatus" :
                (e.domain == NSCocoaErrorDomain ? "cocoa" : "other")
            box.put(Receipt(outcome: "open-error", errorKind: kind, errorCode: kind == "other" ? nil : e.code))
            return
        }
        guard let app, !app.isTerminated, app.processIdentifier > 0,
              app.bundleIdentifier == identifier,
              let openedAt = app.launchDate, openedAt >= requestedAt.addingTimeInterval(-1),
              let image = app.executableURL, let actual = app.bundleURL,
              image.isFileURL, actual.isFileURL,
              image.lastPathComponent == executable.lastPathComponent,
              image.deletingLastPathComponent().path ==
                actual.appendingPathComponent("Contents/MacOS", isDirectory: true).path
        else { box.put(Receipt(outcome: "running-identity-unverified")); return }
        // Do not assume the runtime location equals the extracted path.
        box.put(Receipt(outcome: "running-identity-observed", pid: app.processIdentifier,
                        executable: image.path, runtimeBundle: actual.path,
                        launchEpochMs: Int64(openedAt.timeIntervalSince1970 * 1000)))
    }
    let deadline = ProcessInfo.processInfo.systemUptime + 35
    repeat {
        if let value = box.get() { return value }
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.05))
    } while ProcessInfo.processInfo.systemUptime < deadline
    return Receipt(outcome: "open-unresolved")
}

func verifiedApp(pid: Int32, epoch: Int64, image: String) -> NSRunningApplication? {
    guard pid > 0, let app = NSRunningApplication(processIdentifier: pid),
          let launch = app.launchDate, Int64(launch.timeIntervalSince1970 * 1000) == epoch,
          app.executableURL?.path == image, !app.isTerminated else { return nil }
    return app
}

func observeWindow(pid: Int32, epoch: Int64, image: String) -> Receipt {
    let deadline = ProcessInfo.processInfo.systemUptime + 8
    repeat {
        guard verifiedApp(pid: pid, epoch: epoch, image: image) != nil
        else { return Receipt(outcome: "window-identity-unverified") }
        guard let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                    kCGNullWindowID) as? [[String: Any]]
        else { return Receipt(outcome: "window-census-unavailable") }
        let options = rows.contains { row in
            guard (row[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == pid,
                  (row[kCGWindowLayer as String] as? NSNumber)?.intValue == 0,
                  let opacity = row[kCGWindowAlpha as String] as? NSNumber,
                  opacity.doubleValue > 0,
                  let bounds = row[kCGWindowBounds as String] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary) else { return false }
            return rect.width.isFinite && rect.height.isFinite && rect.width >= 200 && rect.height >= 120
        }
        if options && verifiedApp(pid: pid, epoch: epoch, image: image) != nil {
            return Receipt(outcome: "app-window-observed")
        }
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
    } while ProcessInfo.processInfo.systemUptime < deadline
    return Receipt(outcome: "app-window-unresolved")
}

func quitObserved(pid: Int32, epoch: Int64, image: String) -> Receipt {
    guard pid > 0,
          let app = NSRunningApplication(processIdentifier: pid),
          let launch = app.launchDate,
          Int64(launch.timeIntervalSince1970 * 1000) == epoch,
          app.executableURL?.path == image,
          !app.isTerminated
    else { return Receipt(outcome: "quit-identity-unverified") }
    guard app.terminate() else { return Receipt(outcome: "quit-request-refused") }
    let deadline = ProcessInfo.processInfo.systemUptime + 17
    repeat {
        if app.isTerminated { return Receipt(outcome: "normal-quit-observed") }
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
    } while ProcessInfo.processInfo.systemUptime < deadline
    return Receipt(outcome: "quit-unresolved")
}

let args = CommandLine.arguments
let receipt: Receipt
let hosted = ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted" &&
             ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true"
if args.count == 2 && args[1] == "--compile-probe" {
    receipt = Receipt(outcome: "compiled-not-launched")
} else if hosted && args.count == 3 && args[1] == "--first-open" {
    receipt = launchOnce(path: args[2])
} else if hosted && args.count == 5 && args[1] == "--observe-window",
          let pid = Int32(args[2]), let epoch = Int64(args[3]) {
    receipt = observeWindow(pid: pid, epoch: epoch, image: args[4])
} else if hosted && args.count == 5 && args[1] == "--quit-observed",
          let pid = Int32(args[2]), let epoch = Int64(args[3]) {
    receipt = quitObserved(pid: pid, epoch: epoch, image: args[4])
} else {
    receipt = Receipt(outcome: "invocation-refused")
}
let encoder = JSONEncoder()
encoder.outputFormatting = [.sortedKeys]
let bytes = try encoder.encode(receipt)
FileHandle.standardOutput.write(bytes)
FileHandle.standardOutput.write(Data([10]))
