// Dormant, separately implemented ordinary public-child witness slice.
// No writer/transaction/fixture imports, no main, no exported admission,
// no registry mutation or raw data publication. This verifies public rows
// ONLY, never a current private receipt/head, normal process custody,
// or a qualified product effect.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <array>
#include <cstring>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include "public-record-contract.h"

namespace diagnostic_hub::windows_registration {
namespace {

static_assert(sizeof(wchar_t) == 2, "Win32 registry UTF-16 unit");
constexpr REGSAM kOrdinaryAccess = KEY_QUERY_VALUE | KEY_ENUMERATE_SUB_KEYS | KEY_WOW64_64KEY;
constexpr DWORD kMaximumBytes =
    static_cast<DWORD>((kMaxPublicValueUnits + 1) * sizeof(wchar_t));

enum class WitnessPublic { exact_present, exact_absent, refused, uncertain };

bool predefined_key(HKEY h) {
    return h == HKEY_CLASSES_ROOT || h == HKEY_CURRENT_USER ||
        h == HKEY_LOCAL_MACHINE || h == HKEY_USERS ||
        h == HKEY_CURRENT_CONFIG || h == HKEY_PERFORMANCE_DATA;
}

// A future independent native ordinary witness admission (not the writer)
// must independently bind the exact selected current intent/SID/root and
// immutable receipt chain; prove writer/helper normal retirement BEFORE
// any ordinary access to an enlisted key. No current constructor call.
class FutureIndependentWitnessAdmission;
class AdmittedOrdinaryPublicWitness final {
    friend class FutureIndependentWitnessAdmission;
    AdmittedOrdinaryPublicWitness(std::wstring installation, std::wstring root,
                                  std::optional<PublicImage> expected, HKEY parent)
        : installation_(std::move(installation)), root_(std::move(root)),
          expected_(std::move(expected)), ordinary_parent_(parent) {}
    std::wstring installation_, root_;
    std::optional<PublicImage> expected_; // independent prior/post selection.
    HKEY ordinary_parent_; // exact held ordinary nofollow Uninstall key.
public:
    AdmittedOrdinaryPublicWitness(const AdmittedOrdinaryPublicWitness&) = delete;
    AdmittedOrdinaryPublicWitness& operator=(const AdmittedOrdinaryPublicWitness&) = delete;
    const std::wstring& installation() const { return installation_; }
    const std::wstring& root() const { return root_; }
    const std::optional<PublicImage>& expected() const { return expected_; }
    HKEY ordinary_parent() const { return ordinary_parent_; }
};

struct OrdinaryPublicLedger {
    HKEY child = nullptr;
    bool invoked = false, uncertain = false;
    OrdinaryPublicLedger() = default;
    OrdinaryPublicLedger(const OrdinaryPublicLedger&) = delete;
    OrdinaryPublicLedger& operator=(const OrdinaryPublicLedger&) = delete;

    [[maybe_unused]] bool close_known_child() {
        if (uncertain) return false;
        if (!child) return true;
        if (RegCloseKey(child) != ERROR_SUCCESS) {
            uncertain = true;
            return false;
        }
        child = nullptr;
        return true;
    }
};

bool exact_ordinary_nonlink(HKEY h) {
    DWORD type = 0, bytes = 0;
    return h && RegQueryValueExW(h, L"SymbolicLinkValue", nullptr,
                                   &type, nullptr, &bytes) == ERROR_FILE_NOT_FOUND;
}

// Independent of the mutation reader: enumerate the set of names first,
// then query exact named value bytes/size/type and check all shape again.
// No string coercion, no return of native values, no producer-result trust.
bool exact_ordinary_image(HKEY h, const PublicImage& image) {
    if (!exact_ordinary_nonlink(h)) return false;
    DWORD subkeys = 0, count = 0, maximum_name = 0, maximum_value = 0;
    FILETIME before{}, after{};
    if (RegQueryInfoKeyW(h, nullptr, nullptr, nullptr, &subkeys, nullptr, nullptr,
                        &count, &maximum_name, &maximum_value, nullptr, &before) != ERROR_SUCCESS ||
        subkeys != 0 || count != kPublicNames.size() ||
        maximum_name > kMaxPublicNameUnits || maximum_value > kMaximumBytes)
        return false;
    std::array<bool, kPublicNames.size()> listed{};
    for (DWORD i = 0; i < count; ++i) {
        std::array<wchar_t, kMaxPublicNameUnits + 1> name{};
        DWORD length = static_cast<DWORD>(name.size()), type = 0, bytes = 0;
        // Request only name and metadata. Raw value retrieval is a separate
        // exact fixed-name loop below, never arbitrary key contents.
        if (RegEnumValueW(h, i, name.data(), &length, nullptr, &type, nullptr, &bytes)
                != ERROR_SUCCESS ||
            length == 0 || length >= name.size() || type != REG_SZ ||
            bytes < sizeof(wchar_t) || bytes > kMaximumBytes ||
            bytes % sizeof(wchar_t) != 0) return false;
        const std::wstring_view label(name.data(), length);
        std::size_t index = 0;
        for (; index < kPublicNames.size() && label != kPublicNames[index]; ++index) {}
        if (index == kPublicNames.size() || listed[index] ||
            bytes != (image.values[index].size() + 1) * sizeof(wchar_t)) return false;
        listed[index] = true;
    }
    for (std::size_t i = 0; i < image.values.size(); ++i) {
        if (!listed[i] || !utf16_text(image.values[i], kMaxPublicValueUnits)) return false;
        std::array<wchar_t, kMaxPublicValueUnits + 1> raw{};
        DWORD actual = static_cast<DWORD>(raw.size() * sizeof(wchar_t)), type = 0;
        const auto bytes = (image.values[i].size() + 1) * sizeof(wchar_t);
        if (RegQueryValueExW(h, kPublicNames[i].data(), nullptr, &type,
                             reinterpret_cast<BYTE*>(raw.data()), &actual) != ERROR_SUCCESS ||
            type != REG_SZ || actual != bytes ||
            std::memcmp(raw.data(), image.values[i].c_str(), bytes) != 0) return false;
    }
    DWORD subkeys_after = 0, count_after = 0;
    return RegQueryInfoKeyW(h, nullptr, nullptr, nullptr, &subkeys_after, nullptr, nullptr,
                            &count_after, nullptr, nullptr, nullptr, &after) == ERROR_SUCCESS &&
        subkeys_after == 0 && count_after == kPublicNames.size() &&
        CompareFileTime(&before, &after) == 0 && exact_ordinary_nonlink(h);
}

[[maybe_unused]] WitnessPublic observe_public_once(
    const AdmittedOrdinaryPublicWitness& a, OrdinaryPublicLedger& ledger) {
    if (ledger.invoked || ledger.child || ledger.uncertain) {
        ledger.uncertain = true;
        return WitnessPublic::uncertain;
    }
    ledger.invoked = true;
    const auto child_name = public_child_name(a.installation());
    if (!child_name || !lexical_root(a.root()) || !a.ordinary_parent() ||
        predefined_key(a.ordinary_parent()) ||
        (a.expected() && !matches_derived(*a.expected(), a.root(), a.installation())) ||
        !exact_ordinary_nonlink(a.ordinary_parent())) return WitnessPublic::refused;
    HKEY raw = nullptr;
    const auto rc = RegOpenKeyExW(a.ordinary_parent(), child_name->c_str(),
                                 REG_OPTION_OPEN_LINK, kOrdinaryAccess, &raw);
    // Retain immediately, even if result status is inconsistent.
    if (raw == a.ordinary_parent() || (raw && predefined_key(raw))) {
        ledger.uncertain = true;
        return WitnessPublic::uncertain;
    }
    ledger.child = raw;
    if (rc == ERROR_SUCCESS ? !ledger.child : ledger.child != nullptr) {
        ledger.uncertain = true;
        return WitnessPublic::uncertain;
    }
    if (!a.expected())
        return rc == ERROR_FILE_NOT_FOUND ? WitnessPublic::exact_absent : WitnessPublic::refused;
    if (rc != ERROR_SUCCESS || !exact_ordinary_image(ledger.child, *a.expected()))
        return WitnessPublic::refused;
    return WitnessPublic::exact_present;
}

// A public exact result with a live child or unacknowledged closure is
// insufficient. The independent outer witness must additionally validate
// immutable receipt/head/generation and expected selected full prior or
// postimage, current same account, then acknowledge all normal closures.
// Bare public absence or matching values are NEVER an ownership result.

} // anonymous namespace
} // namespace diagnostic_hub::windows_registration
