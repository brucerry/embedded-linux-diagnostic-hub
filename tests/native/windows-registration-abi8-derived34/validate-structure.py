#!/usr/bin/env python3
"""Finite data-only validator for the exact 34-name ABI8 derived importer diagnostic.
No execution, loading, extraction, probing the host runtime, or registry access.
Unknown COFF layouts refuse; structural success is not Electron compatibility.
"""
import hashlib
import json
import os
import re
import stat
import struct
import sys
from pathlib import Path

MAX_FILE = 16 * 1024 * 1024
HOST = b"NODE.EXE"
NAMES = frozenset((
    b"napi_add_env_cleanup_hook",
    b"napi_check_object_type_tag",
    b"napi_create_async_work",
    b"napi_create_error",
    b"napi_create_object",
    b"napi_create_promise",
    b"napi_create_reference",
    b"napi_create_string_utf8",
    b"napi_create_threadsafe_function",
    b"napi_define_properties",
    b"napi_delete_async_work",
    b"napi_delete_reference",
    b"napi_get_array_length",
    b"napi_get_boolean",
    b"napi_get_cb_info",
    b"napi_get_element",
    b"napi_get_named_property",
    b"napi_get_reference_value",
    b"napi_get_undefined",
    b"napi_get_value_double",
    b"napi_get_value_string_utf16",
    b"napi_is_array",
    b"napi_object_freeze",
    b"napi_queue_async_work",
    b"napi_ref_threadsafe_function",
    b"napi_reject_deferred",
    b"napi_release_threadsafe_function",
    b"napi_remove_env_cleanup_hook",
    b"napi_resolve_deferred",
    b"napi_throw_error",
    b"napi_type_tag_object",
    b"napi_typeof",
    b"napi_unwrap",
    b"napi_wrap",
))
CORE_COUNT = 37
INDEX_COUNT = 71
DESCRIPTOR = b"__IMPORT_DESCRIPTOR_NODE"
NULL_DESCRIPTOR = b"__NULL_IMPORT_DESCRIPTOR"
NULL_THUNK = b"\x7fNODE_NULL_THUNK_DATA"
SUPPORT = frozenset((DESCRIPTOR, NULL_DESCRIPTOR, NULL_THUNK))
IDATA = frozenset((b".idata$2", b".idata$3", b".idata$4", b".idata$5", b".idata$6"))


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
    need(count == len(owners) == INDEX_COUNT)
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
        need(len(members) < 40)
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
    need(at == len(data) and len(members) in (CORE_COUNT+2, CORE_COUNT+3))
    need(members[0][1] == members[1][1] == b"/")
    core = members[2:]
    longnames = None
    if core[0][1] == b"//":
        longnames = core[0][2]
        need(longnames in (b"", HOST + b"\x00", HOST + b"/\n"))
        core = core[1:]
    need(len(core) == CORE_COUNT)
    offsets = {row[0] for row in core}
    for _, name, _ in core:
        need(name in (HOST, HOST + b"/") or
             (name == b"/0" and longnames in (HOST + b"\x00", HOST + b"/\n")))
    phase("archive-index")
    first = members[0][2]
    count = unpack(">I", first, 0)[0]
    need(count == INDEX_COUNT)
    owners = [unpack(">I", first, 4 + 4*i)[0] for i in range(count)]
    need(all(x in offsets for x in owners))
    idx1 = index_names(first, 4 + 4*count, count, owners)
    second = members[1][2]
    n = u32(second, 0)
    need(n == CORE_COUNT)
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
    profile=support_profile(support)
    # Both physical index copies and each claimed role/body already passed exact checks.
    # Canonical semantic contract, not raw reproducibility or full binary equivalence.
    role_by_offset={}
    for location,_,body in core:
        claims=sorted(name.decode('ascii') for name,off in idx1.items() if off==location)
        need(bool(claims))
        role_by_offset[location]=claims
    normalized={'schema':'hub-abi8-derived-import-contract-v1','host':HOST.decode('ascii'),'machine':'8664','profile':profile,'coreMembers':CORE_COUNT,'indexedSymbols':INDEX_COUNT,'owners':sorted(role_by_offset.values())}
    norm=(json.dumps(normalized,ensure_ascii=True,sort_keys=True,separators=(',',':'))+'\n').encode('ascii')
    return profile,hashlib.sha256(norm).hexdigest()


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


EXPECTED = {"legacy":"609a0a7b2cd54b1ceb590131e79e413e8afa311b604dbbd429045ee939646e22","msvc-c11":"a4c4022b7b35dbe728580d50adfe387f564d20569d22f72d7ac46677d7ec5ae3"}

def verify_sources(root):
    phase("source")
    base = root/"tests/native/windows-registration-abi8-derived34"
    authority=checked_file(root/"tests/native/windows-installer-authority/authority.cc")
    binding=checked_file(root/"tests/native/windows-installer-authority/binding.gyp")
    defn=checked_file(base/"selection.def")
    up=checked_file(base/"upstream/node_api.def")
    versions=checked_file(base/"upstream/symbols.js")
    license_bytes=checked_file(base/"licenses/Node-API-headers-LICENSE.txt")
    expected=(("c9618de306b75cdd0a1303ac35125e43415745eb57d7b08636ec734cc3763788",authority,105343),
              ("c11ac2f295a59e2fd16dca8b1bebc3b6e86889eddb4ae4429d47c1ede5bb0917",binding,779),
              ("514ffbc91e36acdaf8e9d5dd52421ea296601cc94ae782cce38b278e9bb98c73",defn,753),
              ("e0d5e3da0520a42e26b563f6321291081bd15bdd20821d46818e5f47900f77d6",up,3550),
              ("f0e076888936048ed171c007bb02f626314cf5253448969669b9c6d92f46168a",versions,6771),
              ("a553508f516031c91f3af1148d44970cb81bbae6c4f091be6835d39cc252238c",license_bytes,1064))
    need(all(len(b)==n and hashlib.sha256(b).hexdigest()==h for h,b,n in expected))
    need(defn == b"NAME NODE.EXE\nEXPORTS\n"+b"\n".join(sorted(NAMES))+b"\n" and len(NAMES)==34)
    found=set(re.findall(rb"\b((?:napi|node_api)_[A-Za-z0-9_]+)\s*\(",authority))
    need(found == NAMES)
    entries=up.splitlines();need(entries[:2]==[b"NAME NODE.EXE",b"EXPORTS"] and len(entries[2:])==len(set(entries[2:])))
    need(versions.count(b"const v9 = {")==1)
    v8=versions.split(b"const v9 = {")[0]
    known=set(re.findall(rb"'((?:napi|node_api)_[a-z_0-9]+)'",v8))
    need(NAMES<=set(entries[2:]) and NAMES<=known)
    print("ABI8_DERIVED34_SOURCE_CANDIDATES_OK count=34 actualCOFF=false")

def main():
    need(sys.flags.optimize == 0 and len(sys.argv) == 3 and sys.argv[1] in ("source","library"))
    phase("root")
    root = Path(sys.argv[2]); need(root.is_absolute() and root == root.resolve(strict=True))
    if sys.argv[1]=="source":
        verify_sources(root)
        return
    phase("library-read")
    data = checked_file(root/"diagnostic-hub-napi8-derived34.lib")
    profile, normalized = import_archive(data)
    phase("normalized")
    need(normalized == EXPECTED[profile])
    print("ABI8_DERIVED34_IMPORT_COFF_OK raw="+hashlib.sha256(data).hexdigest()+" normalized="+normalized+" profile="+profile)

DIAGNOSTIC_PHASES = frozenset(("args","archive-framing","archive-index","archive-owners","archive-short","msvc-header","msvc-sections","msvc-content","msvc-debug","msvc-ranges","msvc-strings","msvc-symbols","msvc-relocations","support-profile","msvc-equality","legacy-support","root","source","library-read","normalized","unknown"))
if __name__ == "__main__":
    try: main()
    except Exception:
        print("ABI8_DERIVED34_IMPORT_COFF_REFUSED phase="+(_phase if _phase in DIAGNOSTIC_PHASES else "unknown"))
        sys.exit(1)
