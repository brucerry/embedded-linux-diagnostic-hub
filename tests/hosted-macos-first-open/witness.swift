import AppKit
import Foundation
import CoreGraphics
import ApplicationServices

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
    var callbackReturned: Bool? = nil
    var bundleProcessObservation: String? = nil
    var launchEventObserved: Bool? = nil
    var terminationEventObserved: Bool? = nil
    var runtimeBundleIdentifier: String? = nil
    var appKitFinished: Bool? = nil
    var appHidden: Bool? = nil
    var activationClass: String? = nil
    var requestAcknowledged: Bool? = nil
    var systemPromptObservation: PromptReceipt? = nil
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

final class EventEvidence: @unchecked Sendable {
    private let lock = NSLock()
    private var launched = false
    private var terminated = false
    func record(launch: Bool) {
        lock.lock()
        defer { lock.unlock() }
        if launch { launched = true } else { terminated = true }
    }
    func flags() -> (Bool, Bool) {
        lock.lock()
        defer { lock.unlock() }
        return (launched, terminated)
    }
}


// Observation only. Never invoke CGRequestScreenCaptureAccess or alter system policy.
private let allowedRoots = [
    "/System/Library/CoreServices/CoreServicesUIAgent.app",
    "/System/Library/CoreServices/SecurityAgent.app",
    "/System/Library/CoreServices/UserNotificationCenter.app"
]
struct PromptReceipt: Codable {
    var status: String
    var newSystemWindows: Int? = nil
    var exactAppTitleMatches: Int? = nil
    var windowMs: Int? = nil
    var namedKinds: [String]? = nil
    var axBodyAttempts: Int? = nil
    var axBodyNamedKinds: [String]? = nil
}

// Window IDs and titles remain in this process. An admitted observation is not a denial verdict.
private func promptKind(_ text: String, body: Bool = false) -> String? {
    guard text.utf8.count <= (body ? 320 : 200) else { return nil }
    let heads = ["Diagnostic Hub", "Diagnostic Hub.app"]
    let quoted = heads.flatMap { ["“" + $0 + "”", "\"" + $0 + "\""] }
    let linked = heads.contains(text) || quoted.contains { head in
        guard text.hasPrefix(head) else { return false }
        guard let next = text.dropFirst(head.count).first else { return true }
        return " .:?!".contains(next)
    }
    guard linked || (body && quoted.contains { text.contains($0) }) else { return nil }
    let normalized = text.lowercased()
    if normalized.contains("developer cannot be verified") ||
       normalized.contains("unidentified developer") ||
       (normalized.contains("cannot check") && normalized.contains("malicious software")) ||
       (normalized.contains("could not verify") && normalized.contains("free of malware")) {
        return "trust-warning"
    }
    if normalized.contains("will damage") || normalized.contains("contains malware") {
        return "malware-warning"
    }
    if normalized.contains("downloaded from the internet") || normalized.contains("sure you want to open") {
        return "download-confirmation"
    }
    return "app-named-other"
}

private func axAttribute(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
    var raw: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, key as CFString, &raw) == .success else { return nil }
    return raw
}

private func axFrame(_ window: AXUIElement) -> CGRect? {
    guard let p = axAttribute(window, kAXPositionAttribute),
          let z = axAttribute(window, kAXSizeAttribute),
          CFGetTypeID(p) == AXValueGetTypeID(), CFGetTypeID(z) == AXValueGetTypeID() else { return nil }
    let position = unsafeBitCast(p, to: AXValue.self)
    let size = unsafeBitCast(z, to: AXValue.self)
    var origin = CGPoint.zero
    var extent = CGSize.zero
    guard AXValueGetValue(position, .cgPoint, &origin), AXValueGetValue(size, .cgSize, &extent) else { return nil }
    return CGRect(origin: origin, size: extent)
}

private func boundedDialogKinds(owner: NSRunningApplication, cgFrame: CGRect) -> Set<String> {
    guard AXIsProcessTrusted(), owner.processIdentifier > 1, let birth = owner.launchDate,
          let bundle = owner.bundleURL?.path, allowedRoots.contains(bundle) else { return [] }
    let app = AXUIElementCreateApplication(owner.processIdentifier)
    guard AXUIElementSetMessagingTimeout(app, 0.1) == .success,
          let windows = axAttribute(app, kAXWindowsAttribute) as? [AXUIElement],
          (1...8).contains(windows.count) else { return [] }
    let identified = windows.filter { window in
        _ = AXUIElementSetMessagingTimeout(window, 0.1)
        guard let frame = axFrame(window) else { return false }
        return [frame.minX - cgFrame.minX, frame.minY - cgFrame.minY,
                frame.width - cgFrame.width, frame.height - cgFrame.height].allSatisfy { abs($0) <= 2 }
    }
    guard identified.count == 1, let window = identified.first,
          axAttribute(window, kAXRoleAttribute) as? String == "AXWindow",
          let subrole = axAttribute(window, kAXSubroleAttribute) as? String,
          ["AXDialog", "AXSystemDialog", "AXStandardWindow"].contains(subrole),
          let children = axAttribute(window, kAXChildrenAttribute) as? [AXUIElement],
          children.count <= 12 else { return [] }
    var found = Set<String>()
    for child in children {
        _ = AXUIElementSetMessagingTimeout(child, 0.1)
        guard axAttribute(child, kAXRoleAttribute) as? String == "AXStaticText",
              let label = axAttribute(child, kAXValueAttribute) as? String,
              let kind = promptKind(label, body: true) else { continue }
        found.insert(kind)
    }
    guard let after = NSRunningApplication(processIdentifier: owner.processIdentifier),
          !after.isTerminated, after.launchDate == birth, after.bundleURL?.path == bundle else { return [] }
    return found
}

func promptSnapshot(known: Set<UInt32> = [], bodyAttempts: inout Int, bodyKinds: inout Set<String>) -> [UInt32: Set<String>]? {
    guard CGPreflightScreenCaptureAccess(),
          let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements], kCGNullWindowID)
              as? [[String: Any]], rows.count <= 256 else { return nil }
    var accepted: [UInt32: Set<String>] = [:]
    for row in rows {
        guard let owner = row[kCGWindowOwnerPID as String] as? NSNumber, owner.int32Value > 1,
              let app = NSRunningApplication(processIdentifier: owner.int32Value), !app.isTerminated,
              let bundle = app.bundleURL?.path, allowedRoots.contains(bundle),
              let exe = app.executableURL?.path, exe.hasPrefix(bundle + "/Contents/MacOS/"),
              let window = row[kCGWindowNumber as String] as? NSNumber, window.uint32Value > 0
        else { continue }
        guard accepted[window.uint32Value] == nil else { return nil }
        let title = row[kCGWindowName as String] as? String
        var signals = Set(title.flatMap { promptKind($0) }.map { [$0] } ?? [])
        if signals.isEmpty && !known.contains(window.uint32Value) && bodyAttempts > 0 &&
            ProcessInfo.processInfo.environment["HUB_CAPTURE_PROMPT_AX_BODY"] == "1",
            let raw = row[kCGWindowBounds as String] as? [String: Any],
            let frame = CGRect(dictionaryRepresentation: raw as CFDictionary), frame.width > 0, frame.height > 0 {
            bodyAttempts -= 1
            let kinds = boundedDialogKinds(owner: app, cgFrame: frame)
            bodyKinds.formUnion(kinds)
            signals.formUnion(kinds)
        }
        accepted[window.uint32Value] = signals
    }
    return accepted
}

func promptDelta(_ before: [UInt32: Set<String>]?, _ after: [UInt32: Set<String>]?, sameGui: Bool, windowMs: Int) -> PromptReceipt {
    guard sameGui, (34900...35750).contains(windowMs), let before, let after else { return PromptReceipt(status: "unavailable") }
    let fresh = after.filter { before[$0.key] == nil }
    return PromptReceipt(status: "observed", newSystemWindows: fresh.count,
                         exactAppTitleMatches: fresh.values.filter { !$0.isEmpty }.count, windowMs: windowMs,
                         namedKinds: Set(fresh.values.flatMap { $0 }).sorted())
}

func launchOnce(path: String, control: Bool = false, witnessRoot: String? = nil) -> Receipt {
    let requested = URL(fileURLWithPath: path, isDirectory: true)
    guard path.hasPrefix("/"), requested.lastPathComponent == (control ? "Hub Witness Control.app" : "Diagnostic Hub.app"),
          requested.resolvingSymlinksInPath().path == path,
          let b = Bundle(url: requested), let identifier = b.bundleIdentifier,
          !control || identifier == "com.diagnostic-hub.ci.witness-control",
          let executable = b.executableURL,
          executable.deletingLastPathComponent().path ==
            requested.appendingPathComponent("Contents/MacOS", isDirectory: true).path
    else { return Receipt(outcome: "bundle-path-unverified") }
    guard NSRunningApplication.runningApplications(withBundleIdentifier: identifier).isEmpty
    else { return Receipt(outcome: "matching-app-already-running") }

    let observePrompt = ProcessInfo.processInfo.environment["HUB_CAPTURE_PROMPT_METADATA"] == "1"
    var baselineReads = 0
    var bodyKinds = Set<String>()
    let baseline = observePrompt ? promptSnapshot(bodyAttempts: &baselineReads, bodyKinds: &bodyKinds) : nil
    var remainingBodyAttempts = 2
    var newPromptWindows: [UInt32: Set<String>]? = baseline == nil ? nil : [:]
    var nextPoll = 0.0
    var requestUptime = 0.0
    func pollPrompt() {
        if newPromptWindows == nil { return }
        let now = ProcessInfo.processInfo.systemUptime
        if now < nextPoll { return }
        nextPoll = now + 0.75
        guard let baseline else { newPromptWindows = nil; return }
        var attemptsForPoll = remainingBodyAttempts
        // Collect only during the first 30 seconds so a bounded AX query cannot consume the tail.
        if nextPoll - requestUptime > 30 || requestUptime == 0 { attemptsForPoll = 0 }
        let beforeAttempts = attemptsForPoll
        guard let sample = promptSnapshot(known: Set(baseline.keys), bodyAttempts: &attemptsForPoll, bodyKinds: &bodyKinds)
        else { newPromptWindows = nil; return }
        remainingBodyAttempts -= beforeAttempts - attemptsForPoll
        for (key, matches) in sample where baseline[key] == nil {
            let previouslyMatched = newPromptWindows?[key] ?? []
            newPromptWindows?[key] = previouslyMatched.union(matches)
        }
        if (newPromptWindows?.count ?? 0) > 256 { newPromptWindows = nil }
    }
    func report(_ raw: Receipt) -> Receipt {
        pollPrompt()
        if !observePrompt { return raw }
        var row = raw
        let elapsed = Int((ProcessInfo.processInfo.systemUptime - requestUptime) * 1000)
        var observation = promptDelta(baseline, newPromptWindows, sameGui: true, windowMs: elapsed)
        if observation.status == "observed" {
            observation.axBodyAttempts = 2 - remainingBodyAttempts
            observation.axBodyNamedKinds = bodyKinds.sorted()
        }
        row.systemPromptObservation = observation
        return row
    }
    let box = CompletionBox()
    let requestedAt = Date()
    let events = EventEvidence()
    let center = NSWorkspace.shared.notificationCenter
    let observed = [NSWorkspace.didLaunchApplicationNotification, NSWorkspace.didTerminateApplicationNotification]
        .map { name in
            center.addObserver(forName: name, object: nil, queue: nil) { note in
                guard let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
                      app.bundleIdentifier == identifier,
                      let at = app.launchDate, at >= requestedAt,
                      let image = app.executableURL, image.lastPathComponent == executable.lastPathComponent
                else { return }
                events.record(launch: name == NSWorkspace.didLaunchApplicationNotification)
            }
        }
    defer { for token in observed { center.removeObserver(token) } }
    let configuration = NSWorkspace.OpenConfiguration()
    if let root = witnessRoot {
        let directory = URL(fileURLWithPath: root, isDirectory: true)
        guard root.hasPrefix("/"), directory.resolvingSymlinksInPath().path == root,
              directory.lastPathComponent.range(of: "^hub-mac-startup-[0-9a-f]{32}$",
                                                options: .regularExpression) != nil
        else { return Receipt(outcome: "witness-root-unverified") }
        configuration.arguments = ["--hub-mac-startup-witness=" + root]
    }
    requestUptime = ProcessInfo.processInfo.systemUptime
    NSWorkspace.shared.openApplication(at: requested, configuration: configuration) { app, error in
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
    let deadline = requestUptime + 35
    repeat {
        pollPrompt()
        if !observePrompt, let value = box.get() { return report(value) }
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.05))
    } while ProcessInfo.processInfo.systemUptime < deadline
    // A missing completion callback is not a Gatekeeper denial or a launch.
    // Independently classify current processes by exact bundle identifier as
    // bounded, count-only evidence; do not publish their names, IDs or paths.
    if let completed = box.get() { return report(completed) }
    let current = NSRunningApplication.runningApplications(withBundleIdentifier: identifier)
        .filter { !$0.isTerminated }
    let fresh = current.filter { app in
        guard let started = app.launchDate, started >= requestedAt,
              app.processIdentifier > 0, let image = app.executableURL,
              let bundle = app.bundleURL, image.isFileURL, bundle.isFileURL else { return false }
        return image.lastPathComponent == executable.lastPathComponent &&
               image.deletingLastPathComponent().path ==
                 bundle.appendingPathComponent("Contents/MacOS", isDirectory: true).path
    }
    if let completed = box.get() { return report(completed) }
    let observation = current.isEmpty ? "none-visible" :
        (current.count == 1 && fresh.count == 1 ? "one-fresh-candidate" : "ambiguous")
    let (didLaunch, didTerminate) = events.flags()
    var result = Receipt(outcome: "open-unresolved", callbackReturned: false,
                         bundleProcessObservation: observation, launchEventObserved: didLaunch,
                         terminationEventObserved: didTerminate)
    if observation == "one-fresh-candidate", let app = fresh.first,
       let started = app.launchDate, let image = app.executableURL, let bundle = app.bundleURL,
       !app.isTerminated, app.bundleIdentifier == identifier {
        result.pid = app.processIdentifier
        result.launchEpochMs = Int64(started.timeIntervalSince1970 * 1000)
        result.executable = image.path
        result.runtimeBundle = bundle.path
        result.runtimeBundleIdentifier = identifier
    }
    return report(result)
}

// Alternate ordinary requester; window and retirement are verified separately by the caller.
func openWithSystemClient(path: String) -> Receipt {
    let requested = URL(fileURLWithPath: path, isDirectory: true)
    guard path.hasPrefix("/"), requested.lastPathComponent == "Diagnostic Hub.app",
          requested.resolvingSymlinksInPath().path == path,
          let b = Bundle(url: requested), let id = b.bundleIdentifier,
          let executable = b.executableURL,
          executable.deletingLastPathComponent().path ==
            requested.appendingPathComponent("Contents/MacOS", isDirectory: true).path,
          NSRunningApplication.runningApplications(withBundleIdentifier: id).isEmpty
    else { return Receipt(outcome: "bundle-path-unverified") }
    let started = Date()
    let uptime = ProcessInfo.processInfo.systemUptime
    let cli = Process()
    cli.executableURL = URL(fileURLWithPath: "/usr/bin/open")
    cli.arguments = [path]
    cli.standardInput = FileHandle.nullDevice
    cli.standardOutput = FileHandle.nullDevice
    cli.standardError = FileHandle.nullDevice
    do { try cli.run() } catch { return Receipt(outcome: "open-client-unavailable") }
    func inspect(requireFinished: Bool) -> Receipt? {
        let candidates = NSRunningApplication.runningApplications(withBundleIdentifier: id)
            .filter { !$0.isTerminated }
        guard candidates.count == 1, let app = candidates.first,
              app.processIdentifier > 1, let birth = app.launchDate, birth >= started,
              !requireFinished || app.isFinishedLaunching,
              let image = app.executableURL, let bundle = app.bundleURL,
              image.isFileURL, bundle.isFileURL, image.lastPathComponent == executable.lastPathComponent,
              image.deletingLastPathComponent().path == bundle.appendingPathComponent("Contents/MacOS").path
        else { return nil }
        return Receipt(outcome: requireFinished ? "running-identity-observed" : "open-unresolved",
                       pid: app.processIdentifier, executable: image.path, runtimeBundle: bundle.path,
                       launchEpochMs: Int64(birth.timeIntervalSince1970 * 1000),
                       bundleProcessObservation: "one-fresh-candidate", runtimeBundleIdentifier: id,
                       requestAcknowledged: true)
    }
    repeat {
        if !cli.isRunning {
            guard cli.terminationReason == .exit && cli.terminationStatus == 0
            else { return Receipt(outcome: "open-client-failed-unclassified", requestAcknowledged: false) }
            if let finished = inspect(requireFinished: true) { return finished }
        } else if ProcessInfo.processInfo.systemUptime - uptime >= 8 {
            cli.terminate()
            return Receipt(outcome: "open-client-timeout", requestAcknowledged: false)
        }
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.05))
    } while ProcessInfo.processInfo.systemUptime < uptime + 35
    return inspect(requireFinished: false) ??
        Receipt(outcome: "open-unresolved", bundleProcessObservation: "unverified", requestAcknowledged: true)
}

func verifiedApp(pid: Int32, epoch: Int64, image: String) -> NSRunningApplication? {
    guard pid > 0, let app = NSRunningApplication(processIdentifier: pid),
          let launch = app.launchDate, Int64(launch.timeIntervalSince1970 * 1000) == epoch,
          app.executableURL?.path == image, !app.isTerminated else { return nil }
    return app
}

func observeWindow(pid: Int32, epoch: Int64, image: String) -> Receipt {
    func unresolved(_ outcome: String) -> Receipt {
        guard let app = verifiedApp(pid: pid, epoch: epoch, image: image)
        else { return Receipt(outcome: "window-identity-unverified") }
        let classification: String
        switch app.activationPolicy {
        case .regular: classification = "regular"
        case .accessory: classification = "accessory"
        case .prohibited: classification = "prohibited"
        @unknown default: classification = "other"
        }
        return Receipt(outcome: outcome, appKitFinished: app.isFinishedLaunching,
                       appHidden: app.isHidden, activationClass: classification)
    }
    let deadline = ProcessInfo.processInfo.systemUptime + 8
    repeat {
        guard verifiedApp(pid: pid, epoch: epoch, image: image) != nil
        else { return Receipt(outcome: "window-identity-unverified") }
        guard let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                    kCGNullWindowID) as? [[String: Any]]
        else { return unresolved("window-census-unavailable") }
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
    return unresolved("app-window-unresolved")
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
} else if args.count == 2 && args[1] == "--prompt-classification-probe" {
    let tests: [(String, Bool, String?)] = [
        ("Apple could not verify “Diagnostic Hub” is free of malware", true, "trust-warning"),
        ("Apple could not verify “Diagnostic Hub” is free of malware", false, nil),
        ("Apple could not verify “Diagnostic Hub Helper” is free of malware", true, nil),
        ("“Diagnostic Hub” was downloaded from the Internet", false, "download-confirmation"),
        ("“Diagnostic Hub” will damage your computer", true, "malware-warning"),
        (String(repeating: "a", count: 321) + "“Diagnostic Hub”", true, nil)
    ]
    receipt = Receipt(outcome: tests.allSatisfy { promptKind($0.0, body: $0.1) == $0.2 }
                     ? "prompt-probe-passed" : "prompt-probe-failed")
} else if hosted && args.count == 3 && args[1] == "--control-open" {
    receipt = launchOnce(path: args[2], control: true)
} else if hosted && args.count == 3 && args[1] == "--first-open" {
    receipt = launchOnce(path: args[2])
} else if hosted && args.count == 3 && args[1] == "--system-client-first-open" {
    receipt = openWithSystemClient(path: args[2])
} else if hosted && args.count == 4 && args[1] == "--diagnostic-first-open" {
    receipt = launchOnce(path: args[2], witnessRoot: args[3])
} else if hosted && args.count == 5 && args[1] == "--verify-runtime",
          let pid = Int32(args[2]), let epoch = Int64(args[3]) {
    if verifiedApp(pid: pid, epoch: epoch, image: args[4]) != nil {
        receipt = Receipt(outcome: "runtime-identity-matched")
    } else {
        receipt = Receipt(outcome: "runtime-identity-unverified")
    }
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
