#ifndef DIAGNOSTIC_HUB_WINDOWS_PUBLIC_REGISTRATION_CONTRACT_H
#define DIAGNOSTIC_HUB_WINDOWS_PUBLIC_REGISTRATION_CONTRACT_H

// Dormant source-only contract. This is NOT the sealed intent decoder or
// physical/account/receipt admission. No Win32 call is reachable here.
// Field order follows the independently reviewed registration-intent codec.
#include <array>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>

namespace diagnostic_hub::windows_registration {

inline constexpr std::array<std::wstring_view, 8> kPublicNames{
    L"DisplayIcon", L"DisplayName", L"DisplayVersion", L"InstallLocation",
    L"NoModify", L"NoRepair", L"Publisher", L"UninstallString"
};
inline constexpr std::size_t kMaxPublicValueUnits = 4096;
inline constexpr std::size_t kMaxPublicNameUnits = 64;
inline constexpr std::uint64_t kMaxSafeInteger = 9007199254740991ULL;

enum class PublicAction { fresh, repair, remove, inverse };

struct PublicImage {
    std::array<std::wstring, 8> values;
};
inline bool operator==(const PublicImage& a, const PublicImage& b) {
    return a.values == b.values;
}
inline bool operator!=(const PublicImage& a, const PublicImage& b) {
    return !(a == b);
}

// A decoded projection, NOT evidence that an operation is authorized.
// The native admission seam must bind exact sealed codec bytes/digest,
// SID, root and payload physical identities, current head/receipt history,
// and a fresh operation before constructing a private admitted capability.
struct PublicPlan {
    PublicAction action;
    std::wstring installation;
    std::wstring root;
    std::optional<PublicImage> pre;
    std::optional<PublicImage> post;
};

constexpr bool ascii_digit(wchar_t c) { return c >= L'0' && c <= L'9'; }
constexpr bool ascii_lower_hex(wchar_t c) {
    return ascii_digit(c) || (c >= L'a' && c <= L'f');
}
constexpr bool ascii_letter(wchar_t c) {
    return (c >= L'A' && c <= L'Z') || (c >= L'a' && c <= L'z');
}
constexpr bool uuid_v4(std::wstring_view s) {
    if (s.size() != 36 || s[14] != L'4' ||
        (s[19] != L'8' && s[19] != L'9' &&
         s[19] != L'a' && s[19] != L'b')) return false;
    for (std::size_t i = 0; i < s.size(); ++i) {
        const bool dash = i == 8 || i == 13 || i == 18 || i == 23;
        if (dash ? s[i] != L'-' : !ascii_lower_hex(s[i])) return false;
    }
    return true;
}
constexpr bool utf16_text(std::wstring_view s, std::size_t bound) {
    if (s.empty() || s.size() > bound) return false;
    for (std::size_t i = 0; i < s.size(); ++i) {
        const auto c = static_cast<std::uint32_t>(s[i]);
        if (c < 0x20 || c == 0x7f || c > 0xffff) return false;
        if (c >= 0xd800 && c <= 0xdbff) {
            if (++i >= s.size()) return false;
            const auto low = static_cast<std::uint32_t>(s[i]);
            if (low < 0xdc00 || low > 0xdfff) return false;
        } else if (c >= 0xdc00 && c <= 0xdfff) return false;
    }
    return true;
}
constexpr bool lexical_root(std::wstring_view r) {
    // Conservative lexical match only. Physical canonical path, NT identity,
    // no DOS short names/reparse/alias, and ordinary owner are external fences.
    if (!utf16_text(r, 240) || r.size() < 4 || !ascii_letter(r[0]) ||
        r[1] != L':' || r[2] != L'\\') return false;
    std::size_t start = 3;
    for (std::size_t i = start; i <= r.size(); ++i) {
        if (i != r.size() && r[i] != L'\\') {
            switch (r[i]) {
                case L'<': case L'>': case L':': case L'"':
                case L'/': case L'|': case L'?': case L'*': return false;
                default: break;
            }
            continue;
        }
        if (i == start || r[i - 1] == L'.' || r[i - 1] == L' ') return false;
        start = i + 1;
    }
    return true;
}
constexpr bool canonical_numeric(std::wstring_view s, bool bounded) {
    if (s.empty() || (s.size() > 1 && s[0] == L'0')) return false;
    std::uint64_t value = 0;
    for (wchar_t c : s) {
        if (!ascii_digit(c)) return false;
        if (bounded) {
            const auto digit = static_cast<unsigned>(c - L'0');
            if (value > (kMaxSafeInteger - digit) / 10) return false;
            value = value * 10 + digit;
        }
    }
    return true;
}
constexpr bool version_text(std::wstring_view version) {
    // Narrow canonical semver text check, including the intended private
    // prerelease. Actual selected manifest/version and source provenance
    // are still independently required; this never authorizes a version.
    if (!utf16_text(version, 128)) return false;
    const auto prerelease = version.find(L'-');
    const auto base = version.substr(0, prerelease);
    std::size_t begin = 0;
    unsigned components = 0;
    for (std::size_t i = 0; i <= base.size(); ++i) {
        if (i != base.size() && base[i] != L'.') continue;
        if (++components > 3 || !canonical_numeric(base.substr(begin, i - begin), true)) return false;
        begin = i + 1;
    }
    if (components != 3) return false;
    if (prerelease == std::wstring_view::npos) return true;
    const auto ids = version.substr(prerelease + 1);
    begin = 0;
    for (std::size_t i = 0; i <= ids.size(); ++i) {
        if (i != ids.size() && ids[i] != L'.') {
            if (!ascii_digit(ids[i]) && !ascii_letter(ids[i]) && ids[i] != L'-') return false;
            continue;
        }
        if (i == begin) return false;
        auto id = ids.substr(begin, i - begin);
        bool digits = true;
        for (wchar_t c : id) if (!ascii_digit(c)) digits = false;
        if (digits && !canonical_numeric(id, false)) return false;
        begin = i + 1;
    }
    return true;
}

inline std::optional<std::wstring> public_child_name(std::wstring_view installation) {
    if (!uuid_v4(installation)) return std::nullopt;
    std::wstring result = L"DiagnosticHub-";
    result.append(installation);
    return result;
}

inline std::optional<PublicImage> derive_public_image(
    std::wstring_view root_view, std::wstring_view id, std::wstring_view version_view) {
    if (!lexical_root(root_view) || !uuid_v4(id) || !version_text(version_view)) return std::nullopt;
    const std::wstring root(root_view), version(version_view), short_id(id.substr(0, 8));
    PublicImage image{{
        root + L"\\Diagnostic Hub.exe",
        L"Diagnostic Hub " + version + L" (" + short_id + L")",
        version,
        root,
        L"1",
        L"1",
        L"Diagnostic Hub contributors",
        L"\"" + root + L"\\Uninstall Diagnostic Hub.exe\" /ROOT=\"" + root + L"\""
    }};
    for (const auto& value : image.values)
        if (!utf16_text(value, kMaxPublicValueUnits)) return std::nullopt;
    return image;
}
inline bool matches_derived(const PublicImage& image,
                            std::wstring_view root, std::wstring_view installation) {
    // Native future admission must additionally tie version to selected
    // source/manifest or independently admitted immutable prior receipt.
    const auto derived = derive_public_image(root, installation, image.values[2]);
    return derived && *derived == image;
}
inline bool exact_public_projection(const PublicPlan& p) {
    if (!lexical_root(p.root) || !uuid_v4(p.installation) ||
        (p.pre && !matches_derived(*p.pre, p.root, p.installation)) ||
        (p.post && !matches_derived(*p.post, p.root, p.installation))) return false;
    switch (p.action) {
        case PublicAction::fresh: return !p.pre && p.post.has_value();
        case PublicAction::repair: return p.pre.has_value() && p.post.has_value();
        case PublicAction::remove: return p.pre.has_value() && !p.post;
        // Actual inverse requires independent exact current receipt + its
        // authorized prior snapshot; the shape below does not prove that.
        case PublicAction::inverse: return p.pre.has_value() || p.post.has_value();
    }
    return false;
}

static_assert(uuid_v4(L"12345678-1234-4123-8123-123456789abc"));
static_assert(!uuid_v4(L"12345678-1234-5123-8123-123456789abc"));
static_assert(!uuid_v4(L"12345678-1234-4123-7123-123456789abc"));
static_assert(lexical_root(L"C:\\Users\\Example\\Hub"));
static_assert(!lexical_root(L"C:\\Users\\Example\\..\\Hub"));
static_assert(!lexical_root(L"C:\\Users\\Example\\Hub\\"));
static_assert(version_text(L"0.6.0"));
static_assert(version_text(L"0.6.0-qualification.1"));
static_assert(!version_text(L"0.6.0-qualification.01"));
static_assert(!version_text(L"0.6.0+metadata"));

} // namespace diagnostic_hub::windows_registration
#endif
