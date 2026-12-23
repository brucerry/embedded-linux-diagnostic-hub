"""Dormant Results Cancel exact tracked-source preflight. No Git spawn, writes or build."""

from contextlib import contextmanager
from dataclasses import dataclass
from hashlib import sha1, sha256
import os
import re
import stat

FROZEN_COMMIT = "25940ec4a53b9fc16b681b75ffb31ee156298476"
FROZEN_TREE = "4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9"
SELECTED_TREE = "a39e3c52242ceea837195853e8815a844208ea4a"
ADDITIONS = {
    b"tests/fixtures/memory-product-frozen-native-cancel-adapter.ts": "56ffec71539c063b5722704f181d9d6d36579be2",
    b"tests/fixtures/memory-product-frozen-native-cancel-direct-ready-channel.ts": "be346f0cda345e523e327ab45763fb2e74c02e2f",
    b"tests/fixtures/memory-product-frozen-native-cancel-external-terminal.ts": "5a6133774803b590b3ca4b39571de1ae423b0467",
    b"tests/fixtures/memory-product-frozen-native-cancel-local-orchestration.ts": "daff9c3ecdc39cd7fa31cf2c319f11f0a76bbd37",
    b"tests/fixtures/memory-product-frozen-native-cancel-local-plan.ts": "2940d4504ee0332f5ed4da2d4887f8bfb8bc4cb1",
    b"tests/fixtures/memory-product-frozen-native-cancel-main-attach.ts": "7ef7bdaaab79d0ea426740c318b0ca68d70deecd",
    b"tests/fixtures/memory-product-frozen-native-cancel-main-ready-channel.ts": "b0f61fd6ba473f98d5dc3a2cb5e97775b710c1eb",
    b"tests/fixtures/memory-product-frozen-native-cancel-main-transform.ts": "25ea78c3ab7bb2ca156dfb1d99aadc463a0c364b",
    b"tests/fixtures/memory-product-frozen-native-cancel-pins.ts": "1497c8ac03f42b36679c5ce0dc88130ada634222",
    b"tests/fixtures/memory-product-frozen-native-cancel-producer.ts": "b876620b0c5a79878fbe531316e9541671252050",
    b"tests/fixtures/memory-product-frozen-native-cancel-ready-protocol.ts": "6b0c02f97e99b7b60a740b74b1dda92c1005d7cf",
    b"tests/fixtures/memory-product-frozen-native-cancel-source.ts": "eda274572f4d6e89823cead473be4d9183c9eeb9",
    b"tests/fixtures/memory-product-frozen-native-cancel-supplement-controls.ts": "20d26d044e337e000b96a203b18365853b20d5cd",
    b"tests/fixtures/memory-product-frozen-native-cancel-supplement.ts": "ef3730c6265a9cd4bd4a866910642040b788448d",
    b"tests/fixtures/memory-product-frozen-native-cancel-tap-transform.ts": "0e8872c0f27d23cac4c57c5a177caa5dcb39e7b2",
    b"tests/fixtures/memory-product-native-cancel-observer.ts": "8b984b96e45cc140e40c7088e6e39b100715119f",
    b"tests/memory-product-frozen-native-cancel-adapter.test.ts": "9af51f11932c162ddfb7f3c8943007652832c65d",
    b"tests/memory-product-frozen-native-cancel-producer.test.ts": "5da32e6ebdc4ff2e6c793a5e5821c85288dd665f",
    b"tests/memory-product-frozen-native-cancel-source.test.ts": "8732045954562d39790179eba4b172627df2cf73",
    b"tests/memory-product-native-held-cancel.test.ts": "12b9a509c998c948700f5e87ab4554cf7cc671ca",
}
MODE_DIR = b"040000"
MODE_FILE = b"100644"
MODE_EXE = b"100755"
ROOT_GIT = b".git"
MAX_LISTING = 512 * 1024
MAX_FILES = 1600
MAX_DIRS = 100
MAX_MEMBER = 1024 * 1024
MAX_TOTAL = 18 * 1024 * 1024
MAX_COMPONENTS = 8
MAX_DIR_ENTRIES = 512
FLAGS_DIR = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
FLAGS_FILE = os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW | os.O_CLOEXEC
OID = re.compile(rb"[0-9a-f]{40}")
DEC = re.compile(rb"(?:0|[1-9][0-9]{0,6})")
COMPONENT = re.compile(rb"[A-Za-z0-9._-]{1,90}")


class SourceRefusal(ValueError):
    """Only fixed stage categories; caller must not serialize environment or paths."""


def need(ok, stage):
    if not ok:
        raise SourceRefusal(stage)


@dataclass(frozen=True)
class Row:
    mode: bytes
    oid: str
    size: int | None


def canonical_component(name):
    return bool(
        COMPONENT.fullmatch(name)
        and name.lower() not in (b".", b"..", ROOT_GIT)
        and not name.endswith(b".")
    )


def parse_listing(data):
    # Exact stdout of git ls-tree -r -t -l -z --full-tree <literal tree>.
    need(type(data) is bytes and 1 <= len(data) <= MAX_LISTING and data[-1:] == b"\0", "listing")
    rows = {}
    lower = set()
    files = dirs = total = 0
    for line in data[:-1].split(b"\0"):
        need(len(line) <= 260, "listing-row")
        header, divider, path = line.partition(b"\t")
        need(divider == b"\t" and len(path) <= 180, "listing-row")
        fields = header.split(b" ")
        need(len(fields) >= 4 and fields[0] and fields[1] and fields[2] and fields[-1], "listing-row")
        need(all(field == b"" for field in fields[3:-1]), "listing-row")
        mode, kind, oid, size = fields[0], fields[1], fields[2], fields[-1]
        parts = path.split(b"/")
        need(len(parts) <= MAX_COMPONENTS and all(canonical_component(n) for n in parts), "listing-path")
        need(path.lower() not in lower and OID.fullmatch(oid), "listing-identity")
        lower.add(path.lower())
        if mode == MODE_DIR:
            need(kind == b"tree" and size == b"-", "listing-mode")
            dirs += 1
            count = None
        else:
            need(mode in (MODE_FILE, MODE_EXE) and kind == b"blob" and DEC.fullmatch(size), "listing-mode")
            files += 1
            count = int(size)
            total += count
            need(count <= MAX_MEMBER, "listing-size")
        need(files <= MAX_FILES and dirs <= MAX_DIRS and total <= MAX_TOTAL, "listing-size")
        rows[path] = Row(mode, oid.decode("ascii"), count)
    return rows


def children_by_parent(rows):
    children = {b"": {}}
    for relative, entry in rows.items():
        if entry.mode == MODE_DIR:
            children[relative] = {}
    for relative, entry in rows.items():
        parent, _, name = relative.rpartition(b"/")
        need(parent in children, "tree-parent")
        children[parent][name] = entry
    need(all(children.values()), "tree-empty-directory")
    return children


def tree_hash(rows):
    children = children_by_parent(rows)

    def visit(prefix):
        parts = []
        entries = sorted(children[prefix].items(), key=lambda r: r[0] + (b"/" if r[1].mode == MODE_DIR else b""))
        for name, row in entries:
            mode = row.mode
            if mode == MODE_DIR:
                relative = prefix + b"/" + name if prefix else name
                child = visit(relative)
                need(child == row.oid, "tree-child")
                mode = b"40000"
            parts.append(mode + b" " + name + b"\0" + bytes.fromhex(row.oid))
        raw = b"".join(parts)
        return sha1(b"tree " + str(len(raw)).encode("ascii") + b"\0" + raw).hexdigest()

    return visit(b"")


def check_delta(frozen, selected, expected):
    need(set(selected) - set(frozen) == set(expected) and not set(frozen) - set(selected), "overlay-delta")
    for relative, row in frozen.items():
        observed = selected[relative]
        # Existing directory IDs must change when an allowed descendant is added.
        # The independently fixed complete roots and recursive check bind both.
        if row.mode == MODE_DIR:
            need(observed.mode == MODE_DIR and observed.size is None, "overlay-directory")
        else:
            need(observed == row, "overlay-preimage")
    for relative, oid in expected.items():
        row = selected[relative]
        need(row.mode == MODE_FILE and row.size is not None and row.oid == oid, "overlay-pinned-addition")


def select_listings(frozen_bytes, selected_bytes):
    frozen, selected = parse_listing(frozen_bytes), parse_listing(selected_bytes)
    frozen_files = {p: r for p, r in frozen.items() if r.mode != MODE_DIR}
    need(len(frozen) == 1391 and len(frozen_files) == 1330 and
         sum(r.size for r in frozen_files.values()) == 15953358, "frozen-census")
    need(tuple(sorted(p for p,r in frozen_files.items() if r.mode == MODE_EXE)) ==
         (b"scripts/linux-setup-install.sh",), "frozen-census")
    need(len(selected) == 1411 and sum(r.size for r in selected.values() if r.size is not None) == 16117474 and
         tree_hash(frozen) == FROZEN_TREE and
         tree_hash(selected) == SELECTED_TREE, "tree-selection")
    check_delta(frozen, selected, ADDITIONS)
    return selected


def stamp(info):
    return (info.st_dev, info.st_ino, info.st_mode, info.st_uid, info.st_gid,
            info.st_nlink, info.st_size, info.st_mtime_ns, info.st_ctime_ns)


def plain_owner(info, uid, dev):
    return info.st_uid == uid and info.st_dev == dev and not info.st_mode & 0o7022


@contextmanager
def held(fd):
    try:
        yield fd
    finally:
        os.close(fd)


def verify_tracked_files(root_fd, expected, checkout_metadata):
    # root_fd is borrowed, NOT selected here. The calling trusted job pre-opens
    # its private physical, run-unique checkout; no path selector or CLI exists.
    inode = os.fstat(root_fd)
    uid = os.getuid()
    dev = inode.st_dev
    need(uid != 0 and uid == os.geteuid() and plain_owner(inode, uid, dev) and
         stat.S_ISDIR(inode.st_mode) and inode.st_mode & 0o777 == 0o700, "physical-root")
    children = children_by_parent(expected)
    verified = {}
    measurements = {}
    first_names = {}
    seen_dirs = {(dev, inode.st_ino)}
    seen_files = set()

    def lstat(parent, name):
        return os.stat(name, dir_fd=parent, follow_symlinks=False)

    def names(folder):
        # Independent directory-stream position; dup() alone shares file offset.
        with held(os.open(b".", FLAGS_DIR, dir_fd=folder)) as stream:
            need(stamp(os.fstat(stream)) == stamp(os.fstat(folder)), "physical-directory")
            found = set()
            with os.scandir(stream) as it:
                for item in it:
                    name = os.fsencode(item.name)
                    need(len(found) < MAX_DIR_ENTRIES and name not in found, "physical-inventory")
                    found.add(name)
            return found

    def directory(folder, relative, first):
        local = children[relative]
        expected_names = set(local) | ({ROOT_GIT} if not relative and checkout_metadata else set())
        before = stamp(os.fstat(folder))
        need(names(folder) == expected_names, "physical-inventory")
        if not relative and checkout_metadata:
            # Only the single physical standard checkout metadata directory;
            # do not descend into git objects, config, or external data.
            info = lstat(folder, ROOT_GIT)
            need(stat.S_ISDIR(info.st_mode) and plain_owner(info, uid, dev), "physical-git-metadata")
            if first:
                git_identity = (dev, info.st_ino)
                need(git_identity not in seen_dirs, "physical-git-metadata")
                measurements[ROOT_GIT] = stamp(info)
                seen_dirs.add(git_identity)
            else:
                need(measurements[ROOT_GIT] == stamp(info), "physical-git-metadata")
        if first:
            first_names[relative] = before
        else:
            need(first_names[relative] == before, "physical-directory-changed")
        for name, row in sorted(local.items()):
            child = relative + b"/" + name if relative else name
            visible = lstat(folder, name)
            key = (dev, visible.st_ino)
            need(plain_owner(visible, uid, dev), "physical-owner-mode")
            if row.mode == MODE_DIR:
                need(stat.S_ISDIR(visible.st_mode), "physical-directory-type")
                if first:
                    need(key not in seen_dirs, "physical-directory-alias")
                    seen_dirs.add(key)
                with held(os.open(name, FLAGS_DIR, dir_fd=folder)) as member:
                    need(stamp(os.fstat(member)) == stamp(visible), "physical-directory-identity")
                    directory(member, child, first)
                    need(stamp(os.fstat(member)) == stamp(visible), "physical-directory-identity")
                need(stamp(lstat(folder, name)) == stamp(visible), "physical-named-directory")
                if first:
                    verified[child] = row
                continue
            need(stat.S_ISREG(visible.st_mode) and visible.st_nlink == 1, "physical-file-type")
            exec_bits = visible.st_mode & 0o111
            need(bool(exec_bits) == (row.mode == MODE_EXE) and (not exec_bits or exec_bits & 0o100),
                 "physical-executable-mode")
            need(visible.st_size == row.size, "physical-file-size")
            if not first:
                need(stamp(visible) == measurements[child], "physical-file-changed")
                continue
            need(key not in seen_files, "physical-file-alias")
            seen_files.add(key)
            with held(os.open(name, FLAGS_FILE, dir_fd=folder)) as member:
                need(stamp(os.fstat(member)) == stamp(visible), "physical-file-identity")
                git = sha1(b"blob " + str(row.size).encode("ascii") + b"\0")
                raw = sha256()
                remaining = row.size
                while remaining:
                    data = os.read(member, min(65536, remaining))
                    need(0 < len(data) <= remaining, "physical-file-read")
                    git.update(data)
                    raw.update(data)
                    remaining -= len(data)
                need(os.read(member, 1) == b"", "physical-file-growth")
                need(git.hexdigest() == row.oid, "physical-raw-blob")
                need(stamp(os.fstat(member)) == stamp(visible), "physical-file-changed")
            need(stamp(lstat(folder, name)) == stamp(visible), "physical-named-file")
            measurements[child] = stamp(visible)
            verified[child] = Row(row.mode, git.hexdigest(), row.size)
            hash_parts[child] = raw.hexdigest()
        need(names(folder) == expected_names and stamp(os.fstat(folder)) == before,
             "physical-directory-changed")

    hash_parts = {}
    directory(root_fd, b"", True)
    directory(root_fd, b"", False)
    need(stamp(os.fstat(root_fd)) == stamp(inode) and verified == expected, "physical-complete")
    aggregate = sha256(b"hub-frozen-cancel-tracked-readback-v1\0")
    for relative, digest in sorted(hash_parts.items()):
        row = verified[relative]
        aggregate.update(row.mode + b" " + row.oid.encode("ascii") + b" " +
                         str(row.size).encode("ascii") + b" " + digest.encode("ascii") +
                         b"\t" + relative + b"\0")
    return tree_hash(verified), aggregate.hexdigest()


def _verify(root_fd, frozen_listing, selected_listing, checkout_metadata):
    selected = select_listings(frozen_listing, selected_listing)
    try:
        actual, digest = verify_tracked_files(root_fd, selected, checkout_metadata)
    except OSError:
        raise SourceRefusal("physical-unconfirmed") from None
    need(actual == SELECTED_TREE, "physical-tree")
    return {
        "schema": "hub-frozen-cancel-tracked-source-preflight-v1",
        "frozenCommit": FROZEN_COMMIT, "frozenTree": FROZEN_TREE,
        "trackedTree": actual, "trackedReadbackSHA256": digest,
        "trackedFiles": 1350, "scope": "source-only",
        "sourceRootKind": "checkout" if checkout_metadata else "materialized-stage",
        "commitAndWorkflowAdmitted": False, "vendorToolchainAdmitted": False,
        "buildAttempted": False, "releaseAcceptance": False,
    }


def verify_frozen_cancel_checkout(root_fd, frozen_listing, selected_listing):
    """Trusted exact clean checkout; one plain .git directory, no other extras."""
    return _verify(root_fd, frozen_listing, selected_listing, True)


def verify_frozen_cancel_materialized_stage(root_fd, frozen_listing, selected_listing):
    """Trusted exact materialized source stage; .git and all other extras forbidden."""
    return _verify(root_fd, frozen_listing, selected_listing, False)
