import AppKit
import Darwin
import Foundation

func fail(_ stage: String) -> Never {
    FileHandle.standardError.write(Data(("MAC_STANDARD_TRASH_REFUSED " + stage + "\n").utf8))
    exit(1)
}
func statDirectory(_ p: String) -> stat {
    var s = stat()
    guard lstat(p, &s) == 0, (s.st_mode & mode_t(S_IFMT)) == mode_t(S_IFDIR), s.st_uid == getuid() else { fail("directory") }
    return s
}
func canonical(_ p: String) -> Bool {
    let url = URL(fileURLWithPath: p)
    return p.hasPrefix("/") && url.standardizedFileURL.path == p &&
        url.resolvingSymlinksInPath().path == p
}
func token(_ s: stat) -> String { "\(UInt32(bitPattern: s.st_dev)):\(s.st_ino)" }
func absent(_ p: String) -> Bool {
    var s = stat()
    return lstat(p, &s) == -1 && errno == ENOENT
}
func trashRoot() -> String {
    guard let url = FileManager.default.urls(for: .trashDirectory, in: .userDomainMask).first else { fail("trash-root") }
    let p = url.standardizedFileURL.path
    guard canonical(p) else { fail("trash-root") }
    _ = statDirectory(p)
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
guard getuid() != 0, canonical(root), canonical(parent), parent.hasPrefix(root + "/"),
      original.lastPathComponent == "Diagnostic Hub.app", token(statDirectory(parent)) == parentToken else { fail("source") }
let trash = trashRoot()
if operation == "trash" && args.count == 6 {
    guard canonical(source), token(statDirectory(source)) == bundleToken,
          statDirectory(source).st_dev == statDirectory(trash).st_dev else { fail("volume") }
    let trashToken = token(statDirectory(trash))
    NSWorkspace.shared.recycle([original]) { mappings, error in
        guard error == nil, mappings.count == 1, let result = mappings[original],
              result.deletingLastPathComponent().path == trash, canonical(result.path),
              token(statDirectory(trash)) == trashToken, token(statDirectory(result.path)) == bundleToken,
              absent(source) else { fail("mapping") }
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
