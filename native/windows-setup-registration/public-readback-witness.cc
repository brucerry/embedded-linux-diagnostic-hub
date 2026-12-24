// Dormant, separately implemented ordinary public/private witness source.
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
#include <initializer_list>
#include "private-generation-digest.h"

namespace diagnostic_hub::windows_registration {
class FreshBeforeWitnessRole;
namespace {

static_assert(sizeof(wchar_t) == 2, "Win32 registry UTF-16 unit");
constexpr REGSAM kOrdinaryAccess = KEY_QUERY_VALUE | KEY_ENUMERATE_SUB_KEYS | KEY_WOW64_64KEY;
constexpr DWORD kMaximumBytes =
    static_cast<DWORD>((kMaxPublicValueUnits + 1) * sizeof(wchar_t));

enum class WitnessPublic { exact_present, exact_absent, refused, uncertain };

bool predefined_key(HKEY h) {
    if (h == HKEY_CLASSES_ROOT || h == HKEY_CURRENT_USER ||
        h == HKEY_LOCAL_MACHINE || h == HKEY_USERS ||
        h == HKEY_CURRENT_CONFIG || h == HKEY_PERFORMANCE_DATA) return true;
#ifdef HKEY_CURRENT_USER_LOCAL_SETTINGS
    if (h == HKEY_CURRENT_USER_LOCAL_SETTINGS) return true;
#endif
#ifdef HKEY_PERFORMANCE_TEXT
    if (h == HKEY_PERFORMANCE_TEXT) return true;
#endif
#ifdef HKEY_PERFORMANCE_NLSTEXT
    if (h == HKEY_PERFORMANCE_NLSTEXT) return true;
#endif
#ifdef HKEY_DYN_DATA
    if (h == HKEY_DYN_DATA) return true;
#endif
    return false;
}

// A future independent native ordinary witness admission (not the writer)
// must independently bind the exact selected current intent/SID/root and
// immutable receipt chain; prove writer/helper normal retirement BEFORE
// any ordinary access to an enlisted key. No current constructor call.
class FutureIndependentWitnessAdmission;
class AdmittedOrdinaryPublicWitness final {
    friend class FutureIndependentWitnessAdmission;
    friend class ::diagnostic_hub::windows_registration::FreshBeforeWitnessRole;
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

// Independent ordinary witness ownership fence, entirely separate from the
// writer's ledger. Borrowed roots/receipt anchors are held by independently
// admitted ordinary witness provider AFTER proved writer retirement.
struct OrdinaryGenerationKeys {
    std::array<HKEY,kDraftGenerationHistoryMax+8> borrowed{};
    std::size_t borrowed_count=0;
    HKEY public_child=nullptr, private_absence_child=nullptr, emergency=nullptr;
    bool bound=false, uncertain=false, closed=false;
    OrdinaryGenerationKeys() = default;
    OrdinaryGenerationKeys(const OrdinaryGenerationKeys&) = delete;
    OrdinaryGenerationKeys& operator=(const OrdinaryGenerationKeys&) = delete;
    bool has(HKEY h) const {
        for(std::size_t i=0;i<borrowed_count;++i)if(borrowed[i]==h)return true;
        return false;
    }
    bool valid(HKEY h) const {
        return h&&h!=reinterpret_cast<HKEY>(INVALID_HANDLE_VALUE)&&!predefined_key(h);
    }
    bool bind(const HKEY* anchors,std::size_t count) {
        if(bound||uncertain||closed||borrowed_count||public_child||private_absence_child||emergency||
            !anchors||!count||count>borrowed.size()) {uncertain=true;return false;}
        for(std::size_t n=0;n<count;++n){
            const auto h=anchors[n];if(!h)continue;
            if(!valid(h)||has(h)){uncertain=true;return false;}
            borrowed[borrowed_count++]=h;
        }
        if(!borrowed_count){uncertain=true;return false;}
        bound=true;return true;
    }
    bool ready() const {return bound&&!uncertain&&!closed&&!emergency;}
    bool record(HKEY& slot,HKEY raw) {
        if(!raw){if(!ready()||slot){uncertain=true;return false;}return true;}
        if(!valid(raw)||has(raw)||raw==public_child||raw==private_absence_child||raw==emergency){
            uncertain=true;return false;
        }
        if(!ready()||slot){
            if(!emergency)emergency=raw;
            uncertain=true;return false;
        }
        slot=raw;return true;
    }
    [[maybe_unused]] bool close_known_acquired_once() {
        if(!ready())return false;
        for(HKEY* h:{&public_child,&private_absence_child}){
            if(*h&&RegCloseKey(*h)!=ERROR_SUCCESS){uncertain=true;return false;}
            *h=nullptr;
        }
        closed=true;return true;
    }
    // Borrowed ordinary handles are closed only by the independent owner.
};
struct OrdinaryPublicLedger {
    OrdinaryGenerationKeys& shared;
    bool invoked = false, uncertain = false;
    explicit OrdinaryPublicLedger(OrdinaryGenerationKeys& s) : shared(s) {}
    OrdinaryPublicLedger(const OrdinaryPublicLedger&) = delete;
    OrdinaryPublicLedger& operator=(const OrdinaryPublicLedger&) = delete;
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
    if (ledger.invoked || ledger.shared.public_child || ledger.uncertain || !ledger.shared.ready()) {
        ledger.uncertain = true; ledger.shared.uncertain = true;
        return WitnessPublic::uncertain;
    }
    ledger.invoked = true;
    const auto child_name = public_child_name(a.installation());
    if (!child_name || !lexical_root(a.root()) || !a.ordinary_parent() ||
        predefined_key(a.ordinary_parent()) || !ledger.shared.has(a.ordinary_parent()) ||
        (a.expected() && !matches_derived(*a.expected(), a.root(), a.installation())) ||
        !exact_ordinary_nonlink(a.ordinary_parent())) return WitnessPublic::refused;
    HKEY raw = nullptr;
    const auto rc = RegOpenKeyExW(a.ordinary_parent(), child_name->c_str(),
                                 REG_OPTION_OPEN_LINK, kOrdinaryAccess, &raw);
    // Retain immediately, even if result status is inconsistent.
    if (!ledger.shared.record(ledger.shared.public_child,raw) ||
        (rc == ERROR_SUCCESS ? !ledger.shared.public_child : ledger.shared.public_child != nullptr)) {
        ledger.uncertain = true; ledger.shared.uncertain = true;
        return WitnessPublic::uncertain;
    }
    if (!a.expected())
        return rc == ERROR_FILE_NOT_FOUND ? WitnessPublic::exact_absent : WitnessPublic::refused;
    if (rc != ERROR_SUCCESS || !exact_ordinary_image(ledger.shared.public_child, *a.expected()))
        return WitnessPublic::refused;
    return WitnessPublic::exact_present;
}

// Same independent ordinary witness TU, not the writer's code or ledger.
#include "private-generation-witness.inc"

// No entrypoint or actual ordinary admission exists.

} // anonymous namespace
} // namespace diagnostic_hub::windows_registration
