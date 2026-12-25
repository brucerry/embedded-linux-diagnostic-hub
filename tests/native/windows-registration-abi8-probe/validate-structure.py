#!/usr/bin/env python3
"""Finite data-only validator for the exact two-name ABI8 link diagnostic.
No execution, loading, extraction, probing the host runtime, or registry access.
Unknown COFF/PE layouts refuse; structural success is not Electron compatibility.
"""
import hashlib
import os
import stat
import struct
import sys
from pathlib import Path

MAX_FILE = 16 * 1024 * 1024
HOST = b"NODE.EXE"
NAMES = frozenset((b"napi_get_version", b"napi_check_object_type_tag"))
DESCRIPTOR = b"__IMPORT_DESCRIPTOR_NODE"
NULL_DESCRIPTOR = b"__NULL_IMPORT_DESCRIPTOR"
NULL_THUNK = b"\x7fNODE_NULL_THUNK_DATA"
SUPPORT = frozenset((DESCRIPTOR, NULL_DESCRIPTOR, NULL_THUNK))
IDATA = frozenset((b".idata$2", b".idata$3", b".idata$4", b".idata$5", b".idata$6"))
EXPORTS = frozenset((b"node_api_module_get_api_version_v1", b"napi_register_module_v1"))
# Closed stock Win32/MSVC release CRT DLL family. A new name requires review;
# this is a structural import allowlist, not loaded-system dependency proof.
ORDINARY = frozenset(x.encode("ascii") for x in (
    "kernel32.dll", "vcruntime140.dll", "vcruntime140_1.dll", "ucrtbase.dll",
    "api-ms-win-crt-runtime-l1-1-0.dll", "api-ms-win-crt-string-l1-1-0.dll",
    "api-ms-win-crt-heap-l1-1-0.dll", "api-ms-win-crt-stdio-l1-1-0.dll",
    "api-ms-win-crt-convert-l1-1-0.dll", "api-ms-win-crt-math-l1-1-0.dll",
    "api-ms-win-crt-locale-l1-1-0.dll", "api-ms-win-crt-environment-l1-1-0.dll",
    "api-ms-win-crt-filesystem-l1-1-0.dll", "api-ms-win-crt-time-l1-1-0.dll",
    "api-ms-win-crt-utility-l1-1-0.dll", "api-ms-win-crt-process-l1-1-0.dll",
))


# Finite failure phases only; no exception messages or binary metadata.
_phase = "args"


def phase(value):
    global _phase
    _phase = value


def need(value):
    if not value:
        raise ValueError("refused")


def take(data, start, size):
    need(isinstance(start, int) and isinstance(size, int) and
         0 <= start <= len(data) and 0 <= size <= len(data) - start)
    return data[start:start + size]


def unpack(fmt, data, start):
    return struct.unpack(fmt, take(data, start, struct.calcsize(fmt)))


def u16(data, at):
    return unpack("<H", data, at)[0]


def u32(data, at):
    return unpack("<I", data, at)[0]


def u64(data, at):
    return unpack("<Q", data, at)[0]


def zstr(data, start, maximum=128):
    need(0 <= start < len(data))
    lim = min(len(data), start + maximum + 1)
    end = data.find(b"\x00", start, lim)
    need(start < end < lim)
    return data[start:end], end + 1


def ascii_name(s, special=False):
    need(0 < len(s) <= 128 and all(
        0x21 <= c <= 0x7e or (special and c == 0x7f) for c in s))
    return s


def decimal(s):
    s = s.strip(b" ")
    need(0 < len(s) <= 10 and all(48 <= x <= 57 for x in s))
    return int(s)


def checked_file(path):
    # Parent workflow retains a read-sharing-only Windows file handle through
    # these reads/link. This check adds independent named/fd equality, not a
    # replacement for that parent-held custody.
    def facts(st):
        need(stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and st.st_ino != 0 and
             not (getattr(st, "st_file_attributes", 0) & 0x400) and
             0 < st.st_size <= MAX_FILE)
        return (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns)
    before = facts(path.lstat())
    with path.open("rb") as f:
        need(facts(os.fstat(f.fileno())) == before)
        data = f.read(before[2] + 1)
        need(len(data) == before[2] and f.read(1) == b"")
        need(facts(os.fstat(f.fileno())) == before and facts(path.lstat()) == before)
    need(facts(path.lstat()) == before)
    return data


def index_names(data, pos, count, owners):
    need(count == len(owners) and 1 <= count <= 16)
    result = {}
    for owner in owners:
        name, pos = zstr(data, pos)
        ascii_name(name, special=True)
        need(name not in result)
        result[name] = owner
    need(pos == len(data))
    return result


def import_archive(data):
    phase("archive-framing")
    need(data.startswith(b"!<arch>\n"))
    at, members = 8, []
    while at < len(data):
        need(len(members) < 16)
        head = take(data, at, 60)
        need(head[58:60] == b"\x60\n")
        name = head[:16].rstrip(b" ")
        size = decimal(head[48:58])
        start = at + 60
        body = take(data, start, size)
        members.append((at, name, body))
        at = start + size
        if at & 1:
            need(take(data, at, 1) == b"\n")
            at += 1
    need(at == len(data) and len(members) in (7, 8))
    need(members[0][1] == members[1][1] == b"/")
    core = members[2:]
    longnames = None
    if core[0][1] == b"//":
        longnames = core[0][2]
        need(longnames in (b"", HOST + b"\x00", HOST + b"/\n"))
        core = core[1:]
    need(len(core) == 5)
    offsets = {row[0] for row in core}
    for _, name, _ in core:
        need(name in (HOST, HOST + b"/") or
             (name == b"/0" and longnames in (HOST + b"\x00", HOST + b"/\n")))
    phase("archive-index")
    first = members[0][2]
    count = unpack(">I", first, 0)[0]
    need(count == 7)
    owners = [unpack(">I", first, 4 + 4*i)[0] for i in range(count)]
    need(all(x in offsets for x in owners))
    idx1 = index_names(first, 4 + 4*count, count, owners)
    second = members[1][2]
    n = u32(second, 0)
    need(n == 5)
    slots = [u32(second, 4+4*i) for i in range(n)]
    need(len(set(slots)) == n and set(slots) == offsets)
    at2 = 4 + 4*n
    count2 = u32(second, at2)
    need(count2 == count)
    indexes = [u16(second, at2+4+2*i) for i in range(count2)]
    need(all(1 <= x <= n for x in indexes))
    idx2 = index_names(second, at2+4+2*count2, count2, [slots[x-1] for x in indexes])
    need(idx1 == idx2)
    expected = set(SUPPORT)
    for name in NAMES:
        expected.update((name, b"__imp_" + name))
    need(set(idx1) == expected)
    phase("archive-owners")
    short = set()
    support = {}
    for location, _, body in core:
        claimed = frozenset(name for name, off in idx1.items() if off == location)
        phase("archive-owners")
        if take(body, 0, 4) == b"\x00\x00\xff\xff":
            phase("archive-short")
            need(len(body) >= 20)
            sig1, sig2, version, machine, _, size, _hint, flags = unpack("<HHHHIIHH", body, 0)
            need((sig1, sig2, version, machine, flags) == (0, 0xffff, 0, 0x8664, 4))
            need(size == len(body)-20)
            name, p = zstr(body, 20)
            module, p = zstr(body, p)
            need(p == len(body) and name in NAMES and name not in short and module == HOST)
            need(claimed == frozenset((name, b"__imp_" + name)))
            short.add(name)
        else:
            need(len(claimed) == 1)
            symbol = next(iter(claimed))
            need(symbol in SUPPORT and symbol not in support)
            support[symbol] = body
    phase("archive-owners")
    need(short == NAMES and set(support) == SUPPORT)
    return support_profile(support)


def import_support(data, expected):
    # Precisely the standard non-executable descriptor/null descriptor/null
    # thunk pseudo-objects. Unknown long-object layouts stay nonpassing.
    machine, count, _, ptr, count_syms, optional, _ = unpack("<HHIIIHH", data, 0)
    need(machine == 0x8664 and 1 <= count <= 2 and optional == 0 and
         1 <= count_syms <= 32)
    head_end = 20 + 40*count
    need(head_end <= len(data) and ptr >= head_end)
    end_syms = ptr + 18*count_syms
    string_size = u32(data, end_syms)
    need(4 <= string_size <= 2048 and end_syms + string_size == len(data))
    strings = take(data, end_syms, string_size)
    used = [(0, head_end), (ptr, len(data))]
    sections = {}
    order = []
    for i in range(count):
        hdr = take(data, 20+40*i, 40)
        name = hdr[:8].split(b"\x00", 1)[0]
        need(name in IDATA and name not in sections)
        virtual_size, virtual_addr, size, raw, rel, line, nr, nl, flags = unpack("<IIIIIIHHI", hdr, 8)
        need(virtual_size == virtual_addr == line == nl == 0 and
             flags & 0x40 != 0 and flags & (0x20 | 0x20000000 | 0x80) == 0)
        need(0 < size <= 64 and head_end <= raw and raw+size <= ptr)
        contents = take(data, raw, size)
        used.append((raw, raw+size))
        if nr:
            need(nr <= 3 and head_end <= rel and rel+10*nr <= ptr)
            used.append((rel, rel+10*nr))
        else:
            need(rel == 0)
        sections[name] = (contents, rel, nr)
        order.append(name)
    required = ({b".idata$2", b".idata$6"} if expected == DESCRIPTOR else
                {b".idata$3"} if expected == NULL_DESCRIPTOR else
                {b".idata$4", b".idata$5"})
    need(set(sections) == required)
    for name, (contents, _, nr) in sections.items():
        if name == b".idata$6":
            need(contents.startswith(HOST+b"\x00") and
                 contents[len(HOST)+1:] == b"\x00"*(len(contents)-len(HOST)-1) and 9 <= len(contents) <= 16)
        else:
            need(len(contents) == (20 if name in (b".idata$2", b".idata$3") else 8)
                 and not any(contents))
        need(nr == (3 if name == b".idata$2" else 0))
    ranges = sorted(used)
    prev = 0
    for lo, hi in ranges:
        need(prev <= lo <= hi <= len(data) and not any(take(data, prev, lo-prev)))
        prev = hi
    need(prev == len(data))
    symbols = {}
    defined_external = set()
    i = 0
    while i < count_syms:
        sym = take(data, ptr+18*i, 18)
        if sym[:4] == b"\x00"*4:
            offset = u32(sym, 4)
            need(4 <= offset < len(strings))
            name, _ = zstr(strings, offset)
        else:
            name = sym[:8].split(b"\x00", 1)[0]
        ascii_name(name, special=True)
        value, section, typ, storage, aux = unpack("<IhHBB", sym, 8)
        need(value == 0 and typ == 0 and name in IDATA | SUPPORT and
             storage in (2, 3, 104) and 0 <= section <= count and aux <= 1)
        if storage == 2 and section:
            need(name == expected and name not in defined_external)
            defined_external.add(name)
        elif storage == 2:
            need(name in SUPPORT | IDATA and name != expected)
        elif section:
            need(name == order[section-1])
        else:
            need(name in IDATA)
        symbols[i] = (name, section)
        if aux:
            need(storage == 3 and section > 0 and name == order[section-1] and i+1 < count_syms)
            sec_length, nr, lines = unpack("<IHH", data, ptr+18*(i+1))
            need(sec_length == len(sections[name][0]) and nr == sections[name][2] and lines == 0)
        i += 1+aux
    need(i == count_syms and defined_external == {expected})
    if expected == DESCRIPTOR:
        seen = {}
        _, rel, nr = sections[b".idata$2"]
        for i in range(nr):
            address, sym, kind = unpack("<IIH", data, rel+10*i)
            need(kind == 3 and sym in symbols and address not in seen)
            target, section = symbols[sym]
            need((target in (b".idata$4", b".idata$5") and section == 0) or
                 (target == b".idata$6" and section == order.index(target)+1))
            seen[address] = target
        need(seen == {0:b".idata$4", 12:b".idata$6", 16:b".idata$5"})


# Independently reviewed MSVC-generated pseudo-object profile. All three
# actual observations on the stock /DEF producer matched this shape. This
# is a separate whole-archive grammar, not a relaxed legacy parser, and no
# compiler/debug metadata value is treated as a trust or runtime receipt.
MSVC_DS = b".debug$S"
MSVC_COMP = b"@comp.id"
MSVC_SPECS = {
    DESCRIPTOR: (
        (MSVC_DS, 62, 0x42100040, 0),
        (b".idata$2", 20, 0xc0300040, 3),
        (b".idata$6", 10, 0xc0200040, 0),
    ),
    NULL_DESCRIPTOR: (
        (MSVC_DS, 62, 0x42100040, 0),
        (b".idata$3", 20, 0xc0300040, 0),
    ),
    NULL_THUNK: (
        (MSVC_DS, 62, 0x42100040, 0),
        (b".idata$5", 8, 0xc0400040, 0),
        (b".idata$4", 8, 0xc0400040, 0),
    ),
}
# Exact observed physical symbol order, section number, class and value.
# None is only the nonzero absolute compiler ID, checked equal across
# members. The three C_SECTION values copy base section flags, not offsets.
MSVC_SYMBOLS = {
    DESCRIPTOR: (
        (MSVC_COMP, -1, 3, None),
        (DESCRIPTOR, 2, 2, 0),
        (b".idata$2", 2, 104, 0xc0000040),
        (b".idata$6", 3, 3, 0),
        (b".idata$4", 0, 104, 0xc0000040),
        (b".idata$5", 0, 104, 0xc0000040),
        (NULL_DESCRIPTOR, 0, 2, 0),
        (NULL_THUNK, 0, 2, 0),
    ),
    NULL_DESCRIPTOR: ((MSVC_COMP, -1, 3, None), (NULL_DESCRIPTOR, 2, 2, 0)),
    NULL_THUNK: ((MSVC_COMP, -1, 3, None), (NULL_THUNK, 2, 2, 0)),
}


def msvc_c11_debug(data):
    # Microsoft cvinfo.h COMPILESYM/OBJNAMESYM, cvconst.h CV_CFL_LINK
    # and CV_CFL_X64, cvdump legacy C11 direct records (not C13).
    # Fixed 62 bytes: signature then exactly one S_OBJNAME_ST record
    # (reclen 15) and one S_COMPILE2_ST record (reclen 39).
    # No optional strings, extra records, relocations, or debug references.
    need(len(data) == 62 and u32(data, 0) == 2)
    need(unpack("<HH", data, 4) == (15, 0x0009))
    obj = take(data, 8, 13)
    # uint32 object signature is documented metadata, never authority.
    need(obj[4] == len(HOST) and obj[5:] == HOST)
    need(unpack("<HH", data, 21) == (39, 0x1013))
    comp = take(data, 25, 37)
    flags, machine, *_versions = unpack("<I7H", comp, 0)
    # Reserved bits must be zero. Linker language and x64 machine are
    # the documented semantic classes; actual version words/opaque
    # signature are not projected as provenance. All raw bytes must
    # also match in all three support objects.
    need(flags & 0xff == 7 and flags & 0xfffe0000 == 0 and machine == 0x00d0)
    need(comp[18] == 18 and len(comp[19:]) == 18 and
         all(32 <= c <= 126 for c in comp[19:]))


def import_support_msvc_c11(data, role):
    phase("msvc-header")
    specs = MSVC_SPECS[role]
    expected_symbols = MSVC_SYMBOLS[role]
    need(20 <= len(data) <= 65536)
    machine, count, _, ptr, syms, optional, characteristics = unpack("<HHIIIHH", data, 0)
    need(machine == 0x8664 and count == len(specs) and syms == len(expected_symbols)
         and optional == characteristics == 0)
    head_end = 20+40*count
    end_syms = ptr+18*syms
    need(head_end <= ptr and end_syms+4 <= len(data))
    string_size = u32(data, end_syms)
    need(4 <= string_size <= 2048 and end_syms+string_size == len(data))
    strings = take(data, end_syms, string_size)
    # Entire positive extents are occupied. Only the one observed I6
    # count-zero marker is excluded (no byte extent, never dereferenced).
    ranges = [(0, head_end), (ptr, len(data))]
    sections = {}
    marker = None
    phase("msvc-sections")
    for i, (name, size, flags, nr) in enumerate(specs):
        h = take(data, 20+40*i, 40)
        need(h[:8] == name.ljust(8, b"\x00"))
        vs, va, actual_size, raw, rel, line, actual_nr, nl, actual_flags = unpack("<IIIIIIHHI", h, 8)
        need(vs == va == line == nl == 0 and
             (actual_size, actual_nr, actual_flags) == (size, nr, flags))
        need(head_end <= raw and raw+size <= ptr)
        content = take(data, raw, size)
        ranges.append((raw, raw+size))
        if nr:
            need(head_end <= rel and rel+10*nr <= ptr)
            ranges.append((rel, rel+10*nr))
        elif role == DESCRIPTOR and name == b".idata$6":
            # Exactly the observed nonzero *other-boundary* class.
            # Microsoft documents zero normally; this producer-specific
            # exception is only for an empty table at a proven physical
            # boundary. No pointer traversal or nonzero count is allowed.
            need(head_end <= rel < ptr and rel != raw+size)
            marker = rel
        else:
            need(rel == 0)
        sections[name] = (content, rel, nr)
    phase("msvc-content")
    for name, (content, _, _) in sections.items():
        if name == MSVC_DS:
            continue
        if name == b".idata$6":
            need(content == HOST+b"\x00\x00")
        else:
            need(not any(content))
    phase("msvc-debug")
    debug = sections[MSVC_DS][0]
    msvc_c11_debug(debug)
    phase("msvc-ranges")
    prev = 0
    for lo, hi in sorted(ranges):
        need(prev <= lo < hi <= len(data) and not any(take(data, prev, lo-prev)))
        prev = hi
    need(prev == len(data))
    if role == DESCRIPTOR:
        need(marker is not None and any(marker in (lo, hi) for lo, hi in ranges)
             and not any(lo < marker < hi for lo, hi in ranges))
    else:
        need(marker is None)

    phase("msvc-strings")
    # Parse every string-table entry from its first byte, not arbitrary
    # substrings. Every long-name record must be referenced exactly once.
    # No unused strings, aliases, nonzero inline-name tail or hidden data.
    entries = {}
    pos = 4
    while pos < len(strings):
        need(len(entries) < len(expected_symbols))
        name, end = zstr(strings, pos)
        ascii_name(name, special=True)
        need(name not in entries.values())
        entries[pos] = name
        pos = end
    need(pos == len(strings))
    used_strings = set()
    actual_names = []
    compiler_id = None
    phase("msvc-symbols")
    for i, (name, section, storage, expected_value) in enumerate(expected_symbols):
        s = take(data, ptr+18*i, 18)
        if s[:4] == b"\x00"*4:
            offset = u32(s, 4)
            need(offset in entries and offset not in used_strings and entries[offset] == name)
            used_strings.add(offset)
        else:
            need(len(name) <= 8 and s[:8] == name.ljust(8, b"\x00"))
        value, actual_section, typ, actual_storage, aux = unpack("<IhHBB", s, 8)
        need((actual_section, typ, actual_storage, aux) == (section, 0, storage, 0))
        if expected_value is None:
            need(name == MSVC_COMP and value != 0)
            compiler_id = value
        else:
            need(value == expected_value)
        actual_names.append(name)
    need(used_strings == set(entries) and compiler_id is not None)
    # Fixed exact name list also proves no extra externally defined symbol,
    # debug symbol referenced by relocation or alternative support symbol.
    if role == DESCRIPTOR:
        phase("msvc-relocations")
        _, rel, nr = sections[b".idata$2"]
        seen = {}
        for i in range(nr):
            address, symbol, kind = unpack("<IIH", data, rel+10*i)
            need(kind == 3 and 0 <= symbol < len(actual_names) and
                 address <= 16 and address % 4 == 0 and address not in seen)
            seen[address] = actual_names[symbol]
        need(seen == {0:b".idata$4", 12:b".idata$6", 16:b".idata$5"})
    return debug, compiler_id


def support_profile(bodies):
    phase("support-profile")
    # The selector recognizes only the first exact header name, not any
    # alternate byte representation. A mixed archive must refuse. No
    # fallback to legacy on failure of the new profile or vice versa.
    selectors = [len(bodies[role]) >= 60 and bodies[role][20:28] == MSVC_DS
                 for role in (DESCRIPTOR, NULL_DESCRIPTOR, NULL_THUNK)]
    if any(selectors):
        need(all(selectors))
        facts = [import_support_msvc_c11(bodies[role], role)
                 for role in (DESCRIPTOR, NULL_DESCRIPTOR, NULL_THUNK)]
        phase("msvc-equality")
        need(facts[0] == facts[1] == facts[2])
        return "msvc-c11"
    phase("legacy-support")
    for role, data in bodies.items():
        import_support(data, role)
    return "legacy"


class Pe:
    def __init__(self, data):
        self.data = data
        need(take(data, 0, 2) == b"MZ")
        at = u32(data, 0x3c)
        need(64 <= at <= 4096 and take(data, at, 4) == b"PE\x00\x00")
        machine, n, _, _, _, opt, flags = unpack("<HHIIIHH", data, at+4)
        need(machine == 0x8664 and 1 <= n <= 96 and flags & 0x2000 != 0 and opt == 240)
        o = at+24
        need(u16(data, o) == 0x20b and u32(data, o+108) == 16)
        self.base = u64(data, o+24)
        self.image = u32(data, o+56)
        self.headers = u32(data, o+60)
        need(0 < self.base < (1<<63) and 0 < self.headers <= len(data) and
             self.headers <= self.image <= MAX_FILE)
        self.dirs = [unpack("<II", data, o+112+8*i) for i in range(16)]
        section_start = o+opt
        need(section_start+40*n <= self.headers)
        self.sections = []
        disk, virtual = [], []
        for i in range(n):
            hdr = take(data, section_start+40*i, 40)
            vs, va, rs, raw, rel, line, nr, nl, flags = unpack("<IIIIIIHHI", hdr, 8)
            need(rel == line == nr == nl == 0 and va >= self.headers and
                 max(vs, rs) > 0 and va+max(vs, rs) <= self.image)
            need((rs == 0 and raw == 0) or (rs > 0 and raw >= self.headers and raw+rs <= len(data)))
            if rs:
                disk.append((raw, raw+rs))
            virtual.append((va, va + max(vs, rs)))
            logical = vs if vs else rs
            self.sections.append((va, max(vs, rs), raw, rs, flags, logical))
        for ranges in (disk, virtual):
            ranges.sort()
            need(all(left[1] <= right[0] for left, right in zip(ranges, ranges[1:])))
        need(disk and max(x[1] for x in disk) == len(data))
        need(self.dirs[4] == self.dirs[11] == self.dirs[14] == (0, 0))
        for i, (rva, size) in enumerate(self.dirs):
            if i == 4:
                continue
            need((rva, size) == (0,0) or (rva > 0 and size > 0))
            if rva:
                self.section(rva, size, raw=True)

    def section(self, rva, size, raw=True):
        need(0 < rva < self.image and 0 < size <= self.image-rva)
        found = [s for s in self.sections if s[0] <= rva and
                 rva+size <= s[0] + (min(s[3],s[5]) if raw else s[1])]
        need(len(found) == 1)
        return found[0]

    def bytes(self, rva, size):
        va, _, raw, _, _, _ = self.section(rva, size)
        return take(self.data, raw+rva-va, size)

    def name(self, rva):
        va, _, raw, rs, _, logical = self.section(rva, 1)
        at = raw+rva-va
        limit = raw+min(rs,logical)
        name, end = zstr(self.data, at, min(128, limit-at-1))
        need(end <= limit)
        return ascii_name(name)

    def code(self, rva):
        flags = self.section(rva, 1)[4]
        need(flags & 0x20000000 != 0 and flags & 0x20 != 0 and flags & 0x80000000 == 0)

    def table(self, rva, cap):
        names = []
        for i in range(cap+1):
            value = u64(self.bytes(rva+8*i, 8), 0)
            if not value:
                need(names)
                return names
            need(i < cap and 0 < value < self.image and value+2 < self.image)
            self.bytes(value, 2)  # fully mapped hint, never ordinal
            name = self.name(value+2)
            need(name not in names)
            names.append(name)
        raise ValueError("table")

    def exports(self):
        rva, size = self.dirs[0]
        need(size >= 40)
        fields = unpack("<IIHHIIIIIII", self.bytes(rva, 40), 0)
        _, _, _, _, name_rva, _base, functions, names, af, an, ao = fields
        need(self.name(name_rva).lower() == b"abi8-probe.node")
        need(functions == names == len(EXPORTS))
        ranges = sorted(((af,af+4*functions),(an,an+4*names),(ao,ao+2*names)))
        need(all(rva+40 <= lo < hi <= rva+size for lo,hi in ranges) and
             all(x[1] <= y[0] for x,y in zip(ranges,ranges[1:])))
        named = set()
        ordinals = set()
        targets = set()
        for i in range(names):
            name = self.name(u32(self.bytes(an+4*i,4), 0))
            ordinal = u16(self.bytes(ao+2*i,2), 0)
            need(name in EXPORTS and name not in named and 0 <= ordinal < functions and ordinal not in ordinals)
            target = u32(self.bytes(af+4*ordinal,4), 0)
            need(not rva <= target < rva+size and target not in targets)
            self.code(target)
            named.add(name); ordinals.add(ordinal); targets.add(target)
        need(named == EXPORTS)

    def ordinary(self):
        rva, size = self.dirs[1]
        need(40 <= size <= 20*(len(ORDINARY)+1) and size % 20 == 0)
        seen = set()
        for i in range(size//20):
            fields = unpack("<IIIII", self.bytes(rva+20*i,20), 0)
            if fields == (0,0,0,0,0):
                need(i == size//20-1 and seen and b"kernel32.dll" in seen)
                return
            ilt, stamp, chain, name, iat = fields
            need(i < size//20-1 and ilt and iat and stamp == chain == 0)
            dll = self.name(name).lower()
            need(dll in ORDINARY and dll not in seen)
            names = self.table(ilt, 512)
            need(self.bytes(iat, 8*(len(names)+1)) == self.bytes(ilt, 8*(len(names)+1)))
            seen.add(dll)
        raise ValueError("ordinary")

    def delayed(self):
        rva, size = self.dirs[13]
        need(size == 64)
        attrs, name, hmod, iat, ilt, bound, unload, stamp = unpack("<IIIIIIII", self.bytes(rva,32), 0)
        need(attrs == 1 and name and hmod and iat and ilt and bound == unload == stamp == 0)
        need(not any(self.bytes(rva+32,32)) and self.name(name) == HOST)
        names = self.table(ilt, len(NAMES))
        need(set(names) == NAMES and len(names) == len(NAMES))
        # Prior to loading the IAT contains delay thunk VAs, not resolved host
        # addresses. This data-only test never claims actual IAT host binding.
        va, _, raw, rs, flags, logical = self.section(hmod, 8, raw=False)
        need(hmod-va+8 <= logical)
        need(flags & 0x80000000 != 0 and flags & 0x20000000 == 0)
        if hmod-va < rs:
            need(hmod-va+8 <= rs and not any(take(self.data,raw+hmod-va,8)))
        iat_flags = self.section(iat, 8*(len(names)+1))[4]
        need(iat_flags & 0x20000000 == 0)
        ext = 8*(len(names)+1)
        ranges = sorted(((iat,iat+ext),(ilt,ilt+ext),(hmod,hmod+8)))
        need(all(x[1] <= y[0] for x,y in zip(ranges,ranges[1:])))
        pointers = set()
        for i in range(len(names)):
            pointer = u64(self.bytes(iat+8*i,8),0)
            need(pointer > self.base and pointer not in pointers)
            self.code(pointer-self.base)
            pointers.add(pointer)
        need(u64(self.bytes(iat+8*len(names),8),0) == 0)


def main():
    need(sys.flags.optimize == 0 and len(sys.argv) == 3 and sys.argv[1] in ("library","final"))
    phase("root")
    root = Path(sys.argv[2])
    need(root.is_absolute() and root == root.resolve(strict=True))
    phase("library-read")
    lib = checked_file(root/"diagnostic-hub-napi8-import.lib")
    profile = import_archive(lib)
    if sys.argv[1] == "library":
        phase("success-marker")
        print("ABI8_IMPORT_COFF_OK " + hashlib.sha256(lib).hexdigest() + " profile=" + profile)
        return
    phase("image-read")
    data = checked_file(root/"abi8-probe.node")
    phase("pe-layout")
    pe = Pe(data)
    phase("pe-exports")
    pe.exports()
    phase("pe-ordinary")
    pe.ordinary()
    phase("pe-delay")
    pe.delayed()
    phase("success-marker")
    print("ABI8_LINK_PE_OK " + hashlib.sha256(lib).hexdigest() + " " +
          hashlib.sha256(data).hexdigest() + " profile=" + profile)


DIAGNOSTIC_PHASES = frozenset((
    "args",
    "archive-framing",
    "archive-index",
    "archive-owners",
    "archive-short",
    "msvc-header",
    "msvc-sections",
    "msvc-content",
    "msvc-debug",
    "msvc-ranges",
    "msvc-strings",
    "msvc-symbols",
    "msvc-relocations",
    "support-profile",
    "msvc-equality",
    "legacy-support",
    "root",
    "library-read",
    "success-marker",
    "image-read",
    "pe-layout",
    "pe-exports",
    "pe-ordinary",
    "pe-delay",
    "unknown",
))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("ABI8_STRUCTURE_REFUSED phase=" +
              (_phase if _phase in DIAGNOSTIC_PHASES else "unknown"))
        sys.exit(1)
