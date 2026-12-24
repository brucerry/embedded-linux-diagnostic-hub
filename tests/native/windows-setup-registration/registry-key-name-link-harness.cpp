// Isolated stock link-only fixture; never execute the output image.
// This one retained data relocation forces resolution of the fixed
// observer function without querying a key, constructing a registry
// handle, or invoking the observer. No product/effect code is linked.
#include "../../../native/windows-setup-registration/registry-key-name-observer.h"

namespace {
using Observer = decltype(&diagnostic_hub::windows_registration::observe_fixed_held_registry_name);
Observer volatile retained_observer =
    &diagnostic_hub::windows_registration::observe_fixed_held_registry_name;
}
int wmain() {
    return retained_observer == nullptr ? 1 : 0;
}
