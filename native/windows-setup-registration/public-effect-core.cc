// Dormant Windows product public-child effect slice. No main, export,
// registration, transaction creation/commit, or admission constructor call.
// This file does NOT implement private receipt/head or sealed codec parity.
// All functions remain internal until a separately reviewed admission/owner
// integration. Do not call it on a real registry key or qualify from compile.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <ktmw32.h>
#include <array>
#include <optional>
#include <initializer_list>
#include <utility>
#include <string>
#include <string_view>
#include "public-record-contract.h"

namespace diagnostic_hub::windows_registration {
namespace {

static_assert(sizeof(wchar_t) == 2, "Win32 registry UTF-16 unit");
constexpr REGSAM kView = KEY_WOW64_64KEY;
constexpr REGSAM kRead = KEY_QUERY_VALUE | KEY_ENUMERATE_SUB_KEYS | kView;
constexpr REGSAM kLeafWrite = kRead | KEY_SET_VALUE;
constexpr REGSAM kParentAccess = kRead | KEY_CREATE_SUB_KEY;
constexpr DWORD kValueBytes =
    static_cast<DWORD>((kMaxPublicValueUnits + 1) * sizeof(wchar_t));

enum class PublicStep {
    not_issued,
    public_effect_checked, // NOT complete transaction or evidence.
    abort_required,
    conflict_abort_required,
    uncertain
};
enum class ReadResult { exact, refused, conflict };

bool predefined_key(HKEY h) {
    return h == HKEY_CLASSES_ROOT || h == HKEY_CURRENT_USER ||
        h == HKEY_LOCAL_MACHINE || h == HKEY_USERS ||
        h == HKEY_CURRENT_CONFIG || h == HKEY_PERFORMANCE_DATA;
}

ReadResult class_read(LSTATUS rc) {
    return rc == ERROR_TRANSACTIONAL_CONFLICT ? ReadResult::conflict : ReadResult::refused;
}
PublicStep class_failure(LSTATUS rc) {
    return rc == ERROR_TRANSACTIONAL_CONFLICT ?
        PublicStep::conflict_abort_required : PublicStep::abort_required;
}
PublicStep class_failure(ReadResult rc) {
    return rc == ReadResult::conflict ?
        PublicStep::conflict_abort_required : PublicStep::abort_required;
}

// No ordinary observations of enlisted keys. Only called on a transacted
// child/parent, or on a child newly created in the same active transaction.
// The independent ordinary witness has a separate implementation.
ReadResult transacted_not_link(HKEY key) {
    if (!key) return ReadResult::refused;
    DWORD type = 0, size = 0;
    const auto rc = RegQueryValueExW(key, L"SymbolicLinkValue", nullptr, &type, nullptr, &size);
    if (rc == ERROR_FILE_NOT_FOUND) return ReadResult::exact;
    return class_read(rc);
}
ReadResult compare_public(HKEY key, const PublicImage& expected) {
    const auto no_link = transacted_not_link(key);
    if (no_link != ReadResult::exact) return no_link;
    DWORD children = 0, values = 0, max_name = 0, max_data = 0;
    FILETIME first{}, last{};
    auto rc = RegQueryInfoKeyW(key, nullptr, nullptr, nullptr, &children, nullptr, nullptr,
                               &values, &max_name, &max_data, nullptr, &first);
    if (rc != ERROR_SUCCESS) return class_read(rc);
    if (children != 0 || values != kPublicNames.size() ||
        max_name > kMaxPublicNameUnits || max_data > kValueBytes)
        return ReadResult::refused;
    std::array<bool, kPublicNames.size()> seen{};
    for (DWORD i = 0; i < values; ++i) {
        std::array<wchar_t, kMaxPublicNameUnits + 1> name{};
        std::array<wchar_t, kMaxPublicValueUnits + 1> data{};
        DWORD name_units = static_cast<DWORD>(name.size()),
              bytes = static_cast<DWORD>(data.size() * sizeof(wchar_t)), type = 0;
        rc = RegEnumValueW(key, i, name.data(), &name_units, nullptr, &type,
                           reinterpret_cast<BYTE*>(data.data()), &bytes);
        if (rc != ERROR_SUCCESS) return class_read(rc);
        if (name_units == 0 || name_units >= name.size() ||
            type != REG_SZ || bytes < sizeof(wchar_t) || bytes > kValueBytes ||
            bytes % sizeof(wchar_t) != 0) return ReadResult::refused;
        const auto units = static_cast<std::size_t>(bytes / sizeof(wchar_t));
        if (data[units - 1] != L'\0') return ReadResult::refused;
        const std::wstring_view actual(data.data(), units - 1);
        if (!utf16_text(actual, kMaxPublicValueUnits)) return ReadResult::refused;
        const std::wstring_view value_name(name.data(), name_units);
        std::size_t j = 0;
        for (; j < kPublicNames.size() && kPublicNames[j] != value_name; ++j) {}
        if (j == kPublicNames.size() || seen[j] ||
            actual != std::wstring_view(expected.values[j])) return ReadResult::refused;
        seen[j] = true;
    }
    DWORD after_children = 0, after_values = 0;
    rc = RegQueryInfoKeyW(key, nullptr, nullptr, nullptr, &after_children, nullptr, nullptr,
                           &after_values, nullptr, nullptr, nullptr, &last);
    if (rc != ERROR_SUCCESS) return class_read(rc);
    if (after_children != 0 || after_values != kPublicNames.size() ||
        CompareFileTime(&first, &last) != 0) return ReadResult::refused;
    for (bool found : seen) if (!found) return ReadResult::refused;
    return transacted_not_link(key);
}

LSTATUS write_exact_public_only(HKEY key, const PublicImage& image) {
    // Always the eight expected REG_SZ rows; no extra/default/unknown name,
    // recursive removal, parent value or arbitrary registry path. The
    // complete preimage has already been checked by this transaction.
    for (std::size_t i = 0; i < image.values.size(); ++i) {
        const auto& v = image.values[i];
        if (!utf16_text(v, kMaxPublicValueUnits)) return ERROR_INVALID_DATA;
        const auto rc = RegSetValueExW(
            key, kPublicNames[i].data(), 0, REG_SZ,
            reinterpret_cast<const BYTE*>(v.c_str()),
            static_cast<DWORD>((v.size() + 1) * sizeof(wchar_t)));
        if (rc != ERROR_SUCCESS) return rc;
    }
    return ERROR_SUCCESS;
}

// Future exact admission must be added in THIS reviewed source, not exposed
// via an arbitrary constructor or IPC path. Merely compiling this class
// grants no authority. The incomplete friend is intentionally undefined.
class FutureProductAdmission;
class AdmittedPublicEffect final {
    friend class FutureProductAdmission;
    AdmittedPublicEffect(PublicPlan p, HKEY ordinary_parent,
                         HKEY ordinary_target, HANDLE transaction)
        : plan_(std::move(p)), parent_(ordinary_parent), target_(ordinary_target),
          transaction_(transaction) {}
    PublicPlan plan_;
    HKEY parent_;   // real, non-predefined, nofollow held Uninstall key.
    HKEY target_;   // real, non-predefined held exact existing child or null.
    HANDLE transaction_; // independently admitted same nonpromotable live Tx.
public:
    AdmittedPublicEffect(const AdmittedPublicEffect&) = delete;
    AdmittedPublicEffect& operator=(const AdmittedPublicEffect&) = delete;
    const PublicPlan& plan() const { return plan_; }
    HKEY ordinary_parent() const { return parent_; }
    HKEY ordinary_target() const { return target_; }
    HANDLE transaction() const { return transaction_; }
};

// Immediate returned handle custody. No destructor silently closes uncertain
// state. Outer transaction owner retains this ledger on unknown. It cannot
// infer aborted/committed from a PublicStep. Ordinary borrowed anchors and
// transaction handle never released by this slice.
struct EnlistedPublicKeys {
    HKEY parent = nullptr, existing = nullptr, created = nullptr;
    HKEY before_absence = nullptr, after_absence = nullptr;
    bool used = false, uncertain = false;
    EnlistedPublicKeys() = default;
    EnlistedPublicKeys(const EnlistedPublicKeys&) = delete;
    EnlistedPublicKeys& operator=(const EnlistedPublicKeys&) = delete;

    bool empty() const {
        return !parent && !existing && !created && !before_absence && !after_absence;
    }
    bool record(HKEY& slot, HKEY raw, const AdmittedPublicEffect& a) {
        if (slot != nullptr) {
            uncertain = true;
            return false;
        }
        if (!raw) return true; // caller still checks syscall status/disposition.
        if (predefined_key(raw) || reinterpret_cast<HANDLE>(raw) == a.transaction() ||
            raw == a.ordinary_parent() || raw == a.ordinary_target() ||
            raw == parent || raw == existing || raw == created ||
            raw == before_absence || raw == after_absence) {
            // Alias of already retained borrowed/owned handle: never duplicate
            // or close it as a second owned acquisition.
            uncertain = true;
            return false;
        }
        slot = raw; // retain immediately, even before status/shape validation.
        return true;
    }
    [[maybe_unused]] bool close_enlisted_only() {
        // On any earlier unknown, preserve instead of assuming closure.
        // The outer owner calls explicit closure only on exact known state.
        if (uncertain) return false;
        for (HKEY* h : {&after_absence, &before_absence, &created, &existing, &parent}) {
            if (*h && RegCloseKey(*h) != ERROR_SUCCESS) {
                uncertain = true;
                return false;
            }
            *h = nullptr;
        }
        return true;
    }
};

struct OpenResult {
    bool known;
    LSTATUS status;
};

OpenResult reopen_held_transacted(EnlistedPublicKeys& k, HKEY& slot,
                                  HKEY borrowed, REGSAM access,
                                  const AdmittedPublicEffect& a) {
    if (slot || !borrowed || predefined_key(borrowed) || k.uncertain) {
        k.uncertain = true;
        return {false, ERROR_INVALID_HANDLE};
    }
    HKEY raw = nullptr;
    const auto rc = RegOpenKeyTransactedW(borrowed, L"", 0, access, &raw,
                                          a.transaction(), nullptr);
    if (!k.record(slot, raw, a) ||
        (rc == ERROR_SUCCESS ? !slot : slot != nullptr)) {
        k.uncertain = true;
        return {false, rc};
    }
    return {true, rc};
}

enum class AbsentResult { absent, found, conflict, refused, uncertain };

AbsentResult transacted_named_absence(EnlistedPublicKeys& k, HKEY& slot,
                                       const std::wstring& child,
                                       const AdmittedPublicEffect& a) {
    if (slot || !k.parent || k.uncertain) {
        k.uncertain = true;
        return AbsentResult::uncertain;
    }
    HKEY raw = nullptr;
    const auto rc = RegOpenKeyTransactedW(k.parent, child.c_str(), 0, kRead,
                                          &raw, a.transaction(), nullptr);
    if (!k.record(slot, raw, a) ||
        (rc == ERROR_SUCCESS ? !slot : slot != nullptr)) {
        k.uncertain = true;
        return AbsentResult::uncertain;
    }
    // Only the exact named missing result under the held transacted parent.
    // A present key is retained and refused; do not read a foreign candidate.
    // Actual fresh-name link/replace races and named-delete identity are not
    // qualified by the prior synthetic distinct-key proof.
    if (rc == ERROR_FILE_NOT_FOUND) return AbsentResult::absent;
    if (rc == ERROR_SUCCESS) return AbsentResult::found;
    if (rc == ERROR_TRANSACTIONAL_CONFLICT) return AbsentResult::conflict;
    return AbsentResult::refused;
}

PublicStep classify_absence(AbsentResult r) {
    if (r == AbsentResult::uncertain) return PublicStep::uncertain;
    if (r == AbsentResult::conflict) return PublicStep::conflict_abort_required;
    return PublicStep::abort_required;
}

OpenResult create_fixed_fresh(EnlistedPublicKeys& k, const std::wstring& child,
                               const AdmittedPublicEffect& a) {
    if (k.created || !k.parent || k.uncertain) {
        k.uncertain = true;
        return {false, ERROR_INVALID_HANDLE};
    }
    HKEY raw = nullptr;
    DWORD disposition = 0;
    const auto rc = RegCreateKeyTransactedW(
        k.parent, child.c_str(), 0, nullptr, REG_OPTION_NON_VOLATILE,
        kLeafWrite, nullptr, &raw, &disposition, a.transaction(), nullptr);
    if (!k.record(k.created, raw, a) ||
        (rc == ERROR_SUCCESS ? !k.created : k.created != nullptr)) {
        k.uncertain = true;
        return {false, rc};
    }
    if (rc == ERROR_SUCCESS && disposition != REG_CREATED_NEW_KEY)
        return {true, ERROR_ALREADY_EXISTS}; // no write to the occupied name.
    return {true, rc};
}

ReadResult compare_new_empty(HKEY child) {
    const auto link = transacted_not_link(child);
    if (link != ReadResult::exact) return link;
    DWORD subkeys = 0, values = 0;
    const auto rc = RegQueryInfoKeyW(child, nullptr, nullptr, nullptr, &subkeys,
                                     nullptr, nullptr, &values, nullptr, nullptr,
                                     nullptr, nullptr);
    if (rc != ERROR_SUCCESS) return class_read(rc);
    return subkeys == 0 && values == 0 ? ReadResult::exact : ReadResult::refused;
}

[[maybe_unused]] PublicStep apply_public_effect_once(
    const AdmittedPublicEffect& a, EnlistedPublicKeys& k) {
    // This function intentionally DOES NOT create or commit a transaction,
    // authenticate input, perform receipt/head writes, or grant ownership.
    // Exact admitted outer owner must already have exclusive pending intent,
    // fixed account/root/child anchors and matched immutable current receipt.
    if (k.used || !k.empty() || k.uncertain) {
        k.uncertain = true;
        return PublicStep::uncertain;
    }
    k.used = true;
    const auto& p = a.plan();
    const auto child = public_child_name(p.installation);
    if (!child || !exact_public_projection(p) || !a.ordinary_parent() ||
        !a.transaction() || a.transaction() == INVALID_HANDLE_VALUE ||
        (p.pre.has_value() != (a.ordinary_target() != nullptr)) ||
        predefined_key(a.ordinary_parent()) ||
        (a.ordinary_target() && predefined_key(a.ordinary_target())) ||
        a.ordinary_target() == a.ordinary_parent())
        return PublicStep::not_issued;

    // Parent itself preexists; no parent creation or parent values changed.
    // Exact verified ordinary key -> new same-key transacted handle.
    const REGSAM parent_access = p.pre ? kRead : kParentAccess;
    const auto parent = reopen_held_transacted(k, k.parent, a.ordinary_parent(),
                                               parent_access, a);
    if (!parent.known) return PublicStep::uncertain;
    if (parent.status != ERROR_SUCCESS) return class_failure(parent.status);
    const auto safe_parent = transacted_not_link(k.parent);
    if (safe_parent != ReadResult::exact) return class_failure(safe_parent);

    if (p.pre) {
        const auto opened = reopen_held_transacted(k, k.existing, a.ordinary_target(),
                                                   p.post ? kLeafWrite : kRead, a);
        if (!opened.known) return PublicStep::uncertain;
        if (opened.status != ERROR_SUCCESS) return class_failure(opened.status);
        const auto preimage = compare_public(k.existing, *p.pre);
        if (preimage != ReadResult::exact) return class_failure(preimage);

        if (p.post) {
            // Repair/update or approved prior-state inverse. Same-value repair
            // writes identical eight bytes, but distinct private generation
            // advance is separately required and not proved by this slice.
            const auto rc = write_exact_public_only(k.existing, *p.post);
            if (rc != ERROR_SUCCESS) return class_failure(rc);
            const auto readback = compare_public(k.existing, *p.post);
            return readback == ReadResult::exact ? PublicStep::public_effect_checked :
                class_failure(readback);
        }

        // Remove or already authorized inverse of creation: exact named
        // nonrecursive deletion only. Product conflict/delete/recreate and
        // last-handle absence semantics are not proved by synthetic effect.
        const auto rc = RegDeleteKeyTransactedW(
            k.parent, child->c_str(), kView, 0, a.transaction(), nullptr);
        if (rc != ERROR_SUCCESS) return class_failure(rc);
        const auto absent = transacted_named_absence(k, k.after_absence, *child, a);
        // No ERROR_KEY_DELETED/unknown shortcut. Ordinary absence can only
        // be proved after actual normal parent/writer/last-handle closure.
        return absent == AbsentResult::absent ? PublicStep::public_effect_checked :
            classify_absence(absent);
    }

    // Fresh or an independently authorized inverse of a proved tombstone.
    // No ordinary target handle means exact absent was admitted; independently
    // recheck named absence inside this transaction before creation.
    if (!p.post) return PublicStep::abort_required;
    const auto absent = transacted_named_absence(k, k.before_absence, *child, a);
    if (absent != AbsentResult::absent) return classify_absence(absent);
    const auto created = create_fixed_fresh(k, *child, a);
    if (!created.known) return PublicStep::uncertain;
    if (created.status != ERROR_SUCCESS) return class_failure(created.status);
    const auto empty = compare_new_empty(k.created);
    if (empty != ReadResult::exact) return class_failure(empty);
    const auto rc = write_exact_public_only(k.created, *p.post);
    if (rc != ERROR_SUCCESS) return class_failure(rc);
    const auto readback = compare_public(k.created, *p.post);
    return readback == ReadResult::exact ? PublicStep::public_effect_checked :
        class_failure(readback);
}

// No product registration, main, effect port or invocation. Outer product
// coordinator must close enlisted handles, perform independent receipt/head
// advance in SAME transaction, require explicit commit/outcome and retirement,
// then independent ordinary witness. Any non-exact action after opening the
// transaction requires known abort or uncertain held state; never blind retry.

} // anonymous namespace
} // namespace diagnostic_hub::windows_registration
