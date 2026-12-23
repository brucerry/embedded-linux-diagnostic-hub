import AppKit
import Darwin
import Foundation

func fail(_ stage: String) -> Never {
    FileHandle.standardError.write(Data(("MAC_STANDARD_TRASH_REFUSED " + stage + "\n").utf8))
    exit(1)
}
func statDirectory(_ p: String, _ stage: String = "directory") -> stat {
    var s = stat()
    guard lstat(p, &s) == 0, (s.st_mode & mode_t(S_IFMT)) == mode_t(S_IFDIR), s.st_uid == getuid() else { fail(stage) }
    return s
}
func exactPathBytes(_ a: String, _ b: String) -> Bool {
    a.utf8.elementsEqual(b.utf8)
}
func physicalPath(_ p: String) -> String? {
    guard p.hasPrefix("/"), !p.utf8.contains(0), p.utf8.count < Int(PATH_MAX) else { return nil }
    var buffer = [CChar](repeating: 0, count: Int(PATH_MAX))
    let returned = p.withCString { input in
        buffer.withUnsafeMutableBufferPointer { out -> Bool in
            guard let address = out.baseAddress else { return false }
            return Darwin.realpath(input, address) != nil
        }
    }
    guard returned else { return nil }
    return buffer.withUnsafeBufferPointer { out -> String? in
        guard let address = out.baseAddress else { return nil }
        return String(validatingUTF8: address)
    }
}
func foundationPathMatches(_ candidate: String, _ physical: String) -> Bool {
    if exactPathBytes(candidate, physical) { return true }
    // NSURL can remove an initial /private designator when the alternate name
    // exists. Admit no other presentation alias, and never use it for an effect.
    guard physical.hasPrefix("/private/"),
          exactPathBytes(candidate, String(physical.dropFirst("/private".count))),
          let resolved = physicalPath(candidate) else { return false }
    return exactPathBytes(resolved, physical)
}
func canonicalFailure(_ p: String) -> String? {
    guard p.hasPrefix("/") else { return "absolute" }
    guard !p.utf8.contains(0), p.utf8.count < Int(PATH_MAX),
          p == "/" || p.dropFirst().split(separator: "/", omittingEmptySubsequences: false)
              .allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." }) else { return "syntax" }
    guard let physical = physicalPath(p), exactPathBytes(physical, p) else { return "physical" }
    let url = URL(fileURLWithPath: p)
    guard foundationPathMatches(url.standardizedFileURL.path, p) else { return "standardized" }
    guard foundationPathMatches(url.resolvingSymlinksInPath().path, p) else { return "resolved" }
    return nil
}
func canonical(_ p: String) -> Bool { canonicalFailure(p) == nil }
func token(_ s: stat) -> String { "\(UInt32(bitPattern: s.st_dev)):\(s.st_ino)" }
func absent(_ p: String) -> Bool {
    var s = stat()
    return lstat(p, &s) == -1 && errno == ENOENT
}
func trashRoot() -> String {
    guard let url = FileManager.default.urls(for: .trashDirectory, in: .userDomainMask).first else { fail("trash-root-unavailable") }
    let p = url.standardizedFileURL.path
    guard canonical(p) else { fail("trash-root-canonical") }
    _ = statDirectory(p, "trash-root-object")
    return p
}
func emit(_ payload: [String: String]) {
    guard let bytes = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys]), bytes.count <= 4096 else { fail("receipt") }
    FileHandle.standardOutput.write(bytes)
    FileHandle.standardOutput.write(Data([10]))
}
let args = CommandLine.arguments
guard args.count == 6 || args.count == 8 else { fail("arguments") }
let operation = args[1], root = args[2], source = args[3], bundleToken = args[4], parentToken = args[5]
let original = URL(fileURLWithPath: source)
let parent = original.deletingLastPathComponent().path
guard getuid() != 0 else { fail("source-uid") }
if let reason = canonicalFailure(root) { fail("source-root-" + reason) }
guard canonical(parent) else { fail("source-parent-canonical") }
guard parent.hasPrefix(root + "/") else { fail("source-parent-prefix") }
guard original.lastPathComponent == "Diagnostic Hub.app" else { fail("source-bundle-name") }
guard token(statDirectory(parent, "source-parent")) == parentToken else { fail("source-parent-token") }
let trash = trashRoot()
if operation == "trash" && args.count == 6 {
    guard canonical(source) else { fail("move-source-canonical") }
    guard token(statDirectory(source, "move-source-object")) == bundleToken else { fail("move-source-token") }
    guard statDirectory(source, "move-volume-source").st_dev == statDirectory(trash, "move-volume-trash").st_dev else { fail("move-volume") }
    let trashToken = token(statDirectory(trash, "move-root-recheck"))
    NSWorkspace.shared.recycle([original]) { mappings, error in
        guard error == nil else { fail("move-callback-error") }
        guard mappings.count == 1 else { fail("move-mapping-count") }
        guard let result = mappings[original] else { fail("move-mapping-key") }
        guard result.deletingLastPathComponent().path == trash else { fail("move-destination-parent") }
        guard canonical(result.path) else { fail("move-destination-canonical") }
        guard token(statDirectory(trash, "move-root-readback-object")) == trashToken else { fail("move-root-readback-token") }
        guard token(statDirectory(result.path, "move-destination-object")) == bundleToken else { fail("move-destination-token") }
        guard absent(source) else { fail("move-source-present") }
        emit(["kind": "owned-trash", "path": result.path, "token": bundleToken, "trashRootToken": trashToken])
        exit(0)
    }
    RunLoop.main.run()
    fail("callback")
} else if operation == "restore" && args.count == 8 {
    let parked = args[6], trashToken = args[7], parkedUrl = URL(fileURLWithPath: parked)
    guard parkedUrl.deletingLastPathComponent().path == trash, canonical(parked), absent(source),
          token(statDirectory(parked)) == bundleToken, token(statDirectory(trash)) == trashToken else { fail("restore-precheck") }
    let from = open(trash, O_RDONLY | O_DIRECTORY | O_NOFOLLOW)
    guard from >= 0 else { fail("open-trash") }
    let to = open(parent, O_RDONLY | O_DIRECTORY | O_NOFOLLOW)
    guard to >= 0 else { fail("open-parent") }
    var s = stat(), t = stat()
    guard fstat(from, &s) == 0, token(s) == trashToken,
          fstat(to, &t) == 0, token(t) == parentToken else { fail("restore-parent") }
    var leaf = stat()
    guard fstatat(from, parkedUrl.lastPathComponent, &leaf, AT_SYMLINK_NOFOLLOW) == 0,
          (leaf.st_mode & mode_t(S_IFMT)) == mode_t(S_IFDIR), leaf.st_uid == getuid(),
          token(leaf) == bundleToken else { fail("restore-leaf") }
    guard renameatx_np(from, parkedUrl.lastPathComponent, to, original.lastPathComponent, UInt32(RENAME_EXCL)) == 0 else { fail("restore-exclusive") }
    guard close(from) == 0, close(to) == 0, canonical(source), absent(parked),
          token(statDirectory(source)) == bundleToken else { fail("restore-postcheck") }
    emit(["kind": "owned-restore", "token": bundleToken])
} else {
    fail("arguments")
}
