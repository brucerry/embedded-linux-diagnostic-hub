// Build/link-only diagnostic. Never load or execute this module in the workflow.
// No original SetupWorker/guardian/installer/registry authority.
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <delayimp.h>
#include "node_api.h"
#if !defined(_WIN32) || !defined(_M_X64) || !defined(BUILDING_NODE_EXTENSION)
#error Unsupported importer probe target
#endif
#if !defined(NAPI_VERSION) || NAPI_VERSION != 8 || defined(NAPI_EXPERIMENTAL)
#error Unsupported Node-API selection
#endif

// The exported registration function exists only to retain the two named
// delay-import contracts in the linked PE. It is NOT admitted for execution.
// A future actual runtime test must independently prove loaded host/IAT custody.
NAPI_MODULE_INIT() {
    if (__HrLoadAllImportsForDll("NODE.EXE") != S_OK)
        return nullptr;
    uint32_t version = 0;
    if (napi_get_version(env, &version) != napi_ok || version < 8)
        return nullptr;
    constexpr napi_type_tag tag{0x7165b7c4a3d29801ULL, 0x84fd103e9b7a6c52ULL};
    bool tagged = false;
    if (napi_check_object_type_tag(env, exports, &tag, &tagged) != napi_ok || tagged)
        return nullptr;
    return exports;
}
