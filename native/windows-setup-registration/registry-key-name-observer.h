#ifndef DIAGNOSTIC_HUB_WINDOWS_REGISTRY_KEY_NAME_OBSERVER_H
#define DIAGNOSTIC_HUB_WINDOWS_REGISTRY_KEY_NAME_OBSERVER_H

// Dormant read-only same-held handle name observation. No acquisition,
// registry effect, arbitrary path, caller/IPC/loader, or ownership assertion.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#endif
#include <windows.h>
#include <string_view>

namespace diagnostic_hub::windows_registration {

// Exact closed path repertoire for the selected current user. No relative
// path strings, alternate hive, another view or caller-supplied key name.
enum class RegistryNameSlot {
    account_root,
    software,
    microsoft,
    windows,
    current_version,
    uninstall_parent,
    public_record,
    private_prefix,
    private_scope,
    private_installation,
    private_receipt
};

struct FixedRegistryNameSelection {
    RegistryNameSlot slot;
    std::wstring_view account;
    std::wstring_view installation;
    std::wstring_view operation;
};

enum class RegistryNameObservation { matched, other_name, refused };

[[nodiscard]] RegistryNameObservation observe_fixed_held_registry_name(
    HKEY held, const FixedRegistryNameSelection& selected);

struct RegistryNamePairObservation {
    RegistryNameObservation ordinary;
    RegistryNameObservation transacted;
};

// Two separately retained existing key handles can be observed. Even two
// matching names do NOT establish same kernel object, non-link ancestry,
// transaction association, namespace immutability or authority to mutate.
// This helper must NEVER be used as an object identity/closure shortcut.
[[nodiscard]] RegistryNamePairObservation observe_fixed_held_registry_pair(
    HKEY ordinary, HKEY transacted, const FixedRegistryNameSelection& selected);

} // namespace diagnostic_hub::windows_registration
#endif
