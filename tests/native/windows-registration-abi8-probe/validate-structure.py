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


# Only constant, predeclared diagnostic categories; never exception text.
_phase = "args"
_descriptor_header_detail = None
_support_detail_lines = ()
_support_semantic_lines = ()


def diagnostic(value):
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
    diagnostic("file-named")
    before = facts(path.lstat())
    diagnostic("file-open")
    with path.open("rb") as f:
        diagnostic("file-fd")
        need(facts(os.fstat(f.fileno())) == before)
        diagnostic("file-read")
        data = f.read(before[2] + 1)
        need(len(data) == before[2] and f.read(1) == b"")
        diagnostic("file-recheck")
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
    diagnostic("ar-magic")
    need(data.startswith(b"!<arch>\n"))
    at, members = 8, []
    while at < len(data):
        diagnostic("ar-header")
        need(len(members) < 16)
        head = take(data, at, 60)
        need(head[58:60] == b"\x60\n")
        name = head[:16].rstrip(b" ")
        diagnostic("ar-extent")
        size = decimal(head[48:58])
        start = at + 60
        body = take(data, start, size)
        members.append((at, name, body))
        at = start + size
        if at & 1:
            diagnostic("ar-padding")
            need(take(data, at, 1) == b"\n")
            at += 1
    diagnostic("ar-count")
    need(at == len(data) and len(members) in (7, 8))
    diagnostic("ar-linkers")
    need(members[0][1] == members[1][1] == b"/")
    core = members[2:]
    longnames = None
    diagnostic("ar-longnames")
    if core[0][1] == b"//":
        longnames = core[0][2]
        need(longnames in (b"", HOST + b"\x00", HOST + b"/\n"))
        core = core[1:]
    diagnostic("ar-core")
    need(len(core) == 5)
    offsets = {row[0] for row in core}
    for _, name, _ in core:
        need(name in (HOST, HOST + b"/") or
             (name == b"/0" and longnames in (HOST + b"\x00", HOST + b"/\n")))
    diagnostic("idx-first-count")
    first = members[0][2]
    count = unpack(">I", first, 0)[0]
    need(count == 7)
    diagnostic("idx-first-offsets")
    owners = [unpack(">I", first, 4 + 4*i)[0] for i in range(count)]
    need(all(x in offsets for x in owners))
    diagnostic("idx-first-names")
    idx1 = index_names(first, 4 + 4*count, count, owners)
    diagnostic("idx-second-count")
    second = members[1][2]
    n = u32(second, 0)
    need(n == 5)
    diagnostic("idx-second-slots")
    slots = [u32(second, 4+4*i) for i in range(n)]
    need(len(set(slots)) == n and set(slots) == offsets)
    diagnostic("idx-second-count-symbols")
    at2 = 4 + 4*n
    count2 = u32(second, at2)
    need(count2 == count)
    indexes = [u16(second, at2+4+2*i) for i in range(count2)]
    need(all(1 <= x <= n for x in indexes))
    diagnostic("idx-second-names")
    idx2 = index_names(second, at2+4+2*count2, count2, [slots[x-1] for x in indexes])
    diagnostic("idx-consistency")
    need(idx1 == idx2)
    diagnostic("idx-closed-symbols")
    expected = set(SUPPORT)
    for name in NAMES:
        expected.update((name, b"__imp_" + name))
    need(set(idx1) == expected)
    short = set()
    support = set()
    for location, _, body in core:
        diagnostic("ar-role")
        claimed = frozenset(name for name, off in idx1.items() if off == location)
        if take(body, 0, 4) == b"\x00\x00\xff\xff":
            diagnostic("short-header")
            need(len(body) >= 20)
            sig1, sig2, version, machine, _, size, _hint, flags = unpack("<HHHHIIHH", body, 0)
            need((sig1, sig2, version, machine, flags) == (0, 0xffff, 0, 0x8664, 4))
            diagnostic("short-extent")
            need(size == len(body)-20)
            diagnostic("short-names")
            name, p = zstr(body, 20)
            module, p = zstr(body, p)
            need(p == len(body) and name in NAMES and name not in short and module == HOST)
            diagnostic("short-owner")
            need(claimed == frozenset((name, b"__imp_" + name)))
            short.add(name)
        else:
            need(len(claimed) == 1)
            symbol = next(iter(claimed))
            need(symbol in SUPPORT and symbol not in support)
            try:
                import_support(body, symbol)
            except Exception:
                # Original refusal remains decisive. Observe only the exact
                # previously observed header shape; no second validation pass.
                global _support_detail_lines, _support_semantic_lines
                if (symbol == DESCRIPTOR and _phase == "support-descriptor-header" and
                    _descriptor_header_detail ==
                    "complete machine=amd64 sections=3 optional=0 symbols=8 headers=fit table=fit"):
                    try:
                        _support_detail_lines = obs_archive_support(core, idx1)
                    except Exception:
                        _support_detail_lines = ()
                    if _support_detail_lines == OBS_SEM_EXPECTED:
                        try:
                            _support_semantic_lines = obs_semantic_support(core, idx1, _support_detail_lines)
                        except Exception:
                            _support_semantic_lines = ()
                raise
            support.add(symbol)
    diagnostic("ar-role-set")
    need(short == NAMES and support == SUPPORT)


def descriptor_header_projection(data_size, machine, count, ptr, count_syms, optional):
    # Fixed classifications only, not validation; never disclose a raw header,
    # timestamp, pointer, characteristics or out-of-range integer.
    m = "amd64" if machine == 0x8664 else "unknown" if machine == 0 else "other"
    s = str(count) if 0 <= count <= 16 else "over16"
    o = str(optional) if optional in (0, 224, 240) else "other"
    n = str(count_syms) if 0 <= count_syms <= 32 else "33-128" if count_syms <= 128 else "over128"
    # Spec-derived extent with declared optional bytes. This is observation
    # only; the strict validator below still requires optional == 0.
    headers_end = 20 + optional + 40 * count
    headers = "fit" if headers_end <= data_size else "out"
    table = ("fit" if headers_end <= ptr and ptr + 18 * count_syms + 4 <= data_size
             else "out")
    return (f"complete machine={m} sections={s} optional={o} symbols={n}"
            f" headers={headers} table={table}")


# Observation only. Fixed role names and bounded metadata; no raw symbol,
# section, debug payload, offsets, timestamps, directives or paths are emitted.
OBS_ROLE = ((DESCRIPTOR, "descriptor"), (NULL_DESCRIPTOR, "null-descriptor"),
            (NULL_THUNK, "null-thunk"))
OBS_SECTION = {b".idata$2":"I2", b".idata$3":"I3", b".idata$4":"I4",
               b".idata$5":"I5", b".idata$6":"I6", b".debug$F":"DF",
               b".debug$S":"DS", b".debug$P":"DP", b".debug$T":"DT",
               b".drectve":"DR"}
OBS_SYMBOL = {**OBS_SECTION, DESCRIPTOR:"D", NULL_DESCRIPTOR:"N",
              NULL_THUNK:"T", b"@feat.00":"FE", b"@comp.id":"CO", b".file":"FL"}
OBS_STORAGE = {2:"E", 3:"S", 104:"Q", 103:"F", 105:"W"}
OBS_RELOC = {3:"A", 10:"S", 11:"R", 4:"P"}
OBS_FLAGS = (0x20000000, 0x40000000, 0x80000000, 0x02000000,
             0x00000200, 0x00000800, 0x00001000, 0x01000000)
OBS_FLAG_MASK = sum(OBS_FLAGS) | 0x00f00000 | 0xe0


def obs_count(value, maximum):
    return str(value) if 0 <= value <= maximum else "over"


def obs_zero(value):
    return "Z" if value == 0 else "N"


def obs_name(raw):
    name, _, tail = raw.partition(b"\x00")
    return name if name and not any(tail) else None


def obs_symbol_name(raw, strings):
    if raw[:4] == b"\x00"*4:
        off = u32(raw, 4)
        if not 4 <= off < len(strings):
            return None
        try:
            return zstr(strings, off)[0]
        except ValueError:
            return None
    return obs_name(raw)


def obs_content(data, label, offset, size, extent):
    if extent == "Z":
        return "EMPTY"
    if extent != "F":
        return "UNREAD"
    if label in ("I2", "I3", "I4", "I5"):
        want = 20 if label in ("I2", "I3") else 8
        return "ZERO" if size == want and not any(take(data, offset, size)) else "OTHER"
    if label == "I6":
        if 9 <= size <= 16:
            raw = take(data, offset, size)
            if raw.startswith(HOST+b"\x00") and not any(raw[len(HOST)+1:]):
                return "HOST"
        return "OTHER"
    if label == "DR":
        return "DIRECTIVE"  # never parse or disclose linker-option text
    if label != "DS":
        return "OTHER"
    # Only C13 subsection framing and type classes; never read/display
    # subsection payload or CodeView symbol-record names/paths.
    if size < 4 or size > 4096:
        return "CVBOUND"
    if u32(data, offset) != 4:
        return "CVOTHER"
    pos, end, count, only_symbols, known = offset+4, offset+size, 0, True, True
    while pos < end:
        if count >= 16 or pos+8 > end:
            return "CVFRAME"
        typ, length = unpack("<II", data, pos)
        payload = pos+8
        after = payload+length
        aligned = after + ((-length) & 3)
        if aligned > end:
            return "CVFRAME"
        # No subsection payload is consulted. Unknown/ignored kinds are
        # explicitly not the known framing classification.
        only_symbols = only_symbols and typ == 0xf1
        known = known and 0xf1 <= typ <= 0x100
        count += 1
        pos = aligned
    if pos != end or count == 0:
        return "CVFRAME"
    return "CVSYM" if only_symbols else "CVKNOWN" if known else "CVUNKNOWN"


def obs_role(data, role_label, role):
    prefix = "ABI8_SUPPORT_META_V1|" + role_label + "|"
    # Independent small projection bounds, not an alternate acceptance path.
    if not 20 <= len(data) <= 65536:
        return prefix + "unavailable|-|-|-|U|U"
    machine, count, _, ptr, count_syms, optional, _ = unpack("<HHIIIHH", data, 0)
    header = ",".join(part.split("=", 1)[1] for part in
                      descriptor_header_projection(len(data), machine, count, ptr,
                                                   count_syms, optional).split()[1:])
    head_end = 20+40*count
    end_syms = ptr+18*count_syms
    if not (machine == 0x8664 and optional == 0 and 1 <= count <= 4 and
            1 <= count_syms <= 16 and head_end <= ptr and end_syms+4 <= len(data)):
        return prefix + "header|" + header + "|-|-|U|U"
    strsize = u32(data, end_syms)
    string_fit = 4 <= strsize <= 2048 and end_syms+strsize == len(data)
    strings = take(data, end_syms, strsize) if string_fit else None
    state = "full" if string_fit else "sections-string"
    sec = []
    for i in range(count):
        h = take(data, 20+40*i, 40)
        rawname = obs_name(h[:8])
        label = OBS_SECTION.get(rawname, "OTHER")
        vs, va, size, raw, rel, line, nr, nl, flags = unpack("<IIIIIIHHI", h, 8)
        sec.append((rawname, label, vs, va, size, raw, rel, line, nr, nl, flags))
    names = {}
    symbols = []
    i = 0
    while strings is not None and i < count_syms:
        s = take(data, ptr+18*i, 18)
        name = obs_symbol_name(s[:8], strings)
        label = OBS_SYMBOL.get(name, "BAD" if name is None else "OTHER")
        value, index, typ, storage, aux = unpack("<IhHBB", s, 8)
        if i+1+aux > count_syms:
            state = "sections-aux"
            names.clear()
            symbols.clear()
            break
        section = ("U" if index == 0 else "A" if index == -1 else "D" if index == -2
                   else str(index) if 1 <= index <= count else "O")
        ac = "N" if aux == 0 else "O"
        if (aux == 1 and storage == 3 and 1 <= index <= count and
            name in OBS_SECTION and name == sec[index-1][0]):
            length, nr, nl = unpack("<IHH", data, ptr+18*(i+1))
            ac = "V" if (length, nr, nl) == (sec[index-1][4], sec[index-1][8], 0) else "O"
        symbols.append(":".join((label, OBS_STORAGE.get(storage, "O"), section,
                                 obs_zero(value), obs_zero(typ), str(aux), ac)))
        names[i] = (name, label, index)
        i += 1+aux
    rows = []
    ranges = [(0, head_end), (ptr, len(data))]
    extents_ok = True
    descmap = "U"
    for rawname, label, vs, va, size, raw, rel, line, nr, nl, flags in sec:
        kinds = flags & 0xe0
        k = {0:"N", 0x20:"C", 0x40:"I", 0x80:"U"}.get(kinds,"M")
        f = "".join("1" if flags & bit else "0" for bit in OBS_FLAGS)
        f += "1" if flags & ~OBS_FLAG_MASK else "0"
        rawextent = ("Z" if size == raw == 0 else "F" if
                     size > 0 and head_end <= raw and raw+size <= ptr else "O")
        relextent = ("Z" if nr == rel == 0 else "F" if
                     nr > 0 and head_end <= rel and rel+10*nr <= ptr else "O")
        extents_ok = extents_ok and rawextent != "O" and relextent != "O"
        if rawextent == "F":
            ranges.append((raw, raw+size))
        if relextent == "F":
            ranges.append((rel, rel+10*nr))
        types, targets, sites = "-", "-", "-"
        if relextent == "F" and nr <= 16:
            kinds, valid, addressed, seen, matches = [], [], [], {}, True
            for n in range(nr):
                address, symbol, kind = unpack("<IIH", data, rel+10*n)
                kinds.append(OBS_RELOC.get(kind, "X"))
                target = names.get(symbol)
                valid.append("V" if target is not None else "X" if state == "full" else "U")
                width = {3:4, 10:2, 11:4, 4:4}.get(kind)
                addressed.append("V" if width is not None and rawextent == "F" and
                                   address+width <= size else "X")
                if target is None or address in seen or kind != 3:
                    matches = False
                else:
                    tname, _, tindex = target
                    if ((tname in (b".idata$4", b".idata$5") and tindex == 0) or
                        (tname == b".idata$6" and 1 <= tindex <= count and sec[tindex-1][0] == tname)):
                        seen[address] = tname
                    else:
                        matches = False
            types, targets, sites = "".join(kinds), "".join(valid), "".join(addressed)
            if state == "full" and role == DESCRIPTOR and rawname == b".idata$2":
                descmap = ("Y" if matches and rawextent == "F" and size == 20 and
                           sites == "VVV" and seen == {0:b".idata$4",12:b".idata$6",16:b".idata$5"}
                           else "N")
        elif state == "full" and role == DESCRIPTOR and rawname == b".idata$2":
            descmap = "N"
        rows.append(":".join((label, k, f, str((flags >> 20) & 15), obs_count(size,256),
                              rawextent, "Z" if vs == va == line == nl == 0 else "N",
                              obs_count(nr,16), relextent, types, targets, sites,
                              obs_content(data,label,raw,size,rawextent))))
    # Exact raw/relocation extents and gaps as a class only.
    previous, nonzero = 0, False
    if extents_ok:
        for lo, hi in sorted(ranges):
            if not previous <= lo <= hi <= len(data):
                extents_ok = False
                break
            nonzero = nonzero or any(take(data, previous, lo-previous))
            previous = hi
    spans = "O" if not extents_ok or previous != len(data) else "N" if nonzero else "Z"
    # Duplicate descriptor data sections cannot yield an affirmative projected map.
    if state == "full" and role == DESCRIPTOR and sum(s[0] == b".idata$2" for s in sec) != 1:
        descmap = "N"
    return prefix + "|".join((state, header, ";".join(rows),
                              ";".join(symbols) if state == "full" else "-", spans, descmap))


def obs_archive_support(core, idx1):
    # Exact fixed ownership derived from the already checked closed two indexes.
    # Each candidate is a distinct sole-symbol support body, never a short import.
    by_offset = {off: body for off, _, body in core}
    lines = []
    for role, label in OBS_ROLE:
        try:
            off = idx1[role]
            claimed = frozenset(name for name, owner in idx1.items() if owner == off)
            body = by_offset[off]
            need(claimed == {role} and len(body) >= 4 and
                 take(body, 0, 4) != b"\x00\x00\xff\xff")
            lines.append(obs_role(body, label, role))
        except Exception:
            lines.append("ABI8_SUPPORT_META_V1|" + label + "|unavailable|-|-|-|U|U")
    return tuple(lines)


# Literal finite rows from the preceding admitted metadata observation.
# Equality selects only this known producer/layout for additional observation,
# never an acceptance criterion for a library.
OBS_SEM_EXPECTED = (
    "ABI8_SUPPORT_META_V1|descriptor|full|amd64,3,0,8,fit,fit|DS:I:010100000:1:62:F:Z:0:Z:-:-:-:CVOTHER;I2:I:011000000:3:20:F:Z:3:F:AAA:VVV:VVV:ZERO;I6:I:011000000:2:10:F:Z:0:O:-:-:-:HOST|CO:S:A:N:Z:0:N;D:E:2:Z:Z:0:N;I2:Q:2:N:Z:0:N;I6:S:3:Z:Z:0:N;I4:Q:U:N:Z:0:N;I5:Q:U:N:Z:0:N;N:E:U:Z:Z:0:N;T:E:U:Z:Z:0:N|O|Y",
    "ABI8_SUPPORT_META_V1|null-descriptor|full|amd64,2,0,2,fit,fit|DS:I:010100000:1:62:F:Z:0:Z:-:-:-:CVOTHER;I3:I:011000000:3:20:F:Z:0:Z:-:-:-:ZERO|CO:S:A:N:Z:0:N;N:E:2:Z:Z:0:N|Z|U",
    "ABI8_SUPPORT_META_V1|null-thunk|full|amd64,3,0,2,fit,fit|DS:I:010100000:1:62:F:Z:0:Z:-:-:-:CVOTHER;I5:I:011000000:4:8:F:Z:0:Z:-:-:-:ZERO;I4:I:011000000:4:8:F:Z:0:Z:-:-:-:ZERO|CO:S:A:N:Z:0:N;T:E:2:Z:Z:0:N|Z|U",
)
OBS_CV_KIND = {0x0001:"COMPILE1", 0x0009:"OBJST", 0x1013:"COMPILE2ST",
               0x1101:"OBJZ", 0x1116:"COMPILE2Z", 0x113c:"COMPILE3",
               0x0402:"ALIGN", 0x0006:"END", 0x113d:"ENV", 0x114c:"BUILD"}


def obs_pascal_shape(payload, fixed):
    # Bound the independently documented length-prefixed metadata field.
    # No string contents, version, path, flag values or hashes are emitted.
    if len(payload) <= fixed:
        return "BOUNDS", "OPAQUE"
    end = fixed+1+payload[fixed]
    if end > len(payload):
        return "BOUNDS", "OPAQUE"
    value, tail = payload[fixed+1:end], payload[end:]
    text = ("EMPTY" if not value else "HOST" if value == HOST else
            "ASCII" if all(32 <= b <= 126 for b in value) else "OTHER")
    shape = ("EXACT" if not tail else "ZEROPAD" if len(tail) <= 3 and not any(tail)
             else "TAIL")
    return shape, text


def obs_cv_legacy(raw):
    # Microsoft's cvdump reads C7/C11 .debug$S as direct records; C13 is a
    # different grammar. Exact 62-byte raw extent selected by prior rows.
    need(len(raw) == 62)
    signature = u32(raw, 0)
    sig = {1:"C7", 2:"C11"}.get(signature, "OTHER")
    if sig == "OTHER":
        return sig, "unparsed", "-"
    records, pos = [], 4
    while pos < len(raw):
        if len(records) >= 16:
            return sig, "cap", "-"
        if pos+4 > len(raw):
            return sig, "invalid", "-"
        length, typ = unpack("<HH", raw, pos)
        after = pos+2+length
        if not 2 <= length <= 58 or after > len(raw):
            return sig, "invalid", "-"
        kind = OBS_CV_KIND.get(typ, "OTHER")
        shape, text = "OPAQUE", "OPAQUE"
        # These three legacy formats have documented Pascal-name offsets.
        if typ in (0x0001,0x0009,0x1013):
            payload = take(raw, pos+4, length-2)
            shape, text = obs_pascal_shape(payload, 18 if typ == 0x1013 else 4)
        elif typ == 0x0006:
            shape = "EXACT" if length == 2 else "TAIL"
        records.append(":".join((kind, str(length), shape, text)))
        pos = after
    if pos != len(raw) or not records:
        return sig, "invalid", "-"
    return sig, "exact", ";".join(records)


def obs_sem_role(data, label):
    # Re-observe fields only from the same already bounded full role byte body.
    need(20 <= len(data) <= 65536)
    machine, count, _, ptr, count_syms, optional, _ = unpack("<HHIIIHH", data, 0)
    head_end, end_syms = 20+40*count, ptr+18*count_syms
    need(machine == 0x8664 and optional == 0 and 1 <= count <= 4 and
         1 <= count_syms <= 16 and head_end <= ptr and end_syms+4 <= len(data))
    strsize = u32(data, end_syms)
    need(4 <= strsize <= 2048 and end_syms+strsize == len(data))
    strings = take(data, end_syms, strsize)
    sec, ranges, outside, lines = {}, [(0,head_end),(ptr,len(data))], False, False
    for i in range(count):
        h = take(data, 20+40*i, 40)
        name = obs_name(h[:8])
        need(name in OBS_SECTION and name not in sec)
        vs, va, size, raw, rel, line, nr, nl, flags = unpack("<IIIIIIHHI", h, 8)
        sec[name] = (size,raw,rel,nr,flags)
        lines = lines or bool(line or nl or vs or va)
        if size:
            if not head_end <= raw <= raw+size <= ptr:
                outside = True
            else:
                ranges.append((raw,raw+size))
        elif raw:
            outside = True
        # Only actual nonzero extent is added for this observation. The
        # unchanged strict validator still rejects any zero-count marker.
        if nr:
            if not head_end <= rel <= rel+10*nr <= ptr:
                outside = True
            else:
                ranges.append((rel,rel+10*nr))
    names = {}
    for i in range(count_syms):
        s = take(data, ptr+18*i, 18)
        name = obs_symbol_name(s[:8], strings)
        value, index, typ, storage, aux = unpack("<IhHBB", s, 8)
        need(name is not None and name not in names and aux == 0 and typ == 0)
        names[name] = (value,index,storage)
    need(b"@comp.id" in names and names[b"@comp.id"][1:] == (-1,3) and
         names[b"@comp.id"][0] != 0)
    comp = names[b"@comp.id"][0]
    need(b".debug$S" in sec)
    size, raw, rel, nr, flags = sec[b".debug$S"]
    need(size == 62 and head_end <= raw <= raw+size <= ptr and rel == nr == 0 and
         flags == 0x42100040)
    debug = take(data, raw, size)
    sig, frame, records = obs_cv_legacy(debug)
    previous, nonzero, overlap = 0, False, False
    if not outside:
        for lo, hi in sorted(ranges):
            if not previous <= lo <= hi <= len(data):
                overlap = True
                break
            nonzero = nonzero or any(take(data, previous, lo-previous))
            previous = hi
    interval = ("lines" if lines else "outside" if outside else "overlap" if overlap else
                "outside" if previous != len(data) else "nonzero" if nonzero else "zero")
    marker = "NA"
    if label == "descriptor":
        size, raw, rel, nr, _ = sec[b".idata$6"]
        need(nr == 0)
        if rel == 0:
            marker = "zero"
        elif not head_end <= rel <= ptr:
            marker = "outside"
        elif rel == raw+size and rel == ptr:
            marker = "both"
        elif rel == raw+size:
            marker = "raw-end"
        elif rel == ptr:
            marker = "symbol-start"
        elif any(lo < rel < hi for lo,hi in ranges):
            marker = "interior"
        elif any(rel in (lo,hi) for lo,hi in ranges):
            marker = "other-boundary"
        else:
            marker = "gap"
    return (sig,frame,records,interval,marker,debug,comp,names,sec)


def obs_semantic_support(core, idx1, detail):
    # All three exact previous finite observations must genuinely recur
    # before this extra projection; any difference leaves only old refusal.
    if detail != OBS_SEM_EXPECTED:
        return ()
    by_offset = {off:body for off,_,body in core}
    roles = []
    for role,label in OBS_ROLE:
        off = idx1[role]
        body = by_offset[off]
        need(frozenset(n for n,v in idx1.items() if v == off) == {role} and
             len(body) >= 4 and take(body,0,4) != b"\x00\x00\xff\xff")
        roles.append(obs_sem_role(body,label))
    need(len(roles) == 3)
    qclasses = []
    for name, owner, expected_idx in ((b".idata$2",0,2),(b".idata$4",2,0),(b".idata$5",2,0)):
        value,index,storage = roles[0][7][name]
        need(index == expected_idx and storage == 104 and value != 0)
        flags = roles[owner][8][name][4]
        base = flags & ~0x00f00000
        need(base == 0xc0000040)
        qclasses.append("RW" if value == 0xc0000040 else
                        "FULL" if value == flags else "OTHER")
    lines = []
    for i,(_, label) in enumerate(OBS_ROLE):
        sig,frame,records,interval,marker = roles[i][:5]
        q = ",".join(qclasses) if i == 0 else "-"
        lines.append("|".join(("ABI8_SUPPORT_SEM_V1",label,sig,frame,records,interval,marker,q)))
    ds_equal = all(x[5] == roles[0][5] for x in roles)
    co_equal = all(x[6] == roles[0][6] for x in roles)
    lines.append("ABI8_SUPPORT_EQUAL_V1|" + ("same" if ds_equal else "different") +
                 "|" + ("same" if co_equal else "different"))
    return tuple(lines)


def import_support(data, expected):
    # Precisely the standard non-executable descriptor/null descriptor/null
    # thunk pseudo-objects. Unknown long-object layouts stay nonpassing.
    global _descriptor_header_detail
    prefix = {DESCRIPTOR: "support-descriptor", NULL_DESCRIPTOR: "support-null-descriptor",
              NULL_THUNK: "support-null-thunk"}[expected]
    diagnostic(prefix + "-header")
    # This exact support role has already passed the prior archive index and
    # owner checks; the original bounded unpack and closed acceptance follow.
    if expected == DESCRIPTOR:
        _descriptor_header_detail = "short" if len(data) < 20 else None
    machine, count, _, ptr, count_syms, optional, _ = unpack("<HHIIIHH", data, 0)
    if expected == DESCRIPTOR:
        _descriptor_header_detail = descriptor_header_projection(
            len(data), machine, count, ptr, count_syms, optional)
    need(machine == 0x8664 and 1 <= count <= 2 and optional == 0 and
         1 <= count_syms <= 32)
    diagnostic(prefix + "-layout")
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
        diagnostic(prefix + "-sections")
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
    diagnostic(prefix + "-content")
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
    diagnostic(prefix + "-ranges")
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
        diagnostic(prefix + "-symbols")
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
            diagnostic(prefix + "-aux")
            need(storage == 3 and section > 0 and name == order[section-1] and i+1 < count_syms)
            sec_length, nr, lines = unpack("<IHH", data, ptr+18*(i+1))
            need(sec_length == len(sections[name][0]) and nr == sections[name][2] and lines == 0)
        i += 1+aux
    diagnostic(prefix + "-symbol-set")
    need(i == count_syms and defined_external == {expected})
    if expected == DESCRIPTOR:
        diagnostic(prefix + "-relocation")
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
    diagnostic("args")
    need(sys.flags.optimize == 0 and len(sys.argv) == 3 and sys.argv[1] == "library")
    diagnostic("root")
    root = Path(sys.argv[2])
    need(root.is_absolute() and root == root.resolve(strict=True))
    lib = checked_file(root/"diagnostic-hub-napi8-import.lib")
    import_archive(lib)
    diagnostic("success-marker")
    print("ABI8_IMPORT_COFF_OK " + hashlib.sha256(lib).hexdigest())


# Finite fixed emission. An unexpected internal phase remains opaque.
DIAGNOSTIC_PHASES = frozenset((
    "file-named",
    "file-open",
    "file-fd",
    "file-read",
    "file-recheck",
    "ar-magic",
    "ar-header",
    "ar-extent",
    "ar-padding",
    "ar-count",
    "ar-linkers",
    "ar-longnames",
    "ar-core",
    "idx-first-count",
    "idx-first-offsets",
    "idx-first-names",
    "idx-second-count",
    "idx-second-slots",
    "idx-second-count-symbols",
    "idx-second-names",
    "idx-consistency",
    "idx-closed-symbols",
    "ar-role",
    "short-header",
    "short-extent",
    "short-names",
    "short-owner",
    "ar-role-set",
    "support-descriptor-header",
    "support-null-descriptor-header",
    "support-null-thunk-header",
    "support-descriptor-layout",
    "support-null-descriptor-layout",
    "support-null-thunk-layout",
    "support-descriptor-sections",
    "support-null-descriptor-sections",
    "support-null-thunk-sections",
    "support-descriptor-content",
    "support-null-descriptor-content",
    "support-null-thunk-content",
    "support-descriptor-ranges",
    "support-null-descriptor-ranges",
    "support-null-thunk-ranges",
    "support-descriptor-symbols",
    "support-null-descriptor-symbols",
    "support-null-thunk-symbols",
    "support-descriptor-aux",
    "support-null-descriptor-aux",
    "support-null-thunk-aux",
    "support-descriptor-symbol-set",
    "support-null-descriptor-symbol-set",
    "support-null-thunk-symbol-set",
    "support-descriptor-relocation",
    "args",
    "root",
    "success-marker",
    "unknown",
))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        selected = _phase if _phase in DIAGNOSTIC_PHASES else "unknown"
        marker = "ABI8_STRUCTURE_REFUSED phase=" + selected
        if selected == "support-descriptor-header" and _descriptor_header_detail is not None:
            marker += " detail=" + _descriptor_header_detail
        print(marker)
        if (selected == "support-descriptor-header" and
            _descriptor_header_detail ==
            "complete machine=amd64 sections=3 optional=0 symbols=8 headers=fit table=fit"):
            for line in _support_detail_lines:
                print(line)
            for line in _support_semantic_lines:
                print(line)
        sys.exit(1)
