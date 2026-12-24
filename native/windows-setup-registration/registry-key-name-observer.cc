// Dormant observation-only translation unit. No registry key acquisition,
// mutation, deletion, transaction, process, main, export, or actual caller.
// Microsoft documents user-mode NtQueryKey in ZwQueryKey remarks:
// https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/wdm/nf-wdm-zwquerykey
// KeyNameInformation enum and byte-counted WCHAR layout:
// https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/wdm/ne-wdm-_key_information_class
// https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntddk/ns-ntddk-_key_name_information
// Separate TU prevents bringing WDK kernel-only headers into Win32 source.
// The actual SDK x64 ntdll import entry and exact loaded OS module still
// require independent link/runtime admission; no symbol/path fallback.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "registry-key-name-observer.h"
#include "private-generation-contract.h"
#include <array>
#include <cstddef>
#include <cstring>
#include <string>
#include <optional>
#include <utility>

// WDK enum order KeyBasicInformation=0, KeyNodeInformation=1,
// KeyFullInformation=2, KeyNameInformation=3; an exact 32-bit C enum ABI
// declaration only for this one documented query. NTSTATUS is signed LONG.
enum NativeKeyNameInformationClass : int { native_key_name_information = 3 };
static_assert(sizeof(void*) == 8 && sizeof(LONG) == 4 && sizeof(ULONG) == 4 &&
    sizeof(wchar_t) == 2 && sizeof(NativeKeyNameInformationClass) == 4);
extern "C" __declspec(dllimport) LONG NTAPI NtQueryKey(
    HANDLE key, NativeKeyNameInformationClass information_class,
    PVOID information, ULONG length, PULONG result_length);

namespace diagnostic_hub::windows_registration {
namespace {
inline constexpr std::size_t kNameMaxUnits = 512;
inline constexpr std::size_t kNameHeaderBytes = sizeof(ULONG);
inline constexpr std::size_t kNameBufferBytes = kNameHeaderBytes + kNameMaxUnits * sizeof(wchar_t);
static_assert(kNameBufferBytes < 65536);

bool ordinary_real_key(HKEY key) {
    if (!key || key == reinterpret_cast<HKEY>(INVALID_HANDLE_VALUE) ||
        key == HKEY_CLASSES_ROOT || key == HKEY_CURRENT_USER ||
        key == HKEY_LOCAL_MACHINE || key == HKEY_USERS ||
        key == HKEY_CURRENT_CONFIG || key == HKEY_PERFORMANCE_DATA) return false;
#ifdef HKEY_CURRENT_USER_LOCAL_SETTINGS
    if (key == HKEY_CURRENT_USER_LOCAL_SETTINGS) return false;
#endif
#ifdef HKEY_PERFORMANCE_TEXT
    if (key == HKEY_PERFORMANCE_TEXT) return false;
#endif
#ifdef HKEY_PERFORMANCE_NLSTEXT
    if (key == HKEY_PERFORMANCE_NLSTEXT) return false;
#endif
#ifdef HKEY_DYN_DATA
    if (key == HKEY_DYN_DATA) return false;
#endif
    return true;
}

std::optional<std::wstring> fixed_expected_name(const FixedRegistryNameSelection& selection) {
    if (!generation_account(selection.account)) return std::nullopt;
    const auto slot = selection.slot;
    const bool installation_needed = slot == RegistryNameSlot::public_record ||
        slot == RegistryNameSlot::private_installation || slot == RegistryNameSlot::private_receipt;
    const bool operation_needed = slot == RegistryNameSlot::private_receipt;
    if ((installation_needed ? !uuid_v4(selection.installation) : !selection.installation.empty()) ||
        (operation_needed ? (!uuid_v4(selection.operation) || selection.operation == selection.installation) :
            !selection.operation.empty())) return std::nullopt;

    std::wstring name(L"\\REGISTRY\\USER\\");
    name.append(selection.account);
    // Each explicit branch supplies complete components; no input strings
    // besides validated SID and exact UUID can enter the expected name.
    switch (slot) {
    case RegistryNameSlot::account_root: break;
    case RegistryNameSlot::software: name += L"\\Software"; break;
    case RegistryNameSlot::microsoft: name += L"\\Software\\Microsoft"; break;
    case RegistryNameSlot::windows: name += L"\\Software\\Microsoft\\Windows"; break;
    case RegistryNameSlot::current_version: name += L"\\Software\\Microsoft\\Windows\\CurrentVersion"; break;
    case RegistryNameSlot::uninstall_parent:
        name += L"\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall"; break;
    case RegistryNameSlot::public_record: {
        const auto child = public_child_name(selection.installation);
        if (!child) return std::nullopt;
        name += L"\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\";
        name += *child;
        break;
    }
    case RegistryNameSlot::private_prefix: name += L"\\Software\\DiagnosticHub"; break;
    case RegistryNameSlot::private_scope:
        name += L"\\Software\\DiagnosticHub\\";
        name.append(kPrivateScopeName);
        break;
    case RegistryNameSlot::private_installation:
        name += L"\\Software\\DiagnosticHub\\";
        name.append(kPrivateScopeName);
        name.push_back(L'\\');
        name.append(selection.installation);
        break;
    case RegistryNameSlot::private_receipt:
        name += L"\\Software\\DiagnosticHub\\";
        name.append(kPrivateScopeName);
        name.push_back(L'\\');
        name.append(selection.installation);
        name.push_back(L'\\');
        name.append(selection.operation);
        break;
    default: return std::nullopt;
    }
    return name.size() <= kNameMaxUnits ? std::optional<std::wstring>(std::move(name)) : std::nullopt;
}

// Buffer is always initialized and owned. Interpret exactly the documented
// byte count and WCHAR extent, never assume a NUL or use unaligned casts.
// More/less returned bytes, unsupported status, oversize, malformed name
// are nonpassing; no retry, truncation, prefix or fallback path.
RegistryNameObservation compare_name_buffer(
    const std::array<unsigned char,kNameBufferBytes>& buffer, ULONG returned,
    std::wstring_view expected) {
    if (returned < kNameHeaderBytes || returned > buffer.size() ||
        expected.empty() || expected.size() > kNameMaxUnits) return RegistryNameObservation::refused;
    ULONG name_bytes = 0;
    std::memcpy(&name_bytes,buffer.data(),sizeof(name_bytes));
    if (!name_bytes || name_bytes % sizeof(wchar_t) ||
        name_bytes > kNameMaxUnits * sizeof(wchar_t) ||
        static_cast<std::size_t>(returned) != kNameHeaderBytes + name_bytes)
        return RegistryNameObservation::refused;
    const auto units = static_cast<std::size_t>(name_bytes / sizeof(wchar_t));
    std::array<wchar_t,kNameMaxUnits> reported{};
    std::memcpy(reported.data(),buffer.data()+kNameHeaderBytes,name_bytes);
    const std::wstring_view actual(reported.data(),units);
    // Expected names use validated ASCII SID, literal components and UUID.
    // Refuse embedded NUL or corrupt UTF-16, compare entire name ordinal
    // ignoring registry case only. No separator folding or normalization.
    if (!utf16_text(actual,kNameMaxUnits)) return RegistryNameObservation::refused;
    if (actual.size() != expected.size()) return RegistryNameObservation::other_name;
    for (const auto c : actual)
        if (c < L' ' || c > L'~') return RegistryNameObservation::other_name;
    const auto comparison = CompareStringOrdinal(
        actual.data(),static_cast<int>(actual.size()),expected.data(),static_cast<int>(expected.size()),TRUE);
    if (comparison == 0) return RegistryNameObservation::refused;
    return comparison == CSTR_EQUAL ? RegistryNameObservation::matched : RegistryNameObservation::other_name;
}
RegistryNameObservation observe_expected_name(HKEY held, std::wstring_view expected) {
    alignas(ULONG) std::array<unsigned char,kNameBufferBytes> buffer{};
    ULONG returned = 0;
    // One query only, previously retained real handle, exact class.
    // STATUS_SUCCESS (0) only. SDK/library and actual ordinary AND
    // transacted behavior must be confirmed before invoking in product.
    const LONG status = NtQueryKey(reinterpret_cast<HANDLE>(held),native_key_name_information,
        buffer.data(),static_cast<ULONG>(buffer.size()),&returned);
    if (status != 0) return RegistryNameObservation::refused;
    return compare_name_buffer(buffer,returned,expected);
}
} // namespace

RegistryNameObservation observe_fixed_held_registry_name(
    HKEY held, const FixedRegistryNameSelection& selected) {
    if (!ordinary_real_key(held)) return RegistryNameObservation::refused;
    try {
        const auto expected = fixed_expected_name(selected);
        if (!expected) return RegistryNameObservation::refused;
        return observe_expected_name(held,*expected);
    } catch (...) {
        // No obtained handle belongs to this helper, and it never closes,
        // signals, retries, commits, rolls back or grants a new scope.
        return RegistryNameObservation::refused;
    }
}

RegistryNamePairObservation observe_fixed_held_registry_pair(
    HKEY ordinary, HKEY transacted, const FixedRegistryNameSelection& selected) {
    if (!ordinary_real_key(ordinary) || !ordinary_real_key(transacted) || ordinary == transacted)
        return {RegistryNameObservation::refused,RegistryNameObservation::refused};
    try {
        // One detached owned expected-name snapshot for both observations;
        // no input dependency is revisited after the first query.
        const auto expected = fixed_expected_name(selected);
        if (!expected) return {RegistryNameObservation::refused,RegistryNameObservation::refused};
        const auto first = observe_expected_name(ordinary,*expected);
        if (first != RegistryNameObservation::matched)
            return {first,RegistryNameObservation::refused};
        return {first,observe_expected_name(transacted,*expected)};
    } catch (...) {
        return {RegistryNameObservation::refused,RegistryNameObservation::refused};
    }
}

} // namespace diagnostic_hub::windows_registration
