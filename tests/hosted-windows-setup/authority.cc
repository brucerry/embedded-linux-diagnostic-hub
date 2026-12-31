// Node-API addon. Its initializer defines exports; no file/token/process/window API is called there.
// Read handles are retained, including on error, cancellation or garbage collection.
// Explicit creation is separate from observation. Neither operation admits a full
// installer lifecycle, proves loaded bytes, or grants window/termination authority.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define _WIN32_WINNT 0x0602
#include <windows.h>
#include <winsock2.h>
#include <ws2tcpip.h>
#include <iphlpapi.h>
#include <ipifcons.h>
#ifdef _MSC_VER
#pragma comment(lib, "iphlpapi.lib")
#endif
#include <bcrypt.h>
#include <node_api.h>
#include <atomic>
#include <algorithm>
#include <array>
#include <cstdint>
#include <cstring>
#include <cstddef>
#include <cwchar>
#include <utility>
#include <limits>
#include <exception>
#include <iomanip>
#include <initializer_list>
#include <memory>
#include <mutex>
#include <sstream>
#include <stdexcept>
#include <string>
#include <unordered_set>
#include <vector>
#include <tlhelp32.h>
#include <thread>
#include <chrono>
#include <set>
#include <functional>

namespace {
struct Fault { const char* code; DWORD system; };
[[noreturn]] void fail(const char* code, DWORD system = GetLastError()) { throw Fault{code, system}; }
void need(bool yes, const char* code) { if (!yes) fail(code, 0); }
void nt(NTSTATUS status, const char* code) { if (status != 0) fail(code, static_cast<DWORD>(status)); }
std::string hex(const unsigned char* p, size_t n) {
  std::ostringstream out; out << std::hex << std::setfill('0');
  for (size_t i = 0; i < n; ++i) out << std::setw(2) << static_cast<unsigned>(p[i]);
  return out.str();
}
std::string hex64(uint64_t x) { std::ostringstream out; out << std::hex << std::setfill('0') << std::setw(16) << x; return out.str(); }
uint64_t ticks(FILETIME x) { return (uint64_t(x.dwHighDateTime) << 32) | x.dwLowDateTime; }
bool eq(const std::wstring& a, const std::wstring& b) { return CompareStringOrdinal(a.c_str(), -1, b.c_str(), -1, TRUE) == CSTR_EQUAL; }
struct File { std::wstring relative; uint64_t size; std::string expected; HANDLE handle = INVALID_HANDLE_VALUE; FILE_ID_INFO id{}; std::string digest; };
struct Crypto { BCRYPT_ALG_HANDLE algorithm = nullptr; BCRYPT_HASH_HANDLE hash = nullptr; bool hashAcquired = false, providerAcquired = false, hashCloseAttempted = false, providerCloseAttempted = false; std::vector<UCHAR> object; };
struct Lease { HANDLE handle; bool acquired = false; bool closeAttempted = false, closeAcknowledged = false; DWORD closeError = 0; };
struct Window { uintptr_t handle; DWORD pid; DWORD thread; bool visible; };
struct OwnedWindow { uintptr_t handle; DWORD pid; DWORD thread; bool visible; bool minimized; };
struct SetupControl { uintptr_t handle; DWORD pid, thread; int id; const char* className; const char* label; bool visible, enabled; const char* checkState; };
constexpr size_t streamLimit = 65536;
struct StreamCapture {
  Lease* reader = nullptr; Lease* writer = nullptr;
  std::array<unsigned char, streamLimit> bytes{}; size_t used = 0;
  bool eof = false, overflow = false, readFailed = false;
};
struct Owner {
  napi_env env; std::wstring root; std::array<File, 2> files;
  // Issued only by prepareSetup; the separate type tag prevents app operations
  // from consuming a Setup capability or interpreting its package pin as app pins.
  bool setupOnly = false;
  unsigned setupCanaryMode = 0; // Test-only inert path matrix, never a Setup install.
  const char* setupLaunchPhase = "precheck";
  size_t setupControlSamples = 0, setupNextReserved = 0;
  bool setupLocationReturnedAndClosed=false;
  File setupFile;
  bool setupInstallPlan = false;
  std::wstring setupInstallRoot;
  bool setupReviewReserved = false, setupFinishReserved = false;
  bool setupReviewMessageAttempted = false, setupReviewMessageReturned = false;
  bool setupFinishMessageAttempted = false, setupFinishMessageReturned = false;
  std::array<Lease, 64> handles{}; size_t handleSlots = 0; std::vector<std::unique_ptr<Crypto>> crypto;
  // The output slot belongs to the existing owner before GetIfTable2 writes it.
  // A failure output is not authority to inspect or free that pointer.
  PMIB_IF_TABLE2 interfaceTable = nullptr;
  bool interfaceSubmitted = false, interfaceCallReturned = false, interfaceSucceeded = false;
  bool interfaceOutputUnknown = false, interfaceFreeSubmitted = false, interfaceFreeReturned = false;
  std::atomic<bool> busy{false}, cancelled{false};
  void* pendingWork = nullptr;
  bool pins = false, processObserved = false, collected = false, releaseSubmitted = false, released = false;
  std::vector<DWORD> closeErrors;
  const char* failure = nullptr; DWORD systemError = 0; std::exception_ptr primaryException; std::wstring rootGuid, volumeRoot;
  // Borrowed from the existing ancestor leases; never close these aliases twice.
  HANDLE rootParent = nullptr; FILE_ID_INFO rootParentId{}, rootId{}; std::wstring rootParentGuid;
  bool siblingProfileRequested = false, profileIdentityObserved = false;
  Lease* profileLease = nullptr; FILE_ID_INFO profileId{};
  HANDLE process = nullptr; DWORD pid = 0; uint64_t creation = 0; std::vector<Window> windows;
  // Issued with the owner, before any creation call. No cancellation/finalizer
  // may discard outputs, including non-null outputs of an unconfirmed failure.
  PROCESS_INFORMATION launched{};
  Lease* createdProcess = nullptr; Lease* createdThread = nullptr;
  bool launchReserved = false, creationAttempted = false, creationReturned = false, creationSucceeded = false;
  bool profileEmptyObserved = false, createdExitObserved = false; DWORD createdExitCode = 0;
  uint64_t createdTime = 0; std::wstring profileGuid, launchCwd;
  std::vector<wchar_t> launchCommand, launchEnvironment;
  StreamCapture standardOutput, standardError;
  Lease* stdinReader = nullptr; Lease* stdinWriter = nullptr;
  bool pipeAcquisitionUnknown = false, stdioConfigured = false;
  std::vector<std::max_align_t> attributeStorage;
  LPPROC_THREAD_ATTRIBUTE_LIST attributes = nullptr;
  std::array<HANDLE, 3> inheritedStdio{};
  bool attributeInitialized = false, attributeAcquisitionUnknown = false, attributeDeleteSubmitted = false, attributeDeleted = false;
  // A referenced TSFN owns normal event-loop liveness, not the whole host or
  // application. Never reuse its pointer after the once-only release call.
  napi_threadsafe_function hostLifetime = nullptr; napi_ref hostCapRef = nullptr;
  bool hostAcquireSubmitted = false, hostCreateAcknowledged = false, hostReferenceAcknowledged = false;
  bool hostCapRefCreated = false, hostCapRefDeleteSubmitted = false, hostCapRefDeleted = false;
  bool hostHookRegistrationSubmitted = false, hostHookRegistered = false;
  bool hostHookRemovalSubmitted = false, hostHookRemoved = false;
  std::atomic<bool> hostReleaseSubmitted{false}, hostReleaseAcknowledged{false};
  std::atomic<bool> hostFinalizerObserved{false}, hostFinalizerAcknowledged{false}, hostLifetimeUnknown{false};
  std::atomic<bool> hostHookFired{false};
  std::atomic<bool> hostEnvironmentClosing{false};
  size_t releaseClosedCount = 0, releaseTotalCount = 0;
  void check() { if (cancelled.load()) fail("CANCELLED_RETAINED", 0); }
  Lease& slot() { need(handleSlots < handles.size(), "HANDLE_SLOT_LIMIT"); return handles[handleSlots++]; }
  void note(const Fault& f) noexcept { if (!failure) { failure = f.code; systemError = f.system; } }
};
std::mutex ownersMutex;
std::unordered_set<Owner*> owners;
const napi_type_tag ownerTag{0x7d1f6914c3714d2aULL, 0x9dfac285f760821eULL};
const napi_type_tag setupOwnerTag{0xec06546cc12a4adfULL, 0xb4ffdd30516b7509ULL};
// No finalizer/teardown closes a handle or asserts retirement. Unknown handles stay owned.
bool hostLifetimeFinished(const Owner* o) {
  return !o->hostAcquireSubmitted || (o->hostFinalizerAcknowledged && o->hostCapRefDeleted && o->hostHookRemoved && !o->hostLifetimeUnknown);
}
void forgetCollected(Owner* o) noexcept {
  try { if (o->collected && hostLifetimeFinished(o) && !o->interfaceTable && !o->interfaceOutputUnknown && !(o->interfaceFreeSubmitted && !o->interfaceFreeReturned) && (o->released || (o->handleSlots == 0 && o->crypto.empty() && !o->pendingWork)) && !o->busy.load()) {
    std::lock_guard<std::mutex> lock(ownersMutex); owners.erase(o); delete o;
  } } catch (...) { /* Unknown custody is never discarded by GC. */ }
}
void finalize(napi_env, void* data, void*) noexcept { auto* o = static_cast<Owner*>(data); o->collected = true; forgetCollected(o); }
void api(napi_env, napi_status status) { if (status != napi_ok) throw Fault{"NAPI_FAILURE", 0}; }
napi_value text(napi_env e, const std::string& x) { napi_value v; api(e, napi_create_string_utf8(e, x.c_str(), x.size(), &v)); return v; }
std::wstring wide(napi_env e, napi_value v, size_t maximum) {
  napi_valuetype t; api(e, napi_typeof(e, v, &t)); need(t == napi_string, "STRING_REQUIRED");
  size_t n = 0; api(e, napi_get_value_string_utf16(e, v, nullptr, 0, &n)); need(n > 0 && n <= maximum, "STRING_BOUND");
  std::vector<char16_t> s(n + 1); api(e, napi_get_value_string_utf16(e, v, s.data(), s.size(), &n));
  std::wstring r; r.reserve(n); for (size_t i = 0; i < n; ++i) r.push_back(static_cast<wchar_t>(s[i])); need(r.find(L'\0') == std::wstring::npos, "NUL_REFUSED"); return r;
}
napi_value prop(napi_env e, napi_value v, const char* name) { napi_value r; api(e, napi_get_named_property(e, v, name, &r)); return r; }
std::string utf8(napi_env e, napi_value v, size_t maximum) {
  auto w = wide(e, v, maximum); std::string s;
  for (auto c : w) { need(c <= 127, "ASCII_REQUIRED"); s.push_back(static_cast<char>(c)); } return s;
}
Owner* owner(napi_env e, napi_value v) {
  bool tagged = false; api(e, napi_check_object_type_tag(e, v, &ownerTag, &tagged)); need(tagged, "CAPABILITY_UNISSUED");
  void* p = nullptr; api(e, napi_unwrap(e, v, &p)); auto* o = static_cast<Owner*>(p);
  std::lock_guard<std::mutex> lock(ownersMutex); need(owners.count(o) == 1 && o->env == e, "CAPABILITY_UNISSUED"); return o;
}
Owner* setupOwner(napi_env e, napi_value v) {
  bool tagged = false; api(e, napi_check_object_type_tag(e, v, &setupOwnerTag, &tagged)); need(tagged, "SETUP_CAPABILITY_UNISSUED");
  void* p = nullptr; api(e, napi_unwrap(e, v, &p)); auto* o = static_cast<Owner*>(p);
  std::lock_guard<std::mutex> lock(ownersMutex); need(owners.count(o) == 1 && o->env == e && o->setupOnly, "SETUP_CAPABILITY_UNISSUED"); return o;
}
void rootSyntax(const std::wstring& s) {
  need(s.size() >= 4 && s.size() <= 220 && ((s[0] >= L'A' && s[0] <= L'Z') || (s[0] >= L'a' && s[0] <= L'z')) && s[1] == L':' && s[2] == L'\\' && s.back() != L'\\', "ROOT_INVALID");
  size_t start = 3, depth = 0;
  while (start < s.size()) {
    auto end = s.find(L'\\', start); if (end == std::wstring::npos) end = s.size();
    auto part = s.substr(start, end - start); need(!part.empty() && part != L"." && part != L".." && part.back() != L'.' && part.back() != L' ', "ROOT_COMPONENT_INVALID");
    const auto stem = part.substr(0, part.find(L'.'));
    for (const auto* reserved : {L"CON", L"PRN", L"AUX", L"NUL", L"CONIN$", L"CONOUT$"}) need(!eq(stem, reserved), "ROOT_DEVICE_REFUSED");
    if (stem.size() == 4 && (eq(stem.substr(0, 3), L"COM") || eq(stem.substr(0, 3), L"LPT"))) need(std::wstring(L"123456789\u00b9\u00b2\u00b3").find(stem[3]) == std::wstring::npos, "ROOT_DEVICE_REFUSED");
    for (auto c : part) need(c >= 32 && c != 127 && std::wstring(L"/:*?\"<>|").find(c) == std::wstring::npos, "ROOT_CHARACTER_INVALID");
    need(++depth <= 32, "ROOT_DEPTH"); start = end + 1;
  }
}
std::wstring finalPath(HANDLE h) {
  std::vector<wchar_t> b(1024); DWORD n = GetFinalPathNameByHandleW(h, b.data(), DWORD(b.size()), FILE_NAME_NORMALIZED | VOLUME_NAME_GUID);
  if (!n || n >= b.size()) fail("FINAL_PATH_UNAVAILABLE"); std::wstring s(b.data(), n);
  need(s.rfind(L"\\\\?\\Volume{", 0) == 0, "LOCAL_VOLUME_REQUIRED"); return s;
}
FILE_ID_INFO fileId(HANDLE h, bool directory) {
  FILE_ATTRIBUTE_TAG_INFO a{}; FILE_ID_INFO id{};
  if (!GetFileInformationByHandleEx(h, FileAttributeTagInfo, &a, sizeof(a))) fail("FILE_ATTRIBUTES");
  need(!(a.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) && bool(a.FileAttributes & FILE_ATTRIBUTE_DIRECTORY) == directory, "REPARSE_OR_TYPE_REFUSED");
  if (!GetFileInformationByHandleEx(h, FileIdInfo, &id, sizeof(id))) fail("FILE_ID");
  if (!directory) { BY_HANDLE_FILE_INFORMATION info{}; if (!GetFileInformationByHandle(h, &info)) fail("FILE_LINK_INFO"); need(info.nNumberOfLinks == 1, "HARD_LINK_REFUSED"); }
  return id;
}
bool sameId(const FILE_ID_INFO& a, const FILE_ID_INFO& b) { return a.VolumeSerialNumber == b.VolumeSerialNumber && memcmp(a.FileId.Identifier, b.FileId.Identifier, 16) == 0; }
HANDLE openPinned(Owner* o, const std::wstring& p, bool directory, bool listDirectory = false, FILE_ID_INFO* capturedId = nullptr) {
  o->check(); auto& lease = o->slot(); lease.handle = CreateFileW(p.c_str(), directory ? (FILE_READ_ATTRIBUTES | (listDirectory ? FILE_LIST_DIRECTORY : 0)) : GENERIC_READ,
    FILE_SHARE_READ, nullptr, OPEN_EXISTING,
    FILE_FLAG_OPEN_REPARSE_POINT | (directory ? FILE_FLAG_BACKUP_SEMANTICS : FILE_FLAG_SEQUENTIAL_SCAN), nullptr);
  HANDLE h = lease.handle; if (h == INVALID_HANDLE_VALUE) fail("OPEN_PIN"); lease.acquired = true; o->check(); const auto id = fileId(h, directory); if (capturedId) *capturedId = id; return h;
}
std::vector<BYTE> tokenInfo(HANDLE token, TOKEN_INFORMATION_CLASS kind) {
  DWORD n = 0; GetTokenInformation(token, kind, nullptr, 0, &n); need(n > 0 && n <= 65536, "TOKEN_BOUND");
  std::vector<BYTE> b(n); if (!GetTokenInformation(token, kind, b.data(), n, &n)) fail("TOKEN_INFO"); return b;
}
void fitToken(Owner* o) {
  auto& threadSlot = o->slot(); BOOL impersonated = OpenThreadToken(GetCurrentThread(), TOKEN_QUERY, TRUE, &threadSlot.handle); if (impersonated) { threadSlot.acquired = true; fail("HOST_IMPERSONATION_UNSUPPORTED", 0); } if (GetLastError() != ERROR_NO_TOKEN) fail("THREAD_TOKEN_QUERY");
  auto& tokenSlot = o->slot(); BOOL ok = OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &tokenSlot.handle); HANDLE t = tokenSlot.handle; if (!ok) fail("HOST_TOKEN"); tokenSlot.acquired = true;
  auto elevation = tokenInfo(t, TokenElevation), groups = tokenInfo(t, TokenGroups), level = tokenInfo(t, TokenIntegrityLevel), type = tokenInfo(t, TokenElevationType);
  need(!reinterpret_cast<TOKEN_ELEVATION*>(elevation.data())->TokenIsElevated, "HOST_ELEVATED");
  need(*reinterpret_cast<TOKEN_ELEVATION_TYPE*>(type.data()) == TokenElevationTypeDefault, "HOST_SPLIT_TOKEN");
  BYTE admin[SECURITY_MAX_SID_SIZE]; DWORD bytes = sizeof(admin);
  if (!CreateWellKnownSid(WinBuiltinAdministratorsSid, nullptr, admin, &bytes)) fail("ADMIN_SID");
  auto* g = reinterpret_cast<TOKEN_GROUPS*>(groups.data());
  for (DWORD i = 0; i < g->GroupCount; ++i) need(!EqualSid(g->Groups[i].Sid, admin), "HOST_ADMIN_MEMBER");
  auto* sid = reinterpret_cast<TOKEN_MANDATORY_LABEL*>(level.data())->Label.Sid; need(IsValidSid(sid), "HOST_INTEGRITY_SID");
  auto count = *GetSidSubAuthorityCount(sid); need(count > 0 && *GetSidSubAuthority(sid, count - 1) == SECURITY_MANDATORY_MEDIUM_RID, "HOST_INTEGRITY");
}
// Source-only Windows diagnostic draft. Intended for the same translation unit
// as authority.cc (reuses Fault, need, ticks, tokenInfo, fileId/sameId/finalPath).
// No launch, write, kill, window operation, external PID, or raw process output.
// Caller must own the Setup parent and retain immutable native named-file witness.

struct LocationWitnessInput {
    HANDLE root; DWORD rootPid; uint64_t rootBirth;
    HANDLE namedImage; FILE_ID_INFO imageId;
    std::wstring imageDos, imageGuid;
};
enum class LocationCandidate { unseen, ambiguous, refused, liveAfterReturn, exitZero, exitNonzero, unknown };
struct LocationWitnessResult {
    LocationCandidate candidate = LocationCandidate::unknown;
    bool named = false, closeAcknowledged = true;
};
// Retain failures conservatively; each successfully acquired handle has exactly
// one explicit close attempt. Never retry an uncertain close or label it closed.
struct LocationLease {
    HANDLE h = nullptr; bool acquired = false, attempted = false, closed = false;
    void adopt(HANDLE v) { need(!acquired && v && v != INVALID_HANDLE_VALUE, "LOCATION_HANDLE"); h=v; acquired=true; }
    bool close() noexcept { if(!acquired) return h==nullptr||h==INVALID_HANDLE_VALUE; if(attempted) return closed; attempted=true; closed=CloseHandle(h)!=FALSE; return closed; }
};
// This object belongs to retained Work state, NOT the watcher stack. If a
// close or API acquisition is unknown, callers must keep Work/pins retained;
// never mark release complete or advance the Setup action on that basis.
struct LocationLedger {
    std::array<LocationLease,32> leases{}; size_t count=0;
    LocationLease& slot(){need(count<leases.size(),"LOCATION_LEDGER_BOUND");return leases[count++];}
    bool settled() const noexcept { for(size_t i=0;i<count;++i){const auto& x=leases[i];if(x.acquired&&!x.closed)return false;if(!x.acquired&&x.h&&x.h!=INVALID_HANDLE_VALUE)return false;}return true; }
};
uint64_t locationBirth(HANDLE h) {
    FILETIME create{},exit{},kernel{},user{};
    need(GetProcessTimes(h,&create,&exit,&kernel,&user)!=FALSE,"LOCATION_PROCESS_TIMES"); return ticks(create);
}
void locationRoot(const LocationWitnessInput& in) {
    need(GetProcessId(in.root)==in.rootPid && locationBirth(in.root)==in.rootBirth &&
        WaitForSingleObject(in.root,0)==WAIT_TIMEOUT,"LOCATION_ROOT_REFUSED");
}
// Toolhelp provides candidate parent IDs only; pair with retained birth/handle.
std::set<DWORD> locationChildren(const LocationWitnessInput& in, bool& closure,LocationLedger& ledger) {
    locationRoot(in); auto& snapshot=ledger.slot(); std::set<DWORD> out;
    try {
        snapshot.adopt(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0));
        PROCESSENTRY32W row{}; row.dwSize=sizeof(row); DWORD n=0;
        need(Process32FirstW(snapshot.h,&row)!=FALSE,"LOCATION_SNAPSHOT_FIRST");
        do { need(++n<=4096,"LOCATION_SNAPSHOT_BOUND");
             if(row.th32ParentProcessID==in.rootPid && row.th32ProcessID!=in.rootPid)
                 need(out.insert(row.th32ProcessID).second,"LOCATION_DUPLICATE_PROCESS");
        } while(Process32NextW(snapshot.h,&row));
        need(GetLastError()==ERROR_NO_MORE_FILES,"LOCATION_SNAPSHOT_END");
        locationRoot(in);
    } catch(...) { closure=snapshot.close()&&closure; throw; }
    closure=snapshot.close()&&closure; need(closure,"LOCATION_SNAPSHOT_CLOSE"); return out;
}
// Private candidate token contents stay within function; only boolean exits.
void locationStandardToken(HANDLE parent,HANDLE child,bool& closure,LocationLedger& ledger) {
    auto& a=ledger.slot(); auto& b=ledger.slot();
    try {
        need(OpenProcessToken(parent,TOKEN_QUERY,&a.h)!=FALSE,"LOCATION_PARENT_TOKEN"); a.adopt(a.h);
        need(OpenProcessToken(child,TOKEN_QUERY,&b.h)!=FALSE,"LOCATION_CHILD_TOKEN"); b.adopt(b.h);
        auto u=tokenInfo(a.h,TokenUser),v=tokenInfo(b.h,TokenUser),sa=tokenInfo(a.h,TokenSessionId),sb=tokenInfo(b.h,TokenSessionId);
        auto* x=reinterpret_cast<TOKEN_USER*>(u.data())->User.Sid; auto* y=reinterpret_cast<TOKEN_USER*>(v.data())->User.Sid;
        need(IsValidSid(x)&&IsValidSid(y)&&EqualSid(x,y)&&sa.size()>=sizeof(DWORD)&&sb.size()>=sizeof(DWORD)&&
            *reinterpret_cast<DWORD*>(sa.data())==*reinterpret_cast<DWORD*>(sb.data()),"LOCATION_TOKEN_IDENTITY");
        for(HANDLE h:{a.h,b.h}){
            auto e=tokenInfo(h,TokenElevation),t=tokenInfo(h,TokenElevationType),l=tokenInfo(h,TokenIntegrityLevel),g=tokenInfo(h,TokenGroups);
            need(!reinterpret_cast<TOKEN_ELEVATION*>(e.data())->TokenIsElevated && *reinterpret_cast<TOKEN_ELEVATION_TYPE*>(t.data())==TokenElevationTypeDefault,"LOCATION_TOKEN_ELEVATION");
            auto* s=reinterpret_cast<TOKEN_MANDATORY_LABEL*>(l.data())->Label.Sid;
            need(IsValidSid(s)&&*GetSidSubAuthorityCount(s)>0&&*GetSidSubAuthority(s,*GetSidSubAuthorityCount(s)-1)==SECURITY_MANDATORY_MEDIUM_RID,"LOCATION_TOKEN_INTEGRITY");
            BYTE admin[SECURITY_MAX_SID_SIZE]; DWORD bytes=sizeof(admin); need(CreateWellKnownSid(WinBuiltinAdministratorsSid,nullptr,admin,&bytes)!=FALSE,"LOCATION_ADMIN_SID");
            auto* groups=reinterpret_cast<TOKEN_GROUPS*>(g.data());need(groups->GroupCount<=4096,"LOCATION_GROUP_BOUND");
            for(DWORD i=0;i<groups->GroupCount;i++)need(!EqualSid(groups->Groups[i].Sid,admin),"LOCATION_ADMIN_MEMBER");
        }
    } catch(...) { bool ca=a.close(),cb=b.close(); closure=closure&&ca&&cb; throw; }
    bool ca=a.close(),cb=b.close(); closure=closure&&ca&&cb; need(closure,"LOCATION_TOKEN_CLOSE");
}
void locationImage(const LocationWitnessInput& in,HANDLE child,bool& closure,LocationLedger& ledger) {
    std::array<wchar_t,1024> name{}; DWORD n=DWORD(name.size());
    need(QueryFullProcessImageNameW(child,0,name.data(),&n)!=FALSE && n>0&&n<name.size(),"LOCATION_IMAGE_NAME");
    const std::wstring reported(name.data(),n);
    need(eq(reported,in.imageDos)||eq(reported,in.imageGuid),"LOCATION_IMAGE_REFUSED");
    need(sameId(fileId(in.namedImage,false),in.imageId)&&eq(finalPath(in.namedImage),in.imageGuid),"LOCATION_PIN_CHANGED");
    auto& current=ledger.slot();
    try { current.adopt(CreateFileW(in.imageGuid.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr));
          need(sameId(fileId(current.h,false),in.imageId)&&eq(finalPath(current.h),in.imageGuid),"LOCATION_CURRENT_IMAGE_REFUSED"); }
    catch(...) { closure=current.close()&&closure; throw; }
    closure=current.close()&&closure; need(closure,"LOCATION_IMAGE_CLOSE");
}
// Worker sampling only. No observer thread may call Owner/NAPI/stdio while
// the click is outstanding. The actual message return remains the sole ack.
LocationWitnessResult locationWatch(const LocationWitnessInput& in,const std::set<DWORD>& baseline,
        uint64_t dispatchBirth,std::atomic<bool>& returned,std::atomic<bool>& cancelled,LocationLedger& ledger) noexcept {
    LocationWitnessResult result; LocationLease* child=nullptr; DWORD selected=0; uint64_t selectedBirth=0;
    try {
        for(unsigned i=0;i<16 && !returned.load() && !cancelled.load();++i){
            const auto current=locationChildren(in,result.closeAcknowledged,ledger); std::set<DWORD> fresh;
            for(DWORD pid:current)if(!baseline.count(pid))fresh.insert(pid);
            if(fresh.size()>1 || (selected && !fresh.empty() && !fresh.count(selected))){result.candidate=LocationCandidate::ambiguous;break;}
            if(!selected && fresh.size()==1){
                selected=*fresh.begin(); child=&ledger.slot(); child->adopt(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,FALSE,selected));
                selectedBirth=locationBirth(child->h); need(GetProcessId(child->h)==selected && selectedBirth>=dispatchBirth && selectedBirth>in.rootBirth,"LOCATION_CHILD_BIRTH");
                need(WaitForSingleObject(child->h,0)==WAIT_TIMEOUT,"LOCATION_CHILD_NOT_LIVE");
                const auto second=locationChildren(in,result.closeAcknowledged,ledger); need(second.count(selected)==1,"LOCATION_CHILD_PARENT_UNCONFIRMED");
                locationStandardToken(in.root,child->h,result.closeAcknowledged,ledger); locationImage(in,child->h,result.closeAcknowledged,ledger);
                need(GetProcessId(child->h)==selected&&locationBirth(child->h)==selectedBirth,"LOCATION_CHILD_CHANGED"); result.named=true;
            }
            if(i<15)std::this_thread::sleep_for(std::chrono::milliseconds(200));
        }
        if(result.candidate!=LocationCandidate::ambiguous){
            if(!returned.load()||cancelled.load())result.candidate=LocationCandidate::unknown;
            else if(!selected)result.candidate=LocationCandidate::unseen;
            else if(!result.named)result.candidate=LocationCandidate::refused;
            else { need(GetProcessId(child->h)==selected&&locationBirth(child->h)==selectedBirth,"LOCATION_CHILD_CHANGED");
                const auto wait=WaitForSingleObject(child->h,0);
                if(wait==WAIT_TIMEOUT)result.candidate=LocationCandidate::liveAfterReturn;
                else if(wait==WAIT_OBJECT_0){DWORD code=0;need(GetExitCodeProcess(child->h,&code)!=FALSE,"LOCATION_CHILD_EXIT");result.candidate=code==0?LocationCandidate::exitZero:LocationCandidate::exitNonzero;}
                else result.candidate=LocationCandidate::unknown;
            }
        }
    } catch(...) { result.candidate=LocationCandidate::refused; }
    result.closeAcknowledged=(!child||child->close())&&result.closeAcknowledged&&ledger.settled();
    if(!result.closeAcknowledged)result.candidate=LocationCandidate::unknown;
    return result;
}
// Diagnostic prototype: exact main callback may invoke only this existing one
// message. The Work owns all fields and must retain itself if join/close is unknown.
struct LocationDispatch {
    LocationWitnessInput input{};
    LocationLedger ledger{};
    std::set<DWORD> baseline;
    std::unique_ptr<std::thread> thread;
    std::atomic<bool> ready{false}, go{false}, returned{false}, abort{false};
    uint64_t dispatchBirth=0; uint64_t hostDeadline=0;
    LocationWitnessResult result{};
    bool joinAttempted=false, joinAcknowledged=false, attempted=false, messageReturned=false;
    const std::atomic<bool>* pinCancelled=nullptr;
    DWORD lastError=ERROR_SUCCESS;
};
void joinLocationDispatch(LocationDispatch& state) {
    if(!state.thread){state.joinAcknowledged=true;return;}
    need(!state.joinAttempted,"LOCATION_WATCHER_JOIN_ALREADY_ATTEMPTED");state.joinAttempted=true;
    LARGE_INTEGER now{},frequency{};need(QueryPerformanceCounter(&now)&&QueryPerformanceFrequency(&frequency)&&now.QuadPart>0&&frequency.QuadPart>0,"LOCATION_HOST_CLOCK");
    const auto t=uint64_t(now.QuadPart),f=uint64_t(frequency.QuadPart);
    need(f<=std::numeric_limits<uint64_t>::max()/150,"LOCATION_HOST_CLOCK");
    const uint64_t reserve=60*f, spare=state.hostDeadline>t&&state.hostDeadline-t>reserve?state.hostDeadline-t-reserve:0;
    // Wait for the real thread handle before joining; preserve Work on unknown/timeout.
    const DWORD wait=DWORD(std::min<uint64_t>(55000,spare/(f/1000+1)));
    if(state.thread->joinable()){
      const auto waited=WaitForSingleObject(state.thread->native_handle(),wait);
      if(waited!=WAIT_OBJECT_0){state.abort.store(true);fail("LOCATION_WATCHER_JOIN_UNCONFIRMED",0);}
      state.thread->join();
    }
    state.joinAcknowledged=true;
}
const char* locationCandidateLabel(const LocationWitnessResult& r) {
    if(!r.closeAcknowledged)return "unknown";
    switch(r.candidate){case LocationCandidate::unseen:return "unseen";case LocationCandidate::ambiguous:return "ambiguous";case LocationCandidate::refused:return "identity-refused";case LocationCandidate::liveAfterReturn:return "live-after-return";case LocationCandidate::exitZero:return "exit-zero";case LocationCandidate::exitNonzero:return "exit-nonzero";default:return "unknown";}
}
std::string locationProjection(const LocationDispatch& d){
    const char* click=d.messageReturned?"returned":d.attempted&&d.lastError==ERROR_TIMEOUT?"timeout":"unconfirmed";
    const bool closed=d.joinAcknowledged&&d.ledger.settled()&&d.result.closeAcknowledged;
    return std::string("{\"click\":\"")+click+"\",\"candidate\":\""+(closed?locationCandidateLabel(d.result):"unknown")+"\",\"named\":\""+(closed&&d.result.named&&d.result.candidate!=LocationCandidate::ambiguous&&d.result.candidate!=LocationCandidate::refused&&d.result.candidate!=LocationCandidate::unknown?"verified":"unverified")+"\",\"ini\":\"unverified\",\"observationClosed\":"+(closed?"true":"false")+"}";
}
void locationBudget(uint64_t deadline){
    LARGE_INTEGER now{}, frequency{};need(QueryPerformanceCounter(&now)&&QueryPerformanceFrequency(&frequency)&&now.QuadPart>0&&frequency.QuadPart>0,"LOCATION_HOST_CLOCK");
    const auto t=uint64_t(now.QuadPart), f=uint64_t(frequency.QuadPart);
    // Existing known waits: Location3, Options3+1, Review3+1,
    // Finish30+3+1, exit6, integrations12 = 63 seconds. This is
    // admission reserve only, not an upper bound on native or filesystem I/O.
    need(f<=std::numeric_limits<uint64_t>::max()/150 && deadline>=t && deadline-t<=150*f && deadline-t>=63*f,"LOCATION_HOST_RESERVE");
}
LRESULT dispatchLocationOnce(Owner* o,LocationDispatch& d,HWND button,UINT flags,DWORD_PTR& returned,const std::function<void()>& recheck){
    // Keep parent and pre-bound named read-owner strongly retained and frozen.
    bool closure=true;d.baseline=locationChildren(d.input,closure,d.ledger);need(closure,"LOCATION_BASELINE_REFUSED");
    d.thread=std::make_unique<std::thread>([&d](){
        d.ready.store(true);while(!d.go.load()&&!d.abort.load())std::this_thread::sleep_for(std::chrono::milliseconds(1));
        if(d.abort.load())return;
        d.result=locationWatch(d.input,d.baseline,d.dispatchBirth,d.returned,d.abort,d.ledger);
    });
    // Handshake guard, not a message timeout or wall-clock qualification.
    try{for(unsigned i=0;i<100&&!d.ready.load();++i)std::this_thread::sleep_for(std::chrono::milliseconds(1));
        need(d.ready.load(),"LOCATION_WATCHER_NOT_ARMED");o->check();need(d.pinCancelled&&!d.pinCancelled->load(),"LOCATION_READ_CANCELLED");locationRoot(d.input);recheck();locationBudget(d.hostDeadline);
        FILETIME now{};GetSystemTimeAsFileTime(&now);d.dispatchBirth=ticks(now);d.go.store(true);
        d.attempted=true;SetLastError(ERROR_SUCCESS);
        const auto sent=SendMessageTimeoutW(button,BM_CLICK,0,0,flags,3000,&returned);
        d.lastError=GetLastError();d.messageReturned=sent!=0;d.returned.store(true);
        joinLocationDispatch(d);need(d.ledger.settled()&&d.result.closeAcknowledged,"LOCATION_WATCHER_RELEASE_UNCONFIRMED");
        // Even a validated retained child outcome is not an acknowledgement of a zero result.
        if(!sent)fail("SETUP_NEXT_MESSAGE_UNCONFIRMED",d.lastError);
        return sent;
    }catch(...){d.abort.store(true);d.returned.store(true);if(!d.joinAttempted&&!d.joinAcknowledged)joinLocationDispatch(d);throw;}
}

std::string digest(Owner* o, File& f) {
  auto c = std::make_unique<Crypto>(); Crypto* state = c.get(); o->crypto.push_back(std::move(c));
  nt(BCryptOpenAlgorithmProvider(&state->algorithm, BCRYPT_SHA256_ALGORITHM, nullptr, 0), "HASH_PROVIDER"); state->providerAcquired = true;
  DWORD n = 0, objectSize = 0; nt(BCryptGetProperty(state->algorithm, BCRYPT_OBJECT_LENGTH, reinterpret_cast<PUCHAR>(&objectSize), sizeof(objectSize), &n, 0), "HASH_OBJECT"); need(n == sizeof(objectSize) && objectSize > 0 && objectSize <= 65536, "HASH_OBJECT_BOUND");
  state->object.resize(objectSize);
  nt(BCryptCreateHash(state->algorithm, &state->hash, state->object.data(), objectSize, nullptr, 0, 0), "HASH_CREATE"); state->hashAcquired = true;
  std::array<UCHAR, 65536> b{}; uint64_t count = 0;
  for (;;) { o->check(); DWORD got = 0; if (!ReadFile(f.handle, b.data(), DWORD(b.size()), &got, nullptr)) fail("FILE_READ"); if (!got) break; count += got; need(count <= f.size, "FILE_GROWTH"); nt(BCryptHashData(state->hash, b.data(), got, 0), "HASH_DATA"); }
  need(count == f.size, "FILE_SIZE"); std::array<UCHAR, 32> out{}; nt(BCryptFinishHash(state->hash, out.data(), DWORD(out.size()), 0), "HASH_FINISH");
  // Failed crypto closure is retained; never silently discard or retry a handle.
  state->hashCloseAttempted = true; nt(BCryptDestroyHash(state->hash), "HASH_CLOSE_UNCONFIRMED"); state->hash = nullptr;
  state->providerCloseAttempted = true; nt(BCryptCloseAlgorithmProvider(state->algorithm, 0), "HASH_PROVIDER_CLOSE_UNCONFIRMED"); state->algorithm = nullptr;
  return hex(out.data(), out.size());
}
void pin(Owner* o) {
  o->check(); fitToken(o);
  const auto drive = o->root.substr(0, 3); need(GetDriveTypeW(drive.c_str()) == DRIVE_FIXED, "LOCAL_FIXED_VOLUME_REQUIRED");
  std::array<wchar_t, 64> volume{}; if (!GetVolumeNameForVolumeMountPointW(drive.c_str(), volume.data(), DWORD(volume.size()))) fail("LOCAL_VOLUME_GUID");
  o->volumeRoot = volume.data(); need(o->volumeRoot.rfind(L"\\\\?\\Volume{", 0) == 0 && o->volumeRoot.back() == L'\\', "LOCAL_VOLUME_GUID");
  // Subsequent opens use the resolved local volume GUID, not a mutable DOS drive alias.
  std::wstring p = o->volumeRoot; size_t at = 3;
  FILE_ID_INFO previousId{}; HANDLE previous = openPinned(o, p, true, false, &previousId);
  while (at < o->root.size()) { auto end = o->root.find(L'\\', at); if (end == std::wstring::npos) end = o->root.size(); if (p.back() != L'\\') p += L'\\'; p += o->root.substr(at, end - at); FILE_ID_INFO currentId{}; HANDLE h = openPinned(o, p, true, false, &currentId); if (end == o->root.size()) { o->rootGuid = finalPath(h); o->rootId = currentId; o->rootParent = previous; o->rootParentId = previousId; } previous = h; previousId = currentId; at = end + 1; }
  auto resources = openPinned(o, o->rootGuid + L"\\resources", true); need(eq(finalPath(resources), o->rootGuid + L"\\resources"), "RESOURCE_PARENT_MISMATCH");
  for (auto& f : o->files) {
    auto relative = f.relative; for (auto& c : relative) if (c == L'/') c = L'\\';
    f.handle = openPinned(o, o->rootGuid + L"\\" + relative, false); f.id = fileId(f.handle, false);
    need(eq(finalPath(f.handle), o->rootGuid + L"\\" + relative), "FILE_PARENT_MISMATCH");
    LARGE_INTEGER size{}; if (!GetFileSizeEx(f.handle, &size)) fail("FILE_SIZE_QUERY"); need(size.QuadPart >= 0 && uint64_t(size.QuadPart) == f.size, "FILE_SIZE");
    f.digest = digest(o, f); need(f.digest == f.expected, "FILE_DIGEST");
    need(sameId(f.id, fileId(f.handle, false)), "FILE_ID_CHANGED");
  }
  o->check(); o->pins = true;
}
void pinSetup(Owner* o) {
  o->check(); need(o->setupOnly, "SETUP_CAPABILITY_REQUIRED"); fitToken(o);
  const auto drive = o->root.substr(0, 3); need(GetDriveTypeW(drive.c_str()) == DRIVE_FIXED, "LOCAL_FIXED_VOLUME_REQUIRED");
  std::array<wchar_t, 64> volume{}; if (!GetVolumeNameForVolumeMountPointW(drive.c_str(), volume.data(), DWORD(volume.size()))) fail("LOCAL_VOLUME_GUID");
  o->volumeRoot = volume.data(); need(o->volumeRoot.rfind(L"\\\\?\\Volume{", 0) == 0 && o->volumeRoot.back() == L'\\', "LOCAL_VOLUME_GUID");
  std::wstring p = o->volumeRoot; size_t at = 3;
  openPinned(o, p, true);
  while (at < o->root.size()) {
    auto end = o->root.find(L'\\', at); if (end == std::wstring::npos) end = o->root.size();
    if (p.back() != L'\\') p += L'\\'; p += o->root.substr(at, end - at);
    HANDLE h = openPinned(o, p, true);
    if (end == o->root.size()) { o->rootGuid = finalPath(h); o->rootId = fileId(h, true); }
    at = end + 1;
  }
  auto& file = o->setupFile; const auto name = o->rootGuid + L"\\" + file.relative;
  file.handle = openPinned(o, name, false); file.id = fileId(file.handle, false);
  need(eq(finalPath(file.handle), name), "SETUP_FILE_PARENT_MISMATCH");
  LARGE_INTEGER size{}; if (!GetFileSizeEx(file.handle, &size)) fail("SETUP_FILE_SIZE_QUERY");
  need(size.QuadPart > 0 && uint64_t(size.QuadPart) == file.size, "SETUP_FILE_SIZE");
  file.digest = digest(o, file); need(file.digest == file.expected, "SETUP_FILE_DIGEST");
  need(sameId(file.id, fileId(file.handle, false)), "SETUP_FILE_ID_CHANGED"); o->check(); o->pins = true;
}
std::string setupPinFacts(Owner* o) {
  need(o->setupOnly && o->pins, "SETUP_PIN_REQUIRED");
  std::ostringstream s; s << "{\"name\":\"" << (o->setupCanaryMode ? "where.exe" : "Diagnostic-Hub-Windows-x64-Setup.exe") << "\",\"bytes\":" << o->setupFile.size
    << ",\"sha256\":\"" << o->setupFile.digest << "\",\"fileId\":\"" << hex(o->setupFile.id.FileId.Identifier, 16)
    << "\",\"volumeSerial\":\"" << hex64(o->setupFile.id.VolumeSerialNumber) << "\",\"fileLeaseRetained\":true}";
  return s.str();
}
struct WindowScan { Owner* o; bool overflow = false, cancelled = false; };
BOOL CALLBACK enumerate(HWND h, LPARAM raw) {
  auto* scan = reinterpret_cast<WindowScan*>(raw); if (scan->o->cancelled.load()) { scan->cancelled = true; return FALSE; } DWORD pid = 0; DWORD tid = GetWindowThreadProcessId(h, &pid);
  if (pid != scan->o->pid) return TRUE;
  if (!tid || scan->o->windows.size() >= 128) { scan->overflow = true; return FALSE; }
  scan->o->windows.push_back({reinterpret_cast<uintptr_t>(h), pid, tid, IsWindowVisible(h) != FALSE}); return TRUE;
}
void process(Owner* o, DWORD pid, uint64_t expected) {
  o->check(); need(o->pins, "FILE_PINS_REQUIRED");
  auto& lease = o->slot(); lease.handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, pid); HANDLE h = lease.handle; o->process = h; if (!h) fail("PROCESS_OPEN"); lease.acquired = true;
  need(GetProcessId(h) == pid && WaitForSingleObject(h, 0) == WAIT_TIMEOUT, "PROCESS_NOT_LIVE");
  FILETIME creation{}, exit{}, kernel{}, user{}; if (!GetProcessTimes(h, &creation, &exit, &kernel, &user)) fail("PROCESS_TIMES");
  o->pid = pid; o->creation = ticks(creation); need(o->creation == expected, "PROCESS_CREATION_MISMATCH");
  std::vector<wchar_t> name(1024); DWORD length = DWORD(name.size()); if (!QueryFullProcessImageNameW(h, 0, name.data(), &length)) fail("PROCESS_IMAGE_NAME");
  const std::wstring reported(name.data(), length);
  need(eq(reported, o->root + L"\\Diagnostic Hub.exe") || eq(reported, o->rootGuid + L"\\Diagnostic Hub.exe"), "PROCESS_REPORTED_PATH_MISMATCH");
  std::array<wchar_t, 64> volume{}; if (!GetVolumeNameForVolumeMountPointW(o->root.substr(0, 3).c_str(), volume.data(), DWORD(volume.size()))) fail("PROCESS_DRIVE_MAPPING");
  need(eq(volume.data(), o->volumeRoot), "PROCESS_DRIVE_MAPPING_CHANGED");
  HANDLE current = openPinned(o, o->rootGuid + L"\\Diagnostic Hub.exe", false);
  // This compares the CURRENT named image file, not the originally loaded image section.
  need(sameId(fileId(current, false), o->files[0].id) && eq(finalPath(current), finalPath(o->files[0].handle)), "CURRENT_IMAGE_FILE_MISMATCH");
  WindowScan scan{o}; SetLastError(0); BOOL ok = EnumWindows(enumerate, reinterpret_cast<LPARAM>(&scan)); if (scan.cancelled) fail("CANCELLED_RETAINED", 0); if (!ok || scan.overflow) fail("WINDOW_OBSERVATION", GetLastError());
  need(WaitForSingleObject(h, 0) == WAIT_TIMEOUT, "PROCESS_ENDED_DURING_OBSERVATION"); o->check(); o->processObserved = true;
}
std::string fileFacts(Owner* o) {
  need(o->pins, "FILE_PINS_REQUIRED"); std::ostringstream s; s << "{\"host\":{\"adminMember\":false,\"elevated\":false,\"integrityRid\":8192},\"files\":[";
  for (size_t i = 0; i < 2; ++i) { if (i) s << ','; auto& f = o->files[i]; s << "{\"relativePath\":\"" << (i ? "resources/app.asar" : "Diagnostic Hub.exe") << "\",\"size\":" << f.size << ",\"sha256\":\"" << f.digest << "\",\"fileId\":\"" << hex(f.id.FileId.Identifier, 16) << "\",\"volumeSerial\":\"" << hex64(f.id.VolumeSerialNumber) << "\"}"; }
  s << "],\"leaseScope\":\"named-executable-and-asar\",\"fileLeasesRetained\":true,\"physicalLoadedBytesVerified\":false,\"releaseAcceptance\":false}"; return s.str();
}
std::string processFacts(Owner* o) {
  need(o->processObserved, "PROCESS_OBSERVATION_REQUIRED"); std::ostringstream s; s << "{\"pid\":" << o->pid << ",\"creationTime100ns\":\"" << o->creation << "\",\"imagePathMatchesPinnedName\":true,\"openedImagePathFileIdMatchesPin\":true,\"processHandleRetained\":true,\"windows\":[";
  for (size_t i = 0; i < o->windows.size(); ++i) { if (i) s << ','; auto w = o->windows[i]; s << "{\"handle\":\"" << w.handle << "\",\"pid\":" << w.pid << ",\"threadId\":" << w.thread << ",\"visible\":" << (w.visible ? "true" : "false") << '}'; }
  s << "],\"processOwnership\":false,\"physicalLoadedBytesVerified\":false,\"physicalDescendantClosure\":false,\"releaseAcceptance\":false}"; return s.str();
}
// This is a bounded observation through the retained directory handle, not proof
// that another actor cannot create files later or that this staging was authorized.
void observeEmptyProfile(Owner* o, HANDLE h) {
  alignas(FILE_ID_BOTH_DIR_INFO) std::array<unsigned char, 65536> buffer{};
  bool first = true; size_t entries = 0;
  for (size_t page = 0; page < 4; ++page) {
    o->check(); buffer.fill(0);
    if (!GetFileInformationByHandleEx(h, first ? FileIdBothDirectoryRestartInfo : FileIdBothDirectoryInfo, buffer.data(), DWORD(buffer.size()))) {
      const auto error = GetLastError();
      if (error == ERROR_NO_MORE_FILES) { o->profileEmptyObserved = true; return; }
      fail("PROFILE_ENUMERATION_UNAVAILABLE", error);
    }
    first = false; size_t at = 0;
    for (;;) {
      need(at <= buffer.size() - offsetof(FILE_ID_BOTH_DIR_INFO, FileName), "PROFILE_ENUMERATION_TRUNCATED");
      const auto* row = reinterpret_cast<const FILE_ID_BOTH_DIR_INFO*>(buffer.data() + at);
      const size_t nameBytes = row->FileNameLength, minimum = offsetof(FILE_ID_BOTH_DIR_INFO, FileName) + nameBytes;
      need(nameBytes > 0 && nameBytes % sizeof(wchar_t) == 0 && minimum <= buffer.size() - at, "PROFILE_ENUMERATION_TRUNCATED");
      const std::wstring name(row->FileName, nameBytes / sizeof(wchar_t));
      need((name == L"." || name == L"..") && ++entries <= 2, "PROFILE_NOT_EMPTY");
      if (!row->NextEntryOffset) break;
      need(row->NextEntryOffset >= minimum && row->NextEntryOffset % 8 == 0 && row->NextEntryOffset <= buffer.size() - at, "PROFILE_ENUMERATION_TRUNCATED");
      at += row->NextEntryOffset;
    }
  }
  fail("PROFILE_ENUMERATION_BOUND", 0); // No EOF means no empty observation.
}
bool closeLease(Owner* o, Lease* lease) {
  if (!lease || !lease->acquired) return false;
  if (!lease->closeAttempted) {
    lease->closeAttempted = true;
    if (CloseHandle(lease->handle)) lease->closeAcknowledged = true;
    else { lease->closeError = GetLastError(); o->closeErrors.push_back(lease->closeError); }
  }
  return lease->closeAcknowledged;
}
void pipePair(Owner* o, Lease*& reader, Lease*& writer, bool childReads) {
  o->check();
  reader = &o->slot(); writer = &o->slot();
  SECURITY_ATTRIBUTES security{sizeof(SECURITY_ATTRIBUTES), nullptr, TRUE};
  const BOOL ok = CreatePipe(&reader->handle, &writer->handle, &security, 65536);
  const auto error = ok ? 0 : GetLastError();
  // The API documents indeterminate outputs on FALSE, including null outputs.
  // Never infer no acquisition, or close an unconfirmed output by its value.
  if (!ok) { o->pipeAcquisitionUnknown = true; fail("PIPE_ACQUISITION_UNCONFIRMED", error); }
  reader->acquired = reader->handle && reader->handle != INVALID_HANDLE_VALUE;
  writer->acquired = writer->handle && writer->handle != INVALID_HANDLE_VALUE;
  if (!reader->acquired || !writer->acquired) { o->pipeAcquisitionUnknown = true; fail("PIPE_OUTPUT_UNCONFIRMED", 0); }
  HANDLE parent = childReads ? writer->handle : reader->handle;
  if (!SetHandleInformation(parent, HANDLE_FLAG_INHERIT, 0)) fail("PIPE_PARENT_INHERITANCE");
}
void deleteAttributes(Owner* o) {
  need(!o->attributeAcquisitionUnknown, "ATTRIBUTE_ACQUISITION_UNCONFIRMED");
  if (!o->attributeInitialized || o->attributeDeleted) return;
  need(!o->attributeDeleteSubmitted, "ATTRIBUTE_DELETE_UNCONFIRMED");
  o->attributeDeleteSubmitted = true;
  DeleteProcThreadAttributeList(o->attributes); // Void API: only normal return is observed.
  o->attributeDeleted = true;
}
void prepareStdio(Owner* o) {
  need(o->handleSlots + 6 <= o->handles.size(), "HANDLE_SLOT_LIMIT");
  SIZE_T size = 0; SetLastError(0);
  const auto queried = InitializeProcThreadAttributeList(nullptr, 1, 0, &size);
  need(!queried && GetLastError() == ERROR_INSUFFICIENT_BUFFER && size > 0 && size <= 65536, "ATTRIBUTE_SIZE");
  o->attributeStorage.resize((size + sizeof(std::max_align_t) - 1) / sizeof(std::max_align_t));
  o->attributes = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(o->attributeStorage.data());
  if (!InitializeProcThreadAttributeList(o->attributes, 1, 0, &size)) {
    o->attributeAcquisitionUnknown = true; fail("ATTRIBUTE_ACQUISITION_UNCONFIRMED");
  }
  o->attributeInitialized = true;
  pipePair(o, o->stdinReader, o->stdinWriter, true);
  pipePair(o, o->standardOutput.reader, o->standardOutput.writer, false);
  pipePair(o, o->standardError.reader, o->standardError.writer, false);
  need(closeLease(o, o->stdinWriter), "STDIN_EOF_CLOSE_UNCONFIRMED");
  o->inheritedStdio = {o->stdinReader->handle, o->standardOutput.writer->handle, o->standardError.writer->handle};
  if (!UpdateProcThreadAttribute(o->attributes, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
      o->inheritedStdio.data(), sizeof(o->inheritedStdio), nullptr, nullptr)) fail("STDIO_HANDLE_LIST");
  o->stdioConfigured = true;
}
bool parentChildCopiesClosed(Owner* o) {
  return o->stdioConfigured && o->stdinReader->closeAcknowledged &&
    o->standardOutput.writer->closeAcknowledged && o->standardError.writer->closeAcknowledged;
}
std::string base64(const unsigned char* bytes, size_t size) {
  static constexpr char alphabet[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string result; result.reserve(4 * ((size + 2) / 3));
  for (size_t i = 0; i < size; i += 3) {
    const auto left = size - i; const uint32_t word = uint32_t(bytes[i]) << 16 |
      (left > 1 ? uint32_t(bytes[i + 1]) << 8 : 0) | (left > 2 ? bytes[i + 2] : 0);
    result.push_back(alphabet[(word >> 18) & 63]); result.push_back(alphabet[(word >> 12) & 63]);
    result.push_back(left > 1 ? alphabet[(word >> 6) & 63] : '='); result.push_back(left > 2 ? alphabet[word & 63] : '=');
  }
  return result;
}
void drainStream(Owner* o, StreamCapture& stream) {
  if (stream.eof || !stream.reader) return;
  need(stream.reader->acquired && !stream.reader->closeAttempted && !stream.readFailed, "STDIO_READ_CUSTODY_UNKNOWN");
  std::array<unsigned char, 4096> bytes{}; size_t consumed = 0;
  try {
    // One reader, serial owned Work. This bounds bytes/calls, not synchronous
    // Windows I/O latency; no blocking-pool waiter, timeout, or poller is added.
    for (size_t call = 0; call < 17 && consumed < streamLimit; ++call) {
      DWORD available = 0;
      if (!PeekNamedPipe(stream.reader->handle, nullptr, 0, nullptr, &available, nullptr)) {
        const auto error = GetLastError();
        if (error == ERROR_BROKEN_PIPE) { stream.eof = true; return; }
        fail("STDIO_PEEK_FAILED", error);
      }
      if (!available) return; // No data is not EOF, including after root exit.
      const auto wanted = DWORD((std::min)(size_t(available), (std::min)(bytes.size(), streamLimit - consumed)));
      DWORD got = 0;
      if (!ReadFile(stream.reader->handle, bytes.data(), wanted, &got, nullptr)) {
        const auto error = GetLastError();
        if (error == ERROR_BROKEN_PIPE && got == 0) { stream.eof = true; return; }
        fail("STDIO_READ_FAILED", error);
      }
      need(got <= wanted, "STDIO_READ_RESULT_UNKNOWN");
      if (!got) return; // A successful zero-byte write/read is not writer closure.
      consumed += got;
      const auto keep = (std::min)(size_t(got), streamLimit - stream.used);
      memcpy(stream.bytes.data() + stream.used, bytes.data(), keep); stream.used += keep;
      if (keep != got) stream.overflow = true;
    }
  } catch (...) { stream.readFailed = true; throw; }
}
std::string drainStdio(Owner* o) {
  need(!o->pipeAcquisitionUnknown && !o->attributeAcquisitionUnknown, "STDIO_ACQUISITION_UNCONFIRMED");
  if (o->creationSucceeded) need(parentChildCopiesClosed(o), "STDIO_CHILD_COPY_CLOSE_UNCONFIRMED");
  if (o->stdioConfigured) { drainStream(o, o->standardOutput); drainStream(o, o->standardError); }
  std::ostringstream s;
  s << "{\"configured\":" << (o->stdioConfigured ? "true" : "false")
    << ",\"parentChildCopiesClosed\":" << (parentChildCopiesClosed(o) ? "true" : "false")
    << ",\"acquisitionUnknown\":false";
  for (const auto& item : {std::make_pair("stdout", &o->standardOutput), std::make_pair("stderr", &o->standardError)}) {
    const auto* stream = item.second;
    s << ",\"" << item.first << "\":{\"base64\":\"" << base64(stream->bytes.data(), stream->used)
      << "\",\"eof\":" << (stream->eof ? "true" : "false") << ",\"overflow\":" << (stream->overflow ? "true" : "false") << '}';
  }
  s << '}'; return s.str();
}
void verifySiblingParent(Owner* o) {
  // The requested DOS sibling and the GUID sibling must have the SAME canonical
  // relative spelling. Refuse 8.3 aliases/case rewrites for this new operation.
  need(o->rootGuid.size() > o->volumeRoot.size() && eq(o->rootGuid.substr(0, o->volumeRoot.size()), o->volumeRoot)
    && o->rootGuid.substr(o->volumeRoot.size()) == o->root.substr(3), "SIBLING_ROOT_ALIAS_REFUSED");
  std::array<wchar_t, 64> volume{};
  if (!GetVolumeNameForVolumeMountPointW(o->root.substr(0, 3).c_str(), volume.data(), DWORD(volume.size()))) fail("SIBLING_DRIVE_MAPPING");
  need(eq(volume.data(), o->volumeRoot), "SIBLING_DRIVE_MAPPING_CHANGED");
  need(o->rootParent && sameId(fileId(o->rootParent, true), o->rootParentId), "SIBLING_PARENT_ID_CHANGED");
  const auto parent = finalPath(o->rootParent);
  auto joined = parent; if (joined.back() != L'\\') joined += L'\\'; joined += o->root.substr(o->root.find_last_of(L'\\') + 1);
  need(joined == o->rootGuid, "SIBLING_PARENT_PATH_MISMATCH");
  if (o->rootParentGuid.empty()) o->rootParentGuid = parent;
  need(parent == o->rootParentGuid, "SIBLING_PARENT_PATH_CHANGED");
}
void verifySiblingProfile(Owner* o) {
  verifySiblingParent(o);
  need(o->profileIdentityObserved && o->profileLease && o->profileLease->acquired && !o->profileLease->closeAttempted, "SIBLING_PROFILE_CUSTODY_UNKNOWN");
  need(sameId(fileId(o->profileLease->handle, true), o->profileId), "SIBLING_PROFILE_ID_CHANGED");
  need(finalPath(o->profileLease->handle) == o->profileGuid, "SIBLING_PROFILE_PATH_CHANGED");
  need(o->profileId.VolumeSerialNumber == o->rootId.VolumeSerialNumber && o->profileId.VolumeSerialNumber == o->rootParentId.VolumeSerialNumber, "SIBLING_PROFILE_VOLUME_MISMATCH");
  need(!sameId(o->profileId, o->rootId) && !sameId(o->profileId, o->rootParentId), "SIBLING_PROFILE_ALIAS_REFUSED");
}
void launchPinned(Owner* o, const std::wstring& profile) {
  o->check(); need(o->pins && !o->processObserved, "FILE_PINS_REQUIRED");
  need(o->hostCreateAcknowledged && o->hostReferenceAcknowledged && o->hostHookRegistered && !o->hostReleaseSubmitted && !o->hostEnvironmentClosing.load(), "HOST_LIFETIME_REFERENCE_REQUIRED");
  need(profile == o->root + (o->siblingProfileRequested ? L".native-launch-profile" : L"\\native-launch-profile"), "FIXED_PROFILE_REQUIRED");
  if (o->siblingProfileRequested) verifySiblingParent(o);
  o->profileGuid = o->rootGuid + (o->siblingProfileRequested ? L".native-launch-profile" : L"\\native-launch-profile");
  if (o->siblingProfileRequested) { need(o->handleSlots < o->handles.size(), "HANDLE_SLOT_LIMIT"); o->profileLease = &o->handles[o->handleSlots]; }
  HANDLE profileHandle = openPinned(o, o->profileGuid, true, true);
  need(eq(finalPath(profileHandle), o->profileGuid), "PROFILE_PARENT_MISMATCH");
  if (o->siblingProfileRequested) { o->profileId = fileId(profileHandle, true); o->profileIdentityObserved = true; verifySiblingProfile(o); }
  observeEmptyProfile(o, profileHandle);
  std::array<wchar_t, MAX_PATH + 1> windows{};
  const auto count = GetWindowsDirectoryW(windows.data(), UINT(windows.size()));
  need(count > 0 && count < windows.size(), "WINDOWS_DIRECTORY_UNAVAILABLE");
  const std::wstring windowsDirectory(windows.data(), count); rootSyntax(windowsDirectory);
  need(GetDriveTypeW(windowsDirectory.substr(0, 3).c_str()) == DRIVE_FIXED, "WINDOWS_DIRECTORY_NOT_LOCAL");
  const std::wstring executable = o->rootGuid + L"\\Diagnostic Hub.exe";
  // These are requested launch inputs, not observations of the child environment.
  const std::wstring command = L"\"" + executable + L"\" --inspect=127.0.0.1:0 \"--user-data-dir=" + o->profileGuid + L"\"";
  need(command.size() < 2048 && o->rootGuid.size() < MAX_PATH, "LAUNCH_INPUT_BOUND");
  o->launchCommand.assign(command.begin(), command.end()); o->launchCommand.push_back(0);
  o->launchCwd = o->rootGuid; o->launchEnvironment.clear();
  const std::array<std::pair<const wchar_t*, std::wstring>, 7> environment{{
    {L"APPDATA", o->profileGuid}, {L"LOCALAPPDATA", o->profileGuid}, {L"SystemRoot", windowsDirectory},
    {L"TEMP", o->profileGuid}, {L"TMP", o->profileGuid}, {L"USERPROFILE", o->profileGuid}, {L"WINDIR", windowsDirectory}}};
  for (const auto& pair : environment) {
    o->launchEnvironment.insert(o->launchEnvironment.end(), pair.first, pair.first + wcslen(pair.first));
    o->launchEnvironment.push_back(L'='); o->launchEnvironment.insert(o->launchEnvironment.end(), pair.second.begin(), pair.second.end()); o->launchEnvironment.push_back(0);
  }
  o->launchEnvironment.push_back(0); need(o->launchEnvironment.size() <= 4096, "LAUNCH_ENVIRONMENT_BOUND");
  // Recheck the actual executing worker's token immediately before creation.
  // All buffers and fixed handle slots are owned before the creation effect.
  need(o->handleSlots + 10 <= o->handles.size(), "HANDLE_SLOT_LIMIT"); fitToken(o);
  o->createdProcess = &o->slot(); o->createdThread = &o->slot();
  prepareStdio(o);
  if (o->siblingProfileRequested) verifySiblingProfile(o);
  need(sameId(fileId(o->files[0].handle, false), o->files[0].id) && sameId(fileId(o->files[1].handle, false), o->files[1].id), "PIN_CHANGED_BEFORE_CREATION");
  STARTUPINFOEXW startup{}; startup.StartupInfo.cb = sizeof(startup);
  startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
  startup.StartupInfo.hStdInput = o->stdinReader->handle;
  startup.StartupInfo.hStdOutput = o->standardOutput.writer->handle;
  startup.StartupInfo.hStdError = o->standardError.writer->handle;
  startup.lpAttributeList = o->attributes; o->check();
  need(o->hostReferenceAcknowledged && !o->hostEnvironmentClosing.load(), "HOST_LIFETIME_REFERENCE_REQUIRED");
  o->creationAttempted = true;
  const BOOL ok = CreateProcessW(executable.c_str(), o->launchCommand.data(), nullptr, nullptr, TRUE,
    CREATE_UNICODE_ENVIRONMENT | EXTENDED_STARTUPINFO_PRESENT, o->launchEnvironment.data(), o->launchCwd.c_str(), &startup.StartupInfo, &o->launched);
  const auto error = ok ? 0 : GetLastError();
  // No allocation/check/cancellation may precede adoption of BOTH outputs.
  o->createdProcess->handle = o->launched.hProcess; o->createdThread->handle = o->launched.hThread;
  o->createdProcess->acquired = ok && o->launched.hProcess && o->launched.hProcess != INVALID_HANDLE_VALUE;
  o->createdThread->acquired = ok && o->launched.hThread && o->launched.hThread != INVALID_HANDLE_VALUE;
  o->creationReturned = true; o->creationSucceeded = ok != FALSE;
  if (!ok) o->note({"CREATE_PROCESS_FAILED_RETAINED", error});
  deleteAttributes(o);
  const bool inputClosed = closeLease(o, o->stdinReader);
  const bool outputClosed = closeLease(o, o->standardOutput.writer);
  const bool errorClosed = closeLease(o, o->standardError.writer);
  need(inputClosed && outputClosed && errorClosed, "STDIO_CHILD_COPY_CLOSE_UNCONFIRMED");
  if (!ok) fail("CREATE_PROCESS_FAILED_RETAINED", error);
  need(o->createdProcess->acquired && o->createdThread->acquired, "CREATION_OUTPUT_UNCONFIRMED");
  o->check(); // A late cancelled success stays retained, not silently closed.
}
std::string ownedFacts(Owner* o) {
  bool retainedProcess = o->createdProcess && o->createdProcess->acquired && !o->createdProcess->closeAttempted;
  bool retainedThread = o->createdThread && o->createdThread->acquired && !o->createdThread->closeAttempted;
  if (o->creationSucceeded) {
    need(retainedProcess && retainedThread, "CREATION_HANDLE_CUSTODY_UNKNOWN");
    need(GetProcessId(o->launched.hProcess) == o->launched.dwProcessId && o->launched.dwProcessId && o->launched.dwThreadId, "CREATED_PROCESS_ID");
    FILETIME creation{}, exit{}, kernel{}, user{};
    if (!GetProcessTimes(o->launched.hProcess, &creation, &exit, &kernel, &user)) fail("CREATED_PROCESS_TIMES");
    const auto time = ticks(creation); need(time > 0 && (!o->createdTime || o->createdTime == time), "CREATED_PROCESS_TIME_CHANGED"); o->createdTime = time;
    const auto status = WaitForSingleObject(o->launched.hProcess, 0);
    need(status == WAIT_OBJECT_0 || status == WAIT_TIMEOUT, "CREATED_PROCESS_WAIT_UNKNOWN");
    if (status == WAIT_OBJECT_0) {
      if (!GetExitCodeProcess(o->launched.hProcess, &o->createdExitCode)) fail("CREATED_EXIT_CODE");
      o->createdExitObserved = true; // 259 is a valid exit code after a signaled wait.
    }
  }
  std::ostringstream s; s << "{\"creationAttempted\":" << (o->creationAttempted ? "true" : "false")
    << ",\"creationReturned\":" << (o->creationReturned ? "true" : "false") << ",\"createdByThisOwner\":" << (o->creationSucceeded ? "true" : "false")
    << ",\"processHandleRetained\":" << (retainedProcess ? "true" : "false") << ",\"threadHandleRetained\":" << (retainedThread ? "true" : "false")
    << ",\"unconfirmedHandleOutput\":" << ((!o->creationSucceeded && (o->launched.hProcess || o->launched.hThread)) ? "true" : "false")
    << ",\"pid\":" << (o->creationSucceeded ? std::to_string(o->launched.dwProcessId) : "null")
    << ",\"threadId\":" << (o->creationSucceeded ? std::to_string(o->launched.dwThreadId) : "null")
    << ",\"creationTime100ns\":" << (o->createdTime ? ("\"" + std::to_string(o->createdTime) + "\"") : "null")
    << ",\"processExitObserved\":" << (o->createdExitObserved ? "true" : "false")
    << ",\"exitCode\":" << (o->createdExitObserved ? std::to_string(o->createdExitCode) : "null")
    << ",\"profileEmptyAtPreflight\":" << (o->profileEmptyObserved ? "true" : "false")
    << ",\"hostEventLoopReferenceAcknowledged\":" << (o->hostReferenceAcknowledged ? "true" : "false")
    << ",\"stdioObserved\":false,\"physicalLoadedBytesVerified\":false,\"physicalDescendantClosure\":false,\"releaseAcceptance\":false";
  if (o->siblingProfileRequested) {
    s << ",\"profileDirectory\":";
    if (!o->profileIdentityObserved) s << "null";
    else s << "{\"volumeSerial\":\"" << hex64(o->profileId.VolumeSerialNumber) << "\",\"fileId\":\"" << hex(o->profileId.FileId.Identifier, 16)
      << "\",\"parentFileId\":\"" << hex(o->rootParentId.FileId.Identifier, 16) << "\",\"emptyAtPreflight\":" << (o->profileEmptyObserved ? "true" : "false")
      << ",\"leaseRetained\":" << (o->profileLease && o->profileLease->acquired && !o->profileLease->closeAttempted ? "true" : "false") << '}';
  }
  s << '}'; return s.str();
}
std::string setupRootFacts(Owner* o) {
  need(o->setupOnly, "SETUP_CAPABILITY_REQUIRED");
  (void)ownedFacts(o); // Same retained created-HANDLE wait/time/exit checks, no PID lookup.
  std::ostringstream s; s << "{\"creationAttempted\":" << (o->creationAttempted ? "true" : "false")
    << ",\"creationReturned\":" << (o->creationReturned ? "true" : "false") << ",\"createdByThisOwner\":" << (o->creationSucceeded ? "true" : "false")
    << ",\"processHandleRetained\":" << ((o->createdProcess && o->createdProcess->acquired && !o->createdProcess->closeAttempted) ? "true" : "false")
    << ",\"threadHandleRetained\":" << ((o->createdThread && o->createdThread->acquired && !o->createdThread->closeAttempted) ? "true" : "false")
    << ",\"unconfirmedHandleOutput\":" << ((!o->creationSucceeded && (o->launched.hProcess || o->launched.hThread)) ? "true" : "false")
    << ",\"pid\":" << (o->creationSucceeded ? std::to_string(o->launched.dwProcessId) : "null")
    << ",\"threadId\":" << (o->creationSucceeded ? std::to_string(o->launched.dwThreadId) : "null")
    << ",\"creationTime100ns\":" << (o->createdTime ? ("\"" + std::to_string(o->createdTime) + "\"") : "null")
    << ",\"processExitObserved\":" << (o->createdExitObserved ? "true" : "false")
    << ",\"exitCode\":" << (o->createdExitObserved ? std::to_string(o->createdExitCode) : "null") << '}'; return s.str();
}
// Child controls are HWNDs, not child processes. This sampler neither drives the
// wizard nor turns a displayed label/checkbox into an activation witness.
enum class SetupReadScope { ordinary, startup, reviewPage, reviewAction };
constexpr UINT reviewControlReadMs = 250;
struct SetupScan {
  Owner* o; HWND dialog = nullptr; DWORD thread = 0; size_t dialogs = 0;
  std::vector<SetupControl>* controls; const char* failure = nullptr;
  std::exception_ptr exception; size_t enumerated = 0;
  SetupReadScope readScope = SetupReadScope::ordinary;
  bool passiveTextTimeout = false;
  bool captureFinishTopology = false;
  std::array<HWND, 2> finishDialogs{};
  std::array<DWORD, 2> finishThreads{};
};
BOOL CALLBACK findSetupDialog(HWND h, LPARAM raw) noexcept {
  auto* scan = reinterpret_cast<SetupScan*>(raw);
  try {
    scan->o->check(); need(++scan->enumerated <= 4096, "SETUP_WINDOW_ENUMERATION_LIMIT"); DWORD pid = 0; const auto thread = GetWindowThreadProcessId(h, &pid);
    if (pid != scan->o->launched.dwProcessId || !IsWindowVisible(h)) return TRUE;
    need(thread != 0, "SETUP_DIALOG_CHANGED");
    std::array<wchar_t, 128> name{}; const auto count = GetClassNameW(h, name.data(), int(name.size()));
    need(count > 0 && size_t(count) < name.size(), "SETUP_CLASS_UNCONFIRMED");
    if (size_t(count) == name.size() - 1) return TRUE; // Truncated unknown class, not a dialog assertion.
    if (wcscmp(name.data(), L"#32770") != 0) return TRUE;
    if (scan->captureFinishTopology && scan->dialogs < scan->finishDialogs.size()) {
      scan->finishDialogs[scan->dialogs] = h; scan->finishThreads[scan->dialogs] = thread;
    }
    ++scan->dialogs; scan->dialog = h; scan->thread = thread; return TRUE;
  } catch (const Fault& f) { scan->failure = f.code; scan->o->note(f); return FALSE; }
  catch (...) { scan->exception = std::current_exception(); scan->failure = "SETUP_CALLBACK_UNCONFIRMED"; return FALSE; }
}
bool setupProgressLabel(const wchar_t* value, const wchar_t* prefix) {
  const size_t prefixLength = wcslen(prefix);
  if (wcsncmp(value, prefix, prefixLength) != 0) return false;
  const wchar_t* digits = value + prefixLength;
  size_t count = 0; unsigned percent = 0;
  while (count < 3 && digits[count] >= L'0' && digits[count] <= L'9')
    percent = percent * 10 + unsigned(digits[count++] - L'0');
  return count > 0 && percent <= 100 && (count == 1 || digits[0] != L'0')
    && digits[count] == L'%' && digits[count + 1] == 0;
}
const char* setupLabel(const wchar_t* value) {
  // Only exact public shipping labels survive. User paths/version/result text
  // and all other content are discarded rather than retained in this owner.
  for (const auto& item : std::initializer_list<std::pair<const wchar_t*, const char*>>{
    {L"&Next >", "next"}, {L"Next >", "next"}, {L"< &Back", "back"}, {L"< Back", "back"},
    {L"Cancel", "cancel"}, {L"&Cancel", "cancel"}, {L"&Install", "install"}, {L"Install", "install"},
    {L"&Finish", "finish"}, {L"Finish", "finish"}, {L"Close", "close"}, {L"&Close", "close"},
    {L"Install Diagnostic Hub for your current user.\r\n\r\nReview the application folder and shortcuts before any install change. Your settings and reports stay separate and are retained during repair or removal.\r\n\r\nThis build is unsigned; normal Windows publisher policies still apply.", "welcome-body"},
    {L"Application location", "application-location"}, {L"Options and maintenance", "options-maintenance"},
    {L"Review", "review"}, {L"Choose an action", "choose-action"},
    {L"Create a Start menu shortcut (recommended)", "start-menu-shortcut"},
    {L"Create a desktop shortcut", "desktop-shortcut"},
    {L"Launch after install, update or repair", "launch-choice"},
    {L"Application folder (select or scroll to read the full path)", "application-folder-label"},
    {L"Settings and reports folder (retained)", "retained-profile-label"}}) {
    if (wcscmp(value, item.first) == 0) return item.second;
  }
  return "other";
}
void setupWindowIdentity(SetupScan* scan, HWND h, DWORD thread) {
  DWORD pid = 0; const auto currentThread = GetWindowThreadProcessId(h, &pid);
  need(IsWindow(h) && currentThread == thread && pid == scan->o->launched.dwProcessId
    && GetAncestor(h, GA_ROOT) == scan->dialog, "SETUP_CONTROL_CHANGED");
}
BOOL CALLBACK sampleSetupChild(HWND h, LPARAM raw) noexcept {
  auto* scan = reinterpret_cast<SetupScan*>(raw);
  try {
    scan->o->check(); need(scan->controls->size() < 64, "SETUP_CONTROL_LIMIT");
    DWORD pid = 0; const auto thread = GetWindowThreadProcessId(h, &pid); need(thread && pid == scan->o->launched.dwProcessId, "SETUP_CONTROL_PROCESS_CHANGED");
    setupWindowIdentity(scan, h, thread);
    const auto handle = reinterpret_cast<uintptr_t>(h);
    for (const auto& row : *scan->controls) need(row.handle != handle, "SETUP_CONTROL_REPEATED");
    std::array<wchar_t, 128> name{}; const auto count = GetClassNameW(h, name.data(), int(name.size()));
    need(count > 0 && size_t(count) < name.size(), "SETUP_CLASS_UNCONFIRMED");
    const char* className = "other";
    if (size_t(count) < name.size() - 1) {
      if (eq(name.data(), L"Button")) className = "button";
      else if (eq(name.data(), L"Static")) className = "static";
      else if (eq(name.data(), L"Edit")) className = "edit";
      else if (eq(name.data(), L"ComboBox")) className = "combo";
      else if (eq(name.data(), L"msctls_progress32")) className = "progress";
    }
    const int id = GetDlgCtrlID(h); need(id >= -1 && id <= 65535, "SETUP_CONTROL_ID_BOUND");
    const bool visible = IsWindowVisible(h) != FALSE, enabled = IsWindowEnabled(h) != FALSE;
    const char* label = "not-queried"; const char* checkState = "not-checkbox";
    constexpr UINT timeoutFlags = SMTO_BLOCK | SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT;
    const bool reviewRead = scan->readScope == SetupReadScope::reviewPage || scan->readScope == SetupReadScope::reviewAction;
    const UINT readBudget = reviewRead ? reviewControlReadMs : 30;
    const bool button = strcmp(className, "button") == 0, staticControl = strcmp(className, "static") == 0;
    LONG_PTR style = 0;
    if (button || staticControl) { SetLastError(0); style = GetWindowLongPtrW(h, GWL_STYLE); need(style || GetLastError() == 0, "SETUP_CONTROL_STYLE_UNCONFIRMED"); }
    const auto staticType = style & SS_TYPEMASK;
    const bool textStatic = staticControl && (staticType == SS_LEFT || staticType == SS_CENTER || staticType == SS_RIGHT || staticType == SS_SIMPLE || staticType == SS_LEFTNOWORDWRAP);
    // SS_ICON and other nontext statics can return image-handle bytes for
    // WM_GETTEXT. They are deliberately not treated as string controls.
    // NSIS modern IDD_VERIFY #111 has a nontext SS_ICON control at id -1.
    // Do not query its image handle as text; classify only that exact style.
    if (staticControl && id == -1 && staticType == SS_ICON) label = "nsis-verify-icon";
    if ((button || textStatic) && (!reviewRead || visible)) {
      std::array<wchar_t, 384> value{}; DWORD_PTR returned = 0;
      SetLastError(ERROR_SUCCESS);
      const auto sent = SendMessageTimeoutW(h, WM_GETTEXT, value.size(), reinterpret_cast<LPARAM>(value.data()), timeoutFlags, readBudget, &returned);
      const DWORD error = GetLastError();
      if (!sent) {
        if ((scan->readScope == SetupReadScope::startup || scan->readScope == SetupReadScope::reviewPage) && error == ERROR_TIMEOUT) {
          // A passive, unsent-to-readiness sample only. No partial labels or
          // action reservation escape. A changed window or root remains fatal.
          scan->o->check(); setupWindowIdentity(scan, h, thread);
          setupWindowIdentity(scan, scan->dialog, scan->thread);
          need(IsWindowVisible(scan->dialog), "SETUP_DIALOG_CHANGED");
          (void)setupRootFacts(scan->o);
          need(!scan->o->createdExitObserved, "SETUP_ROOT_ENDED_DURING_SAMPLE");
          scan->passiveTextTimeout = true;
          return FALSE;
        }
        fail("SETUP_CONTROL_TEXT_UNCONFIRMED", error);
      }
      need(returned < value.size() && value[returned] == 0, "SETUP_CONTROL_TEXT_BOUND");
      label = returned == value.size() - 1 ? "other" : setupLabel(value.data()); // Never classify a possibly truncated prefix.
      if (textStatic && returned > 0 && returned < value.size() - 1 && wcslen(value.data()) == returned) {
        if (id == 1030 && setupProgressLabel(value.data(), L"verifying installer: ")) label = "nsis-verifying";
        else if (id == 1030 && setupProgressLabel(value.data(), L"unpacking data: ")) label = "nsis-unpacking";
        else if (id == 76 && wcscmp(value.data(), L"Please wait while Setup is loading...") == 0) label = "nsis-loading-label";
        else if (wcscmp(value.data(), L"This setup requires Windows x64.") == 0) label = "stock-refused-architecture";
        else if (wcscmp(value.data(), L"Windows 10 or later is required.") == 0) label = "stock-refused-windows-version";
        else if (wcscmp(value.data(), L"Only current-user installation is available. Run without /allusers.") == 0) label = "stock-refused-allusers";
        else if (wcscmp(value.data(), L"Error writing temporary file. Make sure your temp folder is valid.") == 0) label = "nsis-temp-error";
      }
    }
    if (button && (!reviewRead || visible)) {
      const auto type = style & BS_TYPEMASK;
      if (type == BS_CHECKBOX || type == BS_AUTOCHECKBOX || type == BS_3STATE || type == BS_AUTO3STATE) {
        DWORD_PTR state = 0; need(SendMessageTimeoutW(h, BM_GETCHECK, 0, 0, timeoutFlags, readBudget, &state) != 0, "SETUP_CHECK_UNCONFIRMED");
        need(state == BST_UNCHECKED || state == BST_CHECKED || state == BST_INDETERMINATE, "SETUP_CHECK_INVALID");
        checkState = state == BST_CHECKED ? "checked" : state == BST_INDETERMINATE ? "indeterminate" : "unchecked";
      }
    }
    scan->o->check(); setupWindowIdentity(scan, h, thread);
    scan->controls->push_back({handle, pid, thread, id, className, label, visible, enabled, checkState}); return TRUE;
  } catch (const Fault& f) { scan->failure = f.code; scan->o->note(f); return FALSE; }
  catch (...) { scan->exception = std::current_exception(); scan->failure = "SETUP_CALLBACK_UNCONFIRMED"; return FALSE; }
}
void checkSetupScan(SetupScan& scan) {
  if (scan.exception) { if (!scan.o->primaryException) scan.o->primaryException = scan.exception; std::rethrow_exception(scan.exception); }
  if (scan.failure) fail(scan.failure, 0);
}
// Diagnostic only: sample existing ambiguous roots without captions, controls or action.
struct FinishTopologyObservation { HWND owner = nullptr; bool enabled = false; };
bool readFinishTopology(SetupScan& scan, size_t i, FinishTopologyObservation& result) {
  scan.o->check();
  const auto h = scan.finishDialogs[i]; DWORD pid = 0;
  if (!h || !IsWindowVisible(h) || GetAncestor(h, GA_ROOT) != h ||
      GetWindowThreadProcessId(h, &pid) != scan.finishThreads[i] ||
      pid != scan.o->launched.dwProcessId) return false;
  std::array<wchar_t, 128> name{};
  const auto count = GetClassNameW(h, name.data(), int(name.size()));
  if (count != 6 || wcscmp(name.data(), L"#32770") != 0) return false;
  result.owner = GetWindow(h, GW_OWNER); result.enabled = IsWindowEnabled(h) != FALSE;
  scan.o->check(); return true;
}
const char* finishTopology(SetupScan& scan) {
  if (!scan.captureFinishTopology || scan.dialogs < 2) return "not-applicable";
  if (scan.dialogs > 2) return "many-unclassified";
  if (scan.finishDialogs[0] == scan.finishDialogs[1]) return "unstable";
  std::array<FinishTopologyObservation, 2> a{}, b{};
  for (size_t i = 0; i < a.size(); ++i) if (!readFinishTopology(scan, i, a[i])) return "unstable";
  for (size_t i = 0; i < b.size(); ++i) {
    if (!readFinishTopology(scan, i, b[i]) || a[i].owner != b[i].owner ||
        a[i].enabled != b[i].enabled) return "unstable";
  }
  const bool link0 = a[0].owner == scan.finishDialogs[1], link1 = a[1].owner == scan.finishDialogs[0];
  if (link0 && link1) return "unstable";
  if (!link0 && !link1) return "no-pair-link-observed";
  const size_t modal = link0 ? 0 : 1, primary = 1 - modal;
  return a[modal].enabled && !a[primary].enabled &&
    scan.finishThreads[modal] == scan.finishThreads[primary] ? "owner-linked-modal-like" : "owner-linked-other";
}
std::string setupControlFacts(Owner* o, std::vector<SetupControl>& controls, SetupReadScope scope = SetupReadScope::ordinary, bool captureFinishTopology = false) {
  o->check(); auto root = setupRootFacts(o); need(o->creationSucceeded && o->createdTime, "SETUP_CREATED_PROCESS_REQUIRED");
  controls.clear(); need(controls.capacity() >= 64, "SETUP_CONTROL_STORAGE_REQUIRED");
  SetupScan scan{o, nullptr, 0, 0, &controls}; scan.readScope = scope; scan.captureFinishTopology = captureFinishTopology; const char* reason = "root-exited";
  const char* topology = "not-applicable";
  if (!o->createdExitObserved) {
    SetLastError(0); const BOOL enumerated = EnumWindows(findSetupDialog, reinterpret_cast<LPARAM>(&scan)); const auto error = GetLastError();
    checkSetupScan(scan); if (!enumerated) fail("SETUP_DIALOG_ENUMERATION_UNCONFIRMED", error);
    reason = scan.dialogs == 0 ? "no-root-dialog" : scan.dialogs == 1 ? "sampled" : "ambiguous-root-dialog";
    if (scan.dialogs == 1) {
      setupWindowIdentity(&scan, scan.dialog, scan.thread);
      // EnumChildWindows' return value is unused by Win32. Callback bookkeeping
      // and bracket checks, not that value, determine this sample's validity.
      EnumChildWindows(scan.dialog, sampleSetupChild, reinterpret_cast<LPARAM>(&scan)); checkSetupScan(scan);
      if (scan.passiveTextTimeout) {
        controls.clear(); reason = scope == SetupReadScope::startup ? "startup-text-timeout" : "review-text-timeout";
      }
      setupWindowIdentity(&scan, scan.dialog, scan.thread); need(IsWindowVisible(scan.dialog), "SETUP_DIALOG_CHANGED");
    }
    if (scan.captureFinishTopology && scan.dialogs >= 2) {
      o->check(); (void)setupRootFacts(o); need(!o->createdExitObserved, "SETUP_ROOT_ENDED_DURING_SAMPLE");
      topology = finishTopology(scan);
    }
    o->check(); root = setupRootFacts(o); need(!o->createdExitObserved, "SETUP_ROOT_ENDED_DURING_SAMPLE");
  }
  const bool associated = scan.dialogs == 1 && !o->createdExitObserved;
  std::ostringstream s; s << "{\"root\":" << root << ",\"association\":\"" << (associated ? "owned-root-dialog" : "unassociated")
    << "\",\"reason\":\"" << reason << "\",\"rootWindow\":";
  if (associated) s << "{\"handle\":\"" << reinterpret_cast<uintptr_t>(scan.dialog) << "\",\"pid\":" << o->launched.dwProcessId << ",\"threadId\":" << scan.thread << '}';
  else s << "null";
  if (captureFinishTopology) s << ",\"finishTopology\":\"" << topology << '"';
  s << ",\"controls\":[";
  for (size_t i = 0; i < controls.size(); ++i) { const auto& row = controls[i]; if (i) s << ',';
    s << "{\"handle\":\"" << row.handle << "\",\"pid\":" << row.pid << ",\"threadId\":" << row.thread << ",\"controlId\":" << row.id
      << ",\"className\":\"" << row.className << "\",\"label\":\"" << row.label << "\",\"visible\":" << (row.visible ? "true" : "false")
      << ",\"enabled\":" << (row.enabled ? "true" : "false") << ",\"checkState\":\"" << row.checkState << "\"}";
  }
  s << "],\"consent\":\"unconfirmed\",\"finishActivation\":\"unconfirmed\",\"descendantsObserved\":false,\"atomicSnapshot\":false}"; return s.str();
}
const SetupControl& setupControlById(const std::vector<SetupControl>& controls, int id) {
  const SetupControl* selected = nullptr;
  for (const auto& control : controls) if (control.id == id && control.visible) { need(!selected, "SETUP_ACTION_CONTROL_AMBIGUOUS"); selected = &control; }
  need(selected != nullptr, "SETUP_ACTION_CONTROL_MISSING"); return *selected;
}
const SetupControl& setupNextShape(const std::vector<SetupControl>& controls, size_t phase) {
  constexpr std::array<const char*, 3> pages{{"welcome-body", "application-location", "options-maintenance"}};
  need(phase < pages.size(), "SETUP_NEXT_LIMIT");
  size_t matches = 0, markers = 0;
  for (const auto& row : controls) {
    if (!row.visible || strcmp(row.className, "static") != 0) continue;
    if (strcmp(row.label, pages[phase]) == 0) ++matches;
    for (const auto* marker : pages) if (strcmp(row.label, marker) == 0) ++markers;
    if (strcmp(row.label, "review") == 0) ++markers;
  }
  need(matches == 1 && markers == 1, "SETUP_NEXT_WRONG_PAGE");
  const auto& button = setupControlById(controls, 1);
  need(strcmp(button.className, "button") == 0 && strcmp(button.label, "next") == 0
    && button.enabled, "SETUP_NEXT_BUTTON_NOT_READY");
  return button;
}
std::string setupNextFacts(Owner* o, std::vector<SetupControl>& controls, size_t phase, LocationDispatch* location) {
  o->check();
  (void)setupControlFacts(o, controls);
  need(!o->createdExitObserved, "SETUP_ACTION_ROOT_ENDED");
  const auto& button = setupNextShape(controls, phase);
  HWND buttonWindow = reinterpret_cast<HWND>(button.handle), dialog = GetAncestor(buttonWindow, GA_ROOT);
  SetupScan scan{o, dialog, 0, 1, &controls}; DWORD pid = 0; scan.thread = GetWindowThreadProcessId(dialog, &pid);
  need(scan.thread && pid == o->launched.dwProcessId, "SETUP_ACTION_ROOT_CHANGED");
  setupWindowIdentity(&scan, dialog, scan.thread);
  HWND locationFolder=nullptr; DWORD locationFolderThread=0;
  if (phase == 1) {
    const SetupControl* folder = nullptr;
    for (const auto& row : controls) if (row.visible && row.enabled && strcmp(row.className, "edit") == 0) {
      need(!folder, "SETUP_NEXT_LOCATION_AMBIGUOUS"); folder = &row;
    }
    need(folder != nullptr, "SETUP_NEXT_LOCATION_MISSING");
    auto h = reinterpret_cast<HWND>(folder->handle); locationFolder=h;locationFolderThread=folder->thread;setupWindowIdentity(&scan, h, folder->thread);
    std::array<wchar_t, 256> value{}; DWORD_PTR returned = 0;
    need(SendMessageTimeoutW(h, WM_GETTEXT, value.size(), reinterpret_cast<LPARAM>(value.data()),
      SMTO_BLOCK | SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT, 30, &returned) != 0, "SETUP_NEXT_LOCATION_UNCONFIRMED");
    need(returned > 0 && returned < value.size() - 1 && value[returned] == 0
      && std::wstring(value.data(), size_t(returned)) == o->setupInstallRoot, "SETUP_NEXT_LOCATION_CHANGED");
    setupWindowIdentity(&scan, h, folder->thread);
  }
  if (phase == 2) {
    for (const auto& expected : std::initializer_list<std::pair<const char*, const char*>>{
      {"start-menu-shortcut", "checked"}, {"desktop-shortcut", "unchecked"}, {"launch-choice", "unchecked"}}) {
      size_t matches = 0;
      for (const auto& row : controls)
        if (row.visible && strcmp(row.className, "button") == 0 && strcmp(row.label, expected.first) == 0) {
          need(strcmp(row.checkState, expected.second) == 0, "SETUP_NEXT_NONDEFAULT_OPTIONS"); ++matches;
        }
      need(matches == 1, "SETUP_NEXT_NONDEFAULT_OPTIONS");
    }
  }
  o->check(); (void)setupRootFacts(o);
  need(!o->createdExitObserved, "SETUP_ACTION_ROOT_ENDED");
  setupWindowIdentity(&scan, dialog, scan.thread);
  setupWindowIdentity(&scan, buttonWindow, button.thread);
  need(IsWindowVisible(buttonWindow) && IsWindowEnabled(buttonWindow) &&
    GetDlgCtrlID(buttonWindow) == 1, "SETUP_NEXT_BUTTON_NOT_READY");
  std::array<wchar_t, 32> caption{}; DWORD_PTR returned = 0;
  constexpr UINT flags = SMTO_BLOCK | SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT;
  need(SendMessageTimeoutW(buttonWindow, WM_GETTEXT, caption.size(), reinterpret_cast<LPARAM>(caption.data()),
    flags, 30, &returned) != 0 && returned > 0 && returned < caption.size() - 1 &&
    caption[returned] == 0 && strcmp(setupLabel(caption.data()), "next") == 0, "SETUP_NEXT_BUTTON_CHANGED");
  setupWindowIdentity(&scan, buttonWindow, button.thread);
  // Diagnostic Next phase 1 is LocationLeave: shipping code synchronously
  // ExecWaits its packaged probe worker before returning. The separate
  // controlled native precursor proved 1s nonreturn vs 3s actual return.
  // Preserve Welcome/Options and formal Review/Finish action bounds.
  // The separate diagnostic host/readiness deadline is not an action timeout.
  const UINT messageBudget = phase == 1 ? 3000 : 1000;
  SetLastError(ERROR_SUCCESS);
  const auto recheck=[&](){
    o->check();(void)setupRootFacts(o);need(!o->createdExitObserved,"SETUP_ACTION_ROOT_ENDED");
    setupWindowIdentity(&scan,dialog,scan.thread);setupWindowIdentity(&scan,buttonWindow,button.thread);
    need(IsWindowVisible(buttonWindow)&&IsWindowEnabled(buttonWindow)&&GetDlgCtrlID(buttonWindow)==1,"SETUP_NEXT_BUTTON_NOT_READY");
    std::array<wchar_t,32> cap{};DWORD_PTR got=0;
    need(SendMessageTimeoutW(buttonWindow,WM_GETTEXT,cap.size(),reinterpret_cast<LPARAM>(cap.data()),flags,30,&got)!=0&&got>0&&got<cap.size()-1&&cap[got]==0&&strcmp(setupLabel(cap.data()),"next")==0,"SETUP_NEXT_BUTTON_CHANGED");
    need(locationFolder!=nullptr,"SETUP_NEXT_LOCATION_MISSING");setupWindowIdentity(&scan,locationFolder,locationFolderThread);
    std::array<wchar_t,256> text{};got=0;need(SendMessageTimeoutW(locationFolder,WM_GETTEXT,text.size(),reinterpret_cast<LPARAM>(text.data()),flags,30,&got)!=0&&got>0&&got<text.size()-1&&text[got]==0&&std::wstring(text.data(),size_t(got))==o->setupInstallRoot,"SETUP_NEXT_LOCATION_CHANGED");
    setupWindowIdentity(&scan,locationFolder,locationFolderThread);setupWindowIdentity(&scan,buttonWindow,button.thread);
  };
  const auto sent = phase==1 ? (need(location!=nullptr,"LOCATION_WITNESS_REQUIRED"), dispatchLocationOnce(o,*location,buttonWindow,flags,returned,recheck)) : SendMessageTimeoutW(buttonWindow, BM_CLICK, 0, 0, flags, messageBudget, &returned);
  if (!sent) fail("SETUP_NEXT_MESSAGE_UNCONFIRMED", GetLastError()); // no retry / no inferred acknowledgement
  o->check();
  return "{\"action\":\"next\",\"phase\":" + std::to_string(phase) +
    ",\"messageReturned\":true,\"root\":" + setupRootFacts(o) + (location ? ",\"locationWitness\":" + locationProjection(*location) : "") + "}";
}
std::wstring setupPrivateControlText(SetupScan& scan, const SetupControl& control, bool readonlyEdit) {
  HWND h = reinterpret_cast<HWND>(control.handle); setupWindowIdentity(&scan, h, control.thread);
  need(IsWindowVisible(h) && IsWindowEnabled(h), "SETUP_ACTION_CONTROL_NOT_READY");
  if (readonlyEdit) {
    need(strcmp(control.className, "edit") == 0, "SETUP_ACTION_EDIT_REQUIRED");
    SetLastError(0); const auto style = GetWindowLongPtrW(h, GWL_STYLE); need((style || GetLastError() == 0) && (style & ES_READONLY), "SETUP_ACTION_READONLY_EDIT_REQUIRED");
  } else {
    need(strcmp(control.className, "static") == 0, "SETUP_ACTION_CHOICES_REQUIRED");
    SetLastError(0); const auto style = GetWindowLongPtrW(h, GWL_STYLE); need(style || GetLastError() == 0, "SETUP_ACTION_CHOICES_STYLE_UNCONFIRMED");
    const auto type = style & SS_TYPEMASK;
    need(type == SS_LEFT || type == SS_CENTER || type == SS_RIGHT || type == SS_SIMPLE || type == SS_LEFTNOWORDWRAP, "SETUP_ACTION_CHOICES_TEXT_REQUIRED");
  }
  std::array<wchar_t, 256> value{}; DWORD_PTR returned = 0;
  SetLastError(ERROR_SUCCESS);
  if (!SendMessageTimeoutW(h, WM_GETTEXT, value.size(), reinterpret_cast<LPARAM>(value.data()),
      SMTO_BLOCK | SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT, reviewControlReadMs, &returned))
    fail("SETUP_ACTION_TEXT_UNCONFIRMED", GetLastError());
  need(returned > 0 && returned < value.size() - 1 && value[returned] == 0, "SETUP_ACTION_TEXT_BOUND");
  setupWindowIdentity(&scan, h, control.thread); return std::wstring(value.data(), size_t(returned));
}
std::string setupActionFacts(Owner* o, std::vector<SetupControl>& controls, bool finish) {
  o->check(); need(o->setupInstallPlan, "SETUP_INSTALL_PLAN_REQUIRED");
  (void)setupControlFacts(o, controls, finish ? SetupReadScope::ordinary : SetupReadScope::reviewAction);
  need(!o->createdExitObserved, "SETUP_ACTION_ROOT_ENDED");
  const auto& button = setupControlById(controls, 1); need(strcmp(button.className, "button") == 0 && button.enabled, "SETUP_ACTION_BUTTON_NOT_READY");
  need(strcmp(button.label, finish ? "finish" : "install") == 0, "SETUP_ACTION_BUTTON_MISMATCH");
  HWND buttonWindow = reinterpret_cast<HWND>(button.handle); HWND dialog = GetAncestor(buttonWindow, GA_ROOT);
  SetupScan scan{o, dialog, 0, 1, &controls}; DWORD pid = 0; scan.thread = GetWindowThreadProcessId(dialog, &pid);
  need(scan.thread && pid == o->launched.dwProcessId, "SETUP_ACTION_ROOT_CHANGED"); setupWindowIdentity(&scan, dialog, scan.thread);
  if (!finish) {
    const auto& application = setupControlById(controls, 61001); const auto& choices = setupControlById(controls, 61002);
    const auto target = setupPrivateControlText(scan, application, true); need(eq(target, o->setupInstallRoot), "SETUP_ACTION_TARGET_MISMATCH");
    const auto text = setupPrivateControlText(scan, choices, false);
    need(text == L"Start menu: Yes    Desktop: Yes    Launch: No" || text == L"Start menu: Yes    Desktop: No    Launch: No"
      || text == L"Start menu: No    Desktop: Yes    Launch: No" || text == L"Start menu: No    Desktop: No    Launch: No", "SETUP_ACTION_LAUNCH_CHOICE_MISMATCH");
    bool review = false; for (const auto& row : controls) review = review || (row.visible && strcmp(row.label, "review") == 0); need(review, "SETUP_ACTION_REVIEW_REQUIRED");
  }
  // Read-only cap issuance cannot be upgraded here. The fixed root/op/launch
  // checks are repeated by shipping ReviewLeave and Apply before consent/worker.
  o->check(); (void)setupRootFacts(o); need(!o->createdExitObserved, "SETUP_ACTION_ROOT_ENDED");
  setupWindowIdentity(&scan, dialog, scan.thread); setupWindowIdentity(&scan, buttonWindow, button.thread);
  need(SetPropW(dialog, L"DiagnosticHub.SetupObserver.v1", reinterpret_cast<HANDLE>(uintptr_t(finish ? 2 : 1))) != FALSE, "SETUP_OBSERVER_ENABLE_UNCONFIRMED");
  o->check(); (void)setupRootFacts(o); need(!o->createdExitObserved, "SETUP_ACTION_ROOT_ENDED");
  setupWindowIdentity(&scan, buttonWindow, button.thread); need(IsWindowVisible(buttonWindow) && IsWindowEnabled(buttonWindow), "SETUP_ACTION_BUTTON_NOT_READY");
  auto& attempted = finish ? o->setupFinishMessageAttempted : o->setupReviewMessageAttempted;
  auto& returned = finish ? o->setupFinishMessageReturned : o->setupReviewMessageReturned;
  attempted = true; DWORD_PTR result = 0;
  const auto sent = SendMessageTimeoutW(buttonWindow, BM_CLICK, 0, 0, SMTO_BLOCK | SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT, 1000, &result);
  returned = sent != 0; // Adopt the message outcome before cancellation/status checks.
  need(returned, "SETUP_ACTION_MESSAGE_UNCONFIRMED"); o->check();
  std::ostringstream s; s << "{\"action\":\"" << (finish ? "finish" : "review-install")
    << "\",\"messageAttempted\":true,\"messageReturned\":true,\"observerReportingEnabled\":true,\"root\":" << setupRootFacts(o) << '}'; return s.str();
}
std::string setupCallbackFacts(Owner* o) {
  need(o->setupInstallPlan, "SETUP_INSTALL_PLAN_REQUIRED"); (void)drainStdio(o);
  constexpr std::array<const char*, 6> tokens{{"DIAGNOSTIC_HUB_SETUP_REVIEW_LEAVE_V1\r\n", "DIAGNOSTIC_HUB_SETUP_INSTALL_WORKER_OK_V1\r\n", "DIAGNOSTIC_HUB_SETUP_FINISH_LEAVE_V1\r\n", "DIAGNOSTIC_HUB_SETUP_INSTALL_WORKER_STATUS_NOT_ZERO_V1\r\n", "DIAGNOSTIC_HUB_SETUP_INSTALL_WORKER_RESPONSE_NOT_OK_V1\r\n", "DIAGNOSTIC_HUB_SETUP_INSTALL_WORKER_BOTH_V1\r\n"}};
  constexpr std::array<const char*, 6> events{{"review-leave", "install-worker-ok", "finish-leave", "install-worker-status-not-zero", "install-worker-response-not-ok", "install-worker-both"}};
  std::array<bool, 6> reported{}; bool unknown = o->standardOutput.overflow || o->standardOutput.readFailed;
  constexpr const char* detailPrefix = "HUB_SETUP_WORKER_DETAIL_V1 ";
  constexpr const char* detailPrefixBase = "HUB_SETUP_WORKER_DETAIL_V1";
  constexpr std::array<const char*, 3> launchClasses{{"launch-error", "exit-zero", "exit-nonzero"}};
  constexpr std::array<const char*, 8> responseClasses{{"unconfirmed", "not-visible", "unbound", "mismatch", "ambiguous", "current-invalid", "current-not-ok", "current-ok"}};
  constexpr std::array<const char*, 79> stageClasses{{"unknown", "platform-elevation", "profile-singleton", "ready", "context", "transaction", "post-transaction", "response-write", "txn-review", "txn-lock", "txn-recheck", "txn-space", "txn-verify-source", "txn-uninstaller", "txn-stage-meta", "txn-copy", "txn-verify-stage", "txn-activate", "txn-integrate", "txn-release", "lock-parent", "lock-work", "lock-existing", "lock-owner-live", "lock-stale-remove", "lock-identity", "lock-create", "lock-write", "lock-sync", "lock-close", "identity-root", "identity-image", "identity-spawn", "identity-timeout", "identity-nonzero", "identity-query", "identity-module", "identity-time", "identity-serialize", "identity-nonjson", "identity-shape", "identity-pid", "identity-path", "identity-time-reply", "identity-absent", "identity-self-path", "identity-lock-serialize", "txn-recheck-busy-query", "txn-recheck-busy-timeout", "txn-recheck-busy-json", "txn-recheck-busy-paths", "txn-recheck-busy-uninspectable", "txn-recheck-busy-compare", "txn-recheck-busy-live", "txn-recheck-probe", "txn-recheck-token", "txn-recheck-recovery", "txn-recheck-owned", "txn-recheck-inventory", "txn-int-prior", "txn-int-shortcut-read", "txn-int-shortcut-remove", "txn-int-shortcut-parent", "txn-int-shortcut-ancestry", "txn-int-shortcut-write", "txn-int-shortcut-digest", "txn-int-shortcut-save", "txn-int-reg-read", "txn-int-reg-write", "txn-int-reg-save", "txn-int-final-owner", "txn-reg-key", "txn-reg-root", "txn-reg-image", "txn-reg-spawn", "txn-reg-timeout", "txn-reg-nonzero", "txn-reg-json", "txn-reg-conflict"}};
  unsigned detailCount = 0; bool detailConflict = false, detailPartial = false;
  const char* detailLaunch = "unknown"; const char* detailResponse = "unknown"; const char* detailStage = "unknown";
  auto detailToken = [&](const std::string& frame, bool partial) {
    bool recognized = false;
    for (auto launch : launchClasses) for (size_t r = 0; r < responseClasses.size(); ++r)
      for (size_t st = 0; st < stageClasses.size(); ++st) {
        if (r < 6 && st != 0) continue; // Unknown stage for any unbound/invalid response.
        const auto token = std::string(detailPrefix) + launch + " " + responseClasses[r] + " " + stageClasses[st] + "\r\n";
        if (partial ? token.compare(0, frame.size(), frame) == 0 : token == frame) {
          recognized = true;
          if (!partial) {
            ++detailCount;
            if (detailCount != 1 || !(reported[3] || reported[4] || reported[5]) || reported[1] || reported[2])
              detailConflict = true;
            detailLaunch = launch; detailResponse = responseClasses[r]; detailStage = stageClasses[st];
          }
        }
      }
    return recognized;
  };
  std::array<size_t, 3> frameEvents{}, frameOffsets{}, frameLengths{}; size_t frameCount = 0;
  const std::string bytes(reinterpret_cast<const char*>(o->standardOutput.bytes.data()), o->standardOutput.used);
  size_t at = 0;
  while (at < bytes.size()) {
    const auto end = bytes.find('\n', at);
    if (end == std::string::npos) {
      bool prefix = false; const auto tail = bytes.substr(at);
      for (const auto* token : tokens) prefix = prefix || std::string(token).compare(0, tail.size(), tail) == 0;
      const auto detailPrefixText = std::string(detailPrefix);
      if (detailPrefixText.compare(0, tail.size(), tail) == 0 || tail.compare(0, detailPrefixText.size(), detailPrefixText) == 0) {
        detailPartial = true;
        prefix = prefix || detailToken(tail, true);
      }
      unknown = unknown || !prefix || o->standardOutput.eof; break;
    }
    bool recognized = false;
    for (size_t i = 0; i < tokens.size(); ++i) if (bytes.compare(at, end + 1 - at, tokens[i]) == 0) {
      if (!reported[i] && i < 3) { need(frameCount < frameEvents.size(), "SETUP_CALLBACK_FRAME_LIMIT"); frameEvents[frameCount] = i; frameOffsets[frameCount] = at; frameLengths[frameCount] = end + 1 - at; ++frameCount; }
      reported[i] = true; recognized = true;
    }
    if (!recognized && bytes.compare(at, std::string(detailPrefixBase).size(), detailPrefixBase) == 0) {
      recognized = detailToken(bytes.substr(at, end + 1 - at), false);
      if (!recognized) detailConflict = true;
    }
    unknown = unknown || !recognized; at = end + 1;
  }
  const unsigned failureCount = unsigned(reported[3]) + unsigned(reported[4]) + unsigned(reported[5]);
  detailConflict = detailConflict || (detailCount && (failureCount != 1 || reported[1] || reported[2])) || (detailPartial && detailCount);
  const char* detailStatus = detailConflict ? "conflicting" : detailPartial ? "pending" : detailCount == 1 ? (unknown ? "unconfirmed" : "reported") : "not-reported";
  if (detailConflict || detailPartial || unknown) { detailLaunch = "unknown"; detailResponse = "unknown"; detailStage = "unknown"; }
  const char* failureReport = detailConflict || failureCount > 1 || (failureCount && reported[1]) ? "conflicting" :
    reported[3] ? "status-not-zero" : reported[4] ? "response-not-ok" : reported[5] ? "both" : "not-reported";
  const bool any = reported[0] || reported[1] || reported[2] || failureCount != 0;
  unknown = unknown || detailConflict || (o->standardOutput.eof && !any);
  std::ostringstream s; s << "{\"root\":" << setupRootFacts(o)
    << ",\"reviewMessageAttempted\":" << (o->setupReviewMessageAttempted ? "true" : "false") << ",\"reviewMessageReturned\":" << (o->setupReviewMessageReturned ? "true" : "false")
    << ",\"finishMessageAttempted\":" << (o->setupFinishMessageAttempted ? "true" : "false") << ",\"finishMessageReturned\":" << (o->setupFinishMessageReturned ? "true" : "false")
    << ",\"reviewLeaveReported\":" << (reported[0] ? "true" : "false") << ",\"installWorkerOkReported\":" << (reported[1] ? "true" : "false")
    << ",\"installWorkerFailureReport\":\"" << failureReport << '"'
    << ",\"installWorkerDetailStatus\":\"" << detailStatus << '"'
    << ",\"installWorkerLaunchClass\":\"" << detailLaunch << '"'
    << ",\"installWorkerResponseClass\":\"" << detailResponse << '"'
    << ",\"installWorkerStageClass\":\"" << detailStage << '"'
    << ",\"finishLeaveReported\":" << (reported[2] ? "true" : "false") << ",\"streamStatus\":\"" << (unknown ? "unconfirmed" : any ? "reported" : "pending")
    << "\",\"stdoutEOF\":" << (o->standardOutput.eof ? "true" : "false") << ",\"stderrEOF\":" << (o->standardError.eof ? "true" : "false")
    << ",\"reporterAuthenticated\":false,\"consent\":\"unconfirmed\",\"finishActivation\":\"unconfirmed\",\"installationObserved\":false,\"reportedFrames\":[";
  for (size_t i = 0; i < frameCount; ++i) {
    const auto offset = frameOffsets[i], length = frameLengths[i];
    need(offset <= o->standardOutput.used && length <= o->standardOutput.used - offset, "SETUP_CALLBACK_FRAME_BOUND");
    if (i) s << ',';
    // Encode the actual first matched capture slice, not a token reconstructed
    // from its flag. The caller-owned original survives native-owner collection.
    s << "{\"event\":\"" << events[frameEvents[i]] << "\",\"offset\":" << offset << ",\"base64\":\"" << base64(o->standardOutput.bytes.data() + offset, length) << "\"}";
  }
  s << "]}"; return s.str();
}
void launchSetup(Owner* o) {
  o->check(); need(o->setupOnly && o->pins, "SETUP_PIN_REQUIRED");
  need(o->hostCreateAcknowledged && o->hostReferenceAcknowledged && o->hostHookRegistered && !o->hostReleaseSubmitted && !o->hostEnvironmentClosing.load(), "HOST_LIFETIME_REFERENCE_REQUIRED");
  std::array<wchar_t, 64> volume{}; if (!GetVolumeNameForVolumeMountPointW(o->root.substr(0, 3).c_str(), volume.data(), DWORD(volume.size()))) fail("SETUP_DRIVE_MAPPING");
  need(eq(volume.data(), o->volumeRoot), "SETUP_DRIVE_MAPPING_CHANGED");
  need(sameId(fileId(o->setupFile.handle, false), o->setupFile.id), "SETUP_PIN_CHANGED");
  const auto guidExecutable = o->rootGuid + L"\\" + o->setupFile.relative;
  const auto dosExecutable = o->root + L"\\" + o->setupFile.relative;
  auto executable = guidExecutable;
  auto cwd = o->rootGuid;
  {
    if (o->setupCanaryMode)
      need(!o->setupInstallPlan && o->setupFile.relative == L"where.exe", "SETUP_CANARY_FIXED_IMAGE");
    else
      need(o->setupFile.relative == L"Diagnostic-Hub-Windows-x64-Setup.exe", "SETUP_FIXED_IMAGE");
    // CreateProcessW rejected the volume-GUID image spelling with 87 in both
    // observed cwd modes. Use the independently pinned DOS name for actual Setup.
    need(o->rootGuid.size() > o->volumeRoot.size() && eq(o->rootGuid.substr(0, o->volumeRoot.size()), o->volumeRoot)
      && o->rootGuid.substr(o->volumeRoot.size()) == o->root.substr(3), "SETUP_LAUNCH_PATH_ALIAS");
    const auto dosRootHandle = openPinned(o, o->root, true);
    const auto dosFileHandle = openPinned(o, dosExecutable, false);
    need(eq(finalPath(dosRootHandle), o->rootGuid) && sameId(fileId(dosRootHandle, true), o->rootId)
      && eq(finalPath(dosFileHandle), guidExecutable) && sameId(fileId(dosFileHandle, false), o->setupFile.id),
      "SETUP_LAUNCH_DOS_IDENTITY");
    if (!o->setupCanaryMode || o->setupCanaryMode == 3 || o->setupCanaryMode == 4) executable = dosExecutable;
    if (o->setupCanaryMode == 2 || o->setupCanaryMode == 4) cwd = o->root;
  }
  const auto command = L"\"" + executable + L"\" /NOLAUNCH" +
    (o->setupInstallPlan || o->setupCanaryMode ? L" /OBSERVEINSTALLROOT=\"" + o->setupInstallRoot + L"\"" : L"");
  need(command.size() < 1024 && cwd.size() < MAX_PATH, "SETUP_COMMAND_BOUND");
  o->launchCommand.assign(command.begin(), command.end()); o->launchCommand.push_back(0); o->launchCwd = cwd;
  o->setupLaunchPhase = "environment";
  o->launchEnvironment.clear();
  // The stock NSIS x64 check reads PROCESSOR_ARCHITEW6432, then
  // PROCESSOR_ARCHITECTURE. This explicit environment has no automatic
  // inheritance; include the actual checked x64 host architecture.
  SYSTEM_INFO nativeSystem{};
  GetNativeSystemInfo(&nativeSystem);
  need(nativeSystem.wProcessorArchitecture == PROCESSOR_ARCHITECTURE_AMD64, "SETUP_NATIVE_ARCHITECTURE_UNCONFIRMED");
  // Fixed inherited profile/system entries only; no Node/Electron mode or caller environment port.
  for (const auto* name : {L"APPDATA", L"LOCALAPPDATA", L"PROCESSOR_ARCHITECTURE", L"SystemRoot", L"TEMP", L"TMP", L"USERPROFILE", L"WINDIR"}) {
    std::array<wchar_t, 1024> value{}; const auto size = GetEnvironmentVariableW(name, value.data(), DWORD(value.size()));
    need(size > 0 && size < value.size(), "SETUP_ENVIRONMENT_UNAVAILABLE");
    if (wcscmp(name, L"PROCESSOR_ARCHITECTURE") == 0)
      need(size == 5 && wcscmp(value.data(), L"AMD64") == 0, "SETUP_PARENT_ARCHITECTURE_UNCONFIRMED");
    o->launchEnvironment.insert(o->launchEnvironment.end(), name, name + wcslen(name)); o->launchEnvironment.push_back(L'=');
    o->launchEnvironment.insert(o->launchEnvironment.end(), value.data(), value.data() + size); o->launchEnvironment.push_back(0);
  }
  o->launchEnvironment.push_back(0); need(o->launchEnvironment.size() <= 8192, "SETUP_ENVIRONMENT_BOUND");
  o->setupLaunchPhase = "token";
  need(o->handleSlots + 10 <= o->handles.size(), "HANDLE_SLOT_LIMIT"); fitToken(o);
  o->setupLaunchPhase = "stdio";
  o->createdProcess = &o->slot(); o->createdThread = &o->slot(); prepareStdio(o);
  need(sameId(fileId(o->setupFile.handle, false), o->setupFile.id), "SETUP_PIN_CHANGED");
  STARTUPINFOEXW startup{}; startup.StartupInfo.cb = sizeof(startup); startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
  startup.StartupInfo.hStdInput = o->stdinReader->handle; startup.StartupInfo.hStdOutput = o->standardOutput.writer->handle; startup.StartupInfo.hStdError = o->standardError.writer->handle; startup.lpAttributeList = o->attributes;
  o->check(); need(o->hostReferenceAcknowledged && !o->hostEnvironmentClosing.load(), "HOST_LIFETIME_REFERENCE_REQUIRED");
  o->setupLaunchPhase = "win32-create";
  o->creationAttempted = true;
  const BOOL ok = CreateProcessW(executable.c_str(), o->launchCommand.data(), nullptr, nullptr, TRUE, CREATE_UNICODE_ENVIRONMENT | EXTENDED_STARTUPINFO_PRESENT, o->launchEnvironment.data(), o->launchCwd.c_str(), &startup.StartupInfo, &o->launched);
  const auto error = ok ? 0 : GetLastError();
  o->createdProcess->handle = o->launched.hProcess; o->createdThread->handle = o->launched.hThread;
  o->createdProcess->acquired = ok && o->launched.hProcess && o->launched.hProcess != INVALID_HANDLE_VALUE;
  o->createdThread->acquired = ok && o->launched.hThread && o->launched.hThread != INVALID_HANDLE_VALUE;
  o->creationReturned = true; o->creationSucceeded = ok != FALSE;
  if (!ok) o->note({"CREATE_PROCESS_FAILED_RETAINED", error});
  if (ok) o->setupLaunchPhase = "handle-adoption";
  deleteAttributes(o); const bool in = closeLease(o, o->stdinReader), out = closeLease(o, o->standardOutput.writer), err = closeLease(o, o->standardError.writer);
  need(in && out && err, "STDIO_CHILD_COPY_CLOSE_UNCONFIRMED"); if (!ok) fail("CREATE_PROCESS_FAILED_RETAINED", error);
  need(o->createdProcess->acquired && o->createdThread->acquired, "CREATION_OUTPUT_UNCONFIRMED"); o->check();
  if (!o->setupCanaryMode) {
    // Verify the returned process's named image before driving any UI. This
    // checks its current path and retained file identity, not loaded page bytes.
    std::array<wchar_t, 1024> liveName{}; DWORD liveCapacity = DWORD(liveName.size());
    if (!QueryFullProcessImageNameW(o->launched.hProcess, 0, liveName.data(), &liveCapacity))
      fail("SETUP_CREATED_IMAGE_QUERY");
    need(liveCapacity > 0 && liveCapacity < liveName.size()
      && eq(std::wstring(liveName.data(), liveCapacity), dosExecutable), "SETUP_CREATED_IMAGE_PATH");
    const auto liveNamedHandle = openPinned(o, dosExecutable, false);
    need(eq(finalPath(liveNamedHandle), guidExecutable) && sameId(fileId(liveNamedHandle, false), o->setupFile.id),
      "SETUP_CREATED_IMAGE_IDENTITY");
  }
  o->setupLaunchPhase = "root-sample";
}
struct OwnedWindowScan {
  Owner* o; DWORD pid; std::vector<OwnedWindow>* rows;
  bool cancelled = false, overflow = false, changed = false, callbackFailed = false;
};
BOOL CALLBACK enumerateOwned(HWND h, LPARAM raw) noexcept {
  auto* scan = reinterpret_cast<OwnedWindowScan*>(raw);
  try {
    if (scan->o->cancelled.load()) { scan->cancelled = true; return FALSE; }
    DWORD pid = 0; const DWORD thread = GetWindowThreadProcessId(h, &pid);
    if (!h || !thread || !pid) { scan->changed = true; return FALSE; }
    if (pid != scan->pid) return TRUE;
    if (scan->rows->size() >= 128) { scan->overflow = true; return FALSE; }
    const auto handle = reinterpret_cast<uintptr_t>(h);
    for (const auto& row : *scan->rows) if (row.handle == handle) { scan->changed = true; return FALSE; }
    const bool visible = IsWindowVisible(h) != FALSE, minimized = IsIconic(h) != FALSE;
    DWORD afterPid = 0; const DWORD afterThread = GetWindowThreadProcessId(h, &afterPid);
    if (afterPid != pid || afterThread != thread) { scan->changed = true; return FALSE; }
    scan->rows->push_back({handle, pid, thread, visible, minimized});
    return TRUE;
  } catch (...) {
    scan->callbackFailed = true;
    if (!scan->o->primaryException) scan->o->primaryException = std::current_exception();
    scan->o->note({"OWNED_WINDOW_CALLBACK_UNCONFIRMED", 0});
    return FALSE;
  }
}
std::string ownedWindowFacts(Owner* o, std::vector<OwnedWindow>& rows) {
  o->check();
  need(o->creationSucceeded && o->createdTime && o->createdProcess && o->createdThread
    && o->createdProcess->acquired && o->createdThread->acquired
    && !o->createdProcess->closeAttempted && !o->createdThread->closeAttempted, "OWNED_WINDOW_PROCESS_REQUIRED");
  const auto process = o->createdProcess->handle;
  need(process == o->launched.hProcess && GetProcessId(process) == o->launched.dwProcessId, "OWNED_WINDOW_PROCESS_ID");
  need(WaitForSingleObject(process, 0) == WAIT_TIMEOUT, "OWNED_WINDOW_PROCESS_NOT_LIVE");
  FILETIME creation{}, exit{}, kernel{}, user{};
  if (!GetProcessTimes(process, &creation, &exit, &kernel, &user)) fail("OWNED_WINDOW_PROCESS_TIMES");
  need(ticks(creation) == o->createdTime, "OWNED_WINDOW_CREATION_CHANGED");
  need(rows.capacity() >= 128, "OWNED_WINDOW_STORAGE_REQUIRED"); rows.clear();
  OwnedWindowScan scan{o, o->launched.dwProcessId, &rows}; SetLastError(0);
  const BOOL ok = EnumWindows(enumerateOwned, reinterpret_cast<LPARAM>(&scan));
  const DWORD enumerationError = ok ? 0 : GetLastError();
  if (scan.cancelled) fail("CANCELLED_RETAINED", 0);
  if (scan.callbackFailed) { need(bool(o->primaryException), "OWNED_WINDOW_CALLBACK_UNCONFIRMED"); std::rethrow_exception(o->primaryException); }
  need(!scan.overflow && !scan.changed, "OWNED_WINDOW_OBSERVATION_UNCONFIRMED");
  if (!ok) fail("OWNED_WINDOW_ENUMERATION_FAILED", enumerationError);
  o->check();
  need(WaitForSingleObject(process, 0) == WAIT_TIMEOUT && GetProcessId(process) == scan.pid, "OWNED_WINDOW_PROCESS_ENDED");
  if (!GetProcessTimes(process, &creation, &exit, &kernel, &user)) fail("OWNED_WINDOW_PROCESS_TIMES");
  need(ticks(creation) == o->createdTime, "OWNED_WINDOW_CREATION_CHANGED");
  // Bracketed root/window samples do not pin HWNDs, establish interaction, or
  // impose an absolute wall-clock bound on the synchronous user32 call.
  std::ostringstream s; s << "{\"pid\":" << scan.pid << ",\"creationTime100ns\":\"" << o->createdTime
    << "\",\"rootLiveBefore\":true,\"rootLiveAfter\":true,\"windows\":[";
  for (size_t i = 0; i < rows.size(); ++i) { const auto& row = rows[i]; if (i) s << ',';
    s << "{\"handle\":\"" << row.handle << "\",\"pid\":" << row.pid << ",\"threadId\":" << row.thread
      << ",\"visible\":" << (row.visible ? "true" : "false") << ",\"minimized\":" << (row.minimized ? "true" : "false") << '}'; }
  s << "]}"; return s.str();
}
constexpr size_t interfaceRowLimit = 4096;
void freeKnownInterfaceTable(Owner* o) {
  // This is only the documented successful GetIfTable2 allocation, never an
  // error output. A submitted free is never repeated after uncertain return.
  if (!o->interfaceTable || !o->interfaceSucceeded || o->interfaceOutputUnknown || o->interfaceFreeSubmitted) return;
  o->interfaceFreeSubmitted = true;
  FreeMibTable(o->interfaceTable);
  o->interfaceFreeReturned = true; // VOID API: normal call return, not an independent memory probe.
  o->interfaceTable = nullptr;
}
std::string interfaceStatusFacts(Owner* o) {
  o->check();
  need(o->interfaceSubmitted && !o->interfaceCallReturned && !o->interfaceTable, "INTERFACE_OPERATION_NOT_FRESH");
  const auto status = GetIfTable2(&o->interfaceTable);
  o->interfaceCallReturned = true;
  if (status != NO_ERROR) {
    o->interfaceOutputUnknown = true;
    fail("INTERFACE_TABLE_UNCONFIRMED", status); // Do not dereference/free any error output.
  }
  if (!o->interfaceTable) { o->interfaceOutputUnknown = true; fail("INTERFACE_TABLE_MISSING", 0); }
  o->interfaceSucceeded = true; // Adopt known allocated success before cancellation/validation.
  o->check();
  const size_t rows = o->interfaceTable->NumEntries;
  need(rows <= interfaceRowLimit, "INTERFACE_ROW_LIMIT");
  need(rows <= (std::numeric_limits<size_t>::max() - offsetof(MIB_IF_TABLE2, Table)) / sizeof(MIB_IF_ROW2), "INTERFACE_TABLE_SPAN_OVERFLOW");
  const size_t span = offsetof(MIB_IF_TABLE2, Table) + rows * sizeof(MIB_IF_ROW2);
  need(reinterpret_cast<uintptr_t>(o->interfaceTable) <= std::numeric_limits<uintptr_t>::max() - span, "INTERFACE_TABLE_ADDRESS_OVERFLOW");
  std::array<size_t, 8> counts{};
  size_t loopback = 0;
  for (size_t i = 0; i < rows; ++i) {
    o->check();
    // SDK indexing honors MIB_IF_TABLE2/MIB_IF_ROW2 alignment; no packed-byte walk.
    const auto& row = o->interfaceTable->Table[i];
    if (row.Type == IF_TYPE_SOFTWARE_LOOPBACK) ++loopback;
    const auto state = static_cast<unsigned>(row.OperStatus);
    ++counts[state >= 1 && state <= 7 ? state - 1 : 7];
  }
  o->check();
  freeKnownInterfaceTable(o);
  o->check();
  std::ostringstream result;
  result << "{\"scope\":\"collector-interface-snapshot\",\"rowLimit\":" << interfaceRowLimit
    << ",\"rows\":" << rows << ",\"loopbackRows\":" << loopback
    << ",\"upRows\":" << counts[0] << ",\"downRows\":" << counts[1]
    << ",\"testingRows\":" << counts[2] << ",\"unknownRows\":" << counts[3]
    << ",\"dormantRows\":" << counts[4] << ",\"notPresentRows\":" << counts[5]
    << ",\"lowerLayerDownRows\":" << counts[6] << ",\"otherStatusRows\":" << counts[7]
    << ",\"tableFreeReturned\":true,\"allCompartmentsObserved\":false,\"intervalObserved\":false"
    << ",\"machineOffline\":false,\"installerObserved\":false,\"releaseAcceptance\":false}";
  return result.str();
}
void requireCreatedTerminal(Owner* o) {
  need(!o->pipeAcquisitionUnknown && !o->attributeAcquisitionUnknown, "STDIO_ACQUISITION_UNCONFIRMED");
  need(!o->creationAttempted || o->creationReturned, "CREATION_RETURN_UNKNOWN");
  if (o->creationSucceeded) {
    need(o->createdProcess && o->createdProcess->acquired && o->createdThread && o->createdThread->acquired, "CREATION_HANDLE_CUSTODY_UNKNOWN");
    need(WaitForSingleObject(o->launched.hProcess, 0) == WAIT_OBJECT_0, "CREATED_PROCESS_STILL_LIVE_OR_UNKNOWN");
    need(parentChildCopiesClosed(o) && o->standardOutput.eof && o->standardError.eof, "STDIO_EOF_REQUIRED");
    o->createdExitObserved = true;
  } else need(!o->launched.hProcess && !o->launched.hThread, "CREATION_OUTPUT_UNCONFIRMED");
}
// This closes only handles opened by this observer. It never closes a window,
// terminates a process, waits for descendants, or retries an unacknowledged close.
std::string releaseFacts(Owner* o, bool owned) {
  const bool hostComplete = !o->hostAcquireSubmitted || (o->hostReleaseAcknowledged && o->hostFinalizerAcknowledged && !o->hostEnvironmentClosing.load() && !o->hostLifetimeUnknown);
  const bool complete = o->released && (!owned || hostComplete);
  std::ostringstream s; s << "{\"" << (owned ? "ownedHandlesClosed" : "readHandlesClosed") << "\":" << (o->released ? "true" : "false") << ",\"retainedUnknown\":" << (complete ? "false" : "true") << ",\"closedCount\":" << o->releaseClosedCount << ",\"totalCount\":" << o->releaseTotalCount << ",\"processOwnership\":false,\"physicalDescendantClosure\":false,\"releaseAcceptance\":false";
  if (owned) s << ",\"hostLifetimeAcquisitionSubmitted\":" << (o->hostAcquireSubmitted ? "true" : "false")
    << ",\"hostLifetimeReleaseAcknowledged\":" << (o->hostReleaseAcknowledged ? "true" : "false")
    << ",\"hostLifetimeFinalizerObserved\":" << (o->hostFinalizerObserved ? "true" : "false")
    << ",\"hostLifetimeFinalizerAcknowledged\":" << (o->hostFinalizerAcknowledged ? "true" : "false")
    << ",\"hostEnvironmentClosing\":" << (o->hostEnvironmentClosing.load() ? "true" : "false");
  s << '}'; return s.str();
}
std::string releaseHandles(Owner* o, bool owned = false) {
  if (owned) requireCreatedTerminal(o); else need(!o->launchReserved && !o->hostAcquireSubmitted, "OWNED_LAUNCH_RELEASE_REQUIRED");
  deleteAttributes(o);
  freeKnownInterfaceTable(o);
  for (auto& state : o->crypto) {
    if (state->hash && state->hashAcquired && !state->hashCloseAttempted) { state->hashCloseAttempted = true; auto status = BCryptDestroyHash(state->hash); if (status == 0) state->hash = nullptr; else o->closeErrors.push_back(static_cast<DWORD>(status)); }
    if (!state->hash && state->algorithm && state->providerAcquired && !state->providerCloseAttempted) { state->providerCloseAttempted = true; auto status = BCryptCloseAlgorithmProvider(state->algorithm, 0); if (status == 0) state->algorithm = nullptr; else o->closeErrors.push_back(static_cast<DWORD>(status)); }
  }
  size_t closed = 0, total = 0;
  for (size_t i = o->handleSlots; i > 0; --i) {
    auto* it = &o->handles[i - 1];
    if (!it->handle || it->handle == INVALID_HANDLE_VALUE) continue;
    ++total;
    if (!it->acquired) continue; // A non-null failure output is not permission to close it.
    if (!it->closeAttempted) { it->closeAttempted = true; if (CloseHandle(it->handle)) it->closeAcknowledged = true; else { it->closeError = GetLastError(); o->closeErrors.push_back(it->closeError); } }
    if (it->closeAcknowledged) ++closed;
  }
  bool cryptoClosed = true; for (auto& state : o->crypto) cryptoClosed = cryptoClosed && !state->hash && !state->algorithm;
  const bool interfaceClosed = !o->interfaceTable && !o->interfaceOutputUnknown && (!o->interfaceFreeSubmitted || o->interfaceFreeReturned);
  o->released = closed == total && cryptoClosed && interfaceClosed;
  o->releaseClosedCount = closed; o->releaseTotalCount = total;
  return releaseFacts(o, owned);
}
enum class Operation { Pin, Observe, ObserveInterfaceStatus, ReleaseRead, Launch, SampleOwned, ObserveOwnedWindows, DrainStdio, ReleaseOwned, SetupPin, SetupLaunch, SetupSample, SetupControls, SetupStartupControls, SetupReviewApply, SetupFinish, SetupCallbacks, SetupNext };
struct Work { Owner* o; napi_env env; Owner* locationPin=nullptr; napi_ref locationRef{}; bool locationRefCreated=false, locationBusy=false, locationReadReleased=false; std::unique_ptr<LocationDispatch> location; napi_async_work work{}; napi_deferred deferred{}; napi_ref cap{}; bool referenceCreated = false, workCreated = false, queueSubmitted = false; Operation operation = Operation::Pin; const char* failure = nullptr; DWORD pid = 0; uint64_t creation = 0; size_t setupPhase = 0; std::wstring profile; std::string result; std::vector<OwnedWindow> ownedWindows; std::vector<SetupControl> setupControls; };
void hostCleanupMarker(void* data) noexcept {
  auto* o = static_cast<Owner*>(data); o->hostHookFired.store(true); o->hostEnvironmentClosing.store(true);
  // No close, release, process control, or successful retirement is inferred.
}
void hostNoop(napi_env, napi_value, void*, void*) noexcept { /* No values are queued. */ }
void hostFinalizer(napi_env e, void* data, void*) noexcept {
  auto* o = static_cast<Owner*>(data); o->hostFinalizerObserved.store(true);
  auto* w = static_cast<Work*>(o->pendingWork);
  if (!e || e != o->env || o->hostEnvironmentClosing.load() || o->hostHookFired.load() ||
      !o->hostReleaseSubmitted.load() || !o->hostReleaseAcknowledged.load() || !o->released ||
      !o->hostCapRefDeleted || !o->hostHookRegistered || !w || w->operation != Operation::ReleaseOwned) {
    // A worker can still be running during forced teardown. Only atomic state
    // changes here; never race its first-error bookkeeping or assume live custody.
    o->hostLifetimeUnknown.store(true); return;
  }
  try {
    // This exact registered hook is retained through finalization to distinguish
    // forced environment cleanup. Never blindly remove a fired/unknown hook.
    need(!o->hostHookRemovalSubmitted, "HOST_HOOK_REMOVAL_ALREADY_SUBMITTED");
    o->hostHookRemovalSubmitted = true; api(e, napi_remove_env_cleanup_hook(e, hostCleanupMarker, o));
    o->hostHookRegistered = false; o->hostHookRemoved = true;
    o->hostFinalizerAcknowledged.store(true);
    const auto value = text(e, releaseFacts(o, true));
    api(e, napi_resolve_deferred(e, w->deferred, value));
    o->pendingWork = nullptr; o->busy.store(false); delete w; forgetCollected(o);
  } catch (...) {
    if (!o->primaryException) o->primaryException = std::current_exception();
    o->hostLifetimeUnknown.store(true); o->hostFinalizerAcknowledged.store(false);
    o->note({"HOST_FINALIZER_BOOKKEEPING_UNCONFIRMED", 0});
    // TSFN is closing/already finalized: retained data is not a live-loop keeper.
    // Keep unknown Work/Owner custody; no retry or successful closure settlement.
  }
}
void execute(napi_env, void* raw) {
  auto* w = static_cast<Work*>(raw);
  try {
    switch (w->operation) {
      case Operation::ReleaseRead: w->result = releaseHandles(w->o); break;
      case Operation::ReleaseOwned: w->result = releaseHandles(w->o, true); break;
      case Operation::Observe: process(w->o, w->pid, w->creation); w->result = processFacts(w->o); break;
      case Operation::Launch: launchPinned(w->o, w->profile); w->result = ownedFacts(w->o); break;
      case Operation::SampleOwned: w->result = ownedFacts(w->o); break;
      case Operation::ObserveOwnedWindows: w->result = ownedWindowFacts(w->o, w->ownedWindows); break;
      case Operation::DrainStdio: w->result = drainStdio(w->o); break;
      case Operation::ObserveInterfaceStatus: w->result = interfaceStatusFacts(w->o); break;
      case Operation::Pin: pin(w->o); w->result = fileFacts(w->o); break;
      case Operation::SetupPin: pinSetup(w->o); w->result = setupPinFacts(w->o); break;
      case Operation::SetupLaunch: launchSetup(w->o); w->result = setupRootFacts(w->o); break;
      case Operation::SetupSample: w->result = setupRootFacts(w->o); break;
      case Operation::SetupControls: {
        const bool beforeReviewAction = w->o->setupNextReserved == 3 && !w->o->setupReviewReserved;
        w->result = setupControlFacts(w->o, w->setupControls,
          beforeReviewAction ? SetupReadScope::reviewPage : SetupReadScope::ordinary,
          w->o->setupReviewMessageReturned && !w->o->setupFinishReserved);
        break;
      }
      case Operation::SetupStartupControls: w->result = setupControlFacts(w->o, w->setupControls, SetupReadScope::startup); break;
      case Operation::SetupReviewApply: w->result = setupActionFacts(w->o, w->setupControls, false); break;
      case Operation::SetupFinish: w->result = setupActionFacts(w->o, w->setupControls, true); break;
      case Operation::SetupCallbacks: w->result = setupCallbackFacts(w->o); break;
      case Operation::SetupNext: {
        std::exception_ptr error;
        try{w->result=setupNextFacts(w->o,w->setupControls,w->setupPhase,w->location.get());}catch(...){error=std::current_exception();}
        if(w->location){
          // Native consumes the distinct read capability exactly once, before any later input.
          const bool observerClosed=(!w->location->thread||w->location->joinAcknowledged)&&w->location->ledger.settled()&&w->location->result.closeAcknowledged;
          if(observerClosed){try{need(w->locationPin&&!w->locationPin->releaseSubmitted,"LOCATION_READ_RELEASE_RESERVED");w->locationPin->releaseSubmitted=true;(void)releaseHandles(w->locationPin,false);w->locationReadReleased=w->locationPin->released&&w->locationPin->releaseClosedCount==w->locationPin->releaseTotalCount;}catch(...){if(!error)error=std::current_exception();}}
          if(!observerClosed||!w->locationReadReleased)fail("LOCATION_WITNESS_CUSTODY_UNCONFIRMED",0);
          if(!error&&w->location->result.named&&(w->location->result.candidate==LocationCandidate::exitNonzero||w->location->result.candidate==LocationCandidate::liveAfterReturn))fail("LOCATION_CHILD_CONTRADICTION",0);
          if(!error){need(!w->locationPin->cancelled.load(),"LOCATION_READ_CANCELLED");need(w->location->messageReturned,"LOCATION_MESSAGE_UNCONFIRMED");w->o->setupLocationReturnedAndClosed=true;}
          if(!error){need(!w->result.empty()&&w->result.back()=='}',"LOCATION_RESULT_SHAPE");w->result.pop_back();w->result+=",\"locationReadClosed\":true}";}
        }
        if(error)std::rethrow_exception(error);break;
      }
    }
  } catch (const Fault& f) { w->failure = f.code; w->o->note(f); }
  catch (...) { w->failure = "NATIVE_EXCEPTION_RETAINED"; if (!w->o->primaryException) w->o->primaryException = std::current_exception(); w->o->note({w->failure, 0}); }
}
void complete(napi_env e, napi_status status, void* raw) {
  auto* w = static_cast<Work*>(raw);
  try {
    if (status != napi_ok) { w->failure = "ASYNC_COMPLETION_RETAINED"; w->o->note({w->failure, 0}); }
    // This local value remains rooted in the existing completion callback scope
    // after deleting the strong reference, through the final settlement call.
    napi_value localCap; api(e, napi_get_reference_value(e, w->cap, &localCap));
    need(localCap != nullptr, "COMPLETION_CAP_MISSING");
    napi_value localLocationCap=nullptr;
    if(w->locationRefCreated){api(e,napi_get_reference_value(e,w->locationRef,&localLocationCap));need(localLocationCap!=nullptr,"LOCATION_CAP_REFERENCE_MISSING");}
    if(w->location && ((!w->location->joinAcknowledged && w->location->thread) || !w->location->ledger.settled() || !w->location->result.closeAcknowledged || !w->locationReadReleased)){
      w->o->note({"LOCATION_WITNESS_CUSTODY_UNCONFIRMED",0});w->o->hostLifetimeUnknown.store(true);
      napi_value err;api(e,napi_create_error(e,nullptr,text(e,"WINDOWS_NATIVE_LOCATION_WITNESS_CUSTODY_UNCONFIRMED"),&err));api(e,napi_set_named_property(e,err,"locationWitness",text(e,locationProjection(*w->location))));napi_value closed;api(e,napi_get_boolean(e,false,&closed));api(e,napi_set_named_property(e,err,"locationReadClosed",closed));api(e,napi_reject_deferred(e,w->deferred,err));return;
    }
    const bool terminal = w->operation == Operation::SampleOwned || w->operation == Operation::SetupSample || w->operation == Operation::SetupCallbacks || w->operation == Operation::DrainStdio || w->operation == Operation::ReleaseOwned || w->operation == Operation::ReleaseRead;
    const bool resolve = status == napi_ok && !w->failure && !w->result.empty() && (terminal || (!w->o->failure && !w->o->cancelled.load()));
    const bool joinHost = resolve && w->operation == Operation::ReleaseOwned && w->o->released &&
      w->o->hostAcquireSubmitted && w->o->hostCreateAcknowledged && w->o->hostReferenceAcknowledged &&
      w->o->hostHookRegistered && !w->o->hostHookFired.load() && !w->o->hostEnvironmentClosing.load() &&
      !w->o->hostLifetimeUnknown.load() && !w->o->hostFinalizerObserved.load() && !w->o->hostReleaseSubmitted.load();
    napi_value settlement = nullptr;
    if (resolve && !joinHost) settlement = text(e, w->result);
    else if (!resolve) {
      auto message = text(e, std::string("WINDOWS_NATIVE_") + (w->o->failure ? w->o->failure : "CANCELLED_RETAINED"));
      api(e, napi_create_error(e, nullptr, message, &settlement));
      if(w->location){api(e,napi_set_named_property(e,settlement,"locationWitness",text(e,locationProjection(*w->location))));napi_value closed;api(e,napi_get_boolean(e,w->locationReadReleased,&closed));api(e,napi_set_named_property(e,settlement,"locationReadClosed",closed));}
      if (w->operation == Operation::SetupLaunch) {
        // Only scalar diagnostics from this observer's own bounded native operation.
        api(e, napi_set_named_property(e, settlement, "setupLaunchPhase", text(e, w->o->setupLaunchPhase)));
        napi_value code; api(e, napi_create_uint32(e, w->o->systemError, &code));
        api(e, napi_set_named_property(e, settlement, "setupSystemError", code));
      }
      if ((w->operation == Operation::SetupControls || w->operation == Operation::SetupStartupControls ||
           w->operation == Operation::SetupReviewApply) && w->o->failure &&
          (strcmp(w->o->failure, "SETUP_CONTROL_TEXT_UNCONFIRMED") == 0 ||
           strcmp(w->o->failure, "SETUP_ACTION_TEXT_UNCONFIRMED") == 0)) {
        const char* subtype = "other";
        switch (w->o->systemError) {
          case ERROR_SUCCESS: subtype = "zero-unconfirmed"; break;
          case ERROR_TIMEOUT: subtype = "timeout"; break;
          case ERROR_INVALID_WINDOW_HANDLE: subtype = "window-invalid"; break;
          case ERROR_ACCESS_DENIED: subtype = "access-denied"; break;
        }
        api(e, napi_set_named_property(e, settlement, "setupTextError", text(e, subtype)));
      }
      if (w->operation == Operation::SetupNext && w->o->failure &&
          strcmp(w->o->failure, "SETUP_NEXT_MESSAGE_UNCONFIRMED") == 0) {
        const char* subtype = "other";
        switch (w->o->systemError) {
          case ERROR_SUCCESS: subtype = "zero-unconfirmed"; break;
          case ERROR_TIMEOUT: subtype = "timeout"; break;
          case ERROR_INVALID_WINDOW_HANDLE: subtype = "window-invalid"; break;
          case ERROR_ACCESS_DENIED: subtype = "access-denied"; break;
          case ERROR_INVALID_HANDLE: subtype = "handle-invalid"; break;
          case ERROR_INVALID_PARAMETER: subtype = "parameter-invalid"; break;
        }
        api(e, napi_set_named_property(e, settlement, "setupNextMessageError", text(e, subtype)));
      }
    }
    // A successful release must not escape while async bookkeeping is unknown.
    // Mark only acknowledged deletes, and never repeat them after a later error.
    api(e, napi_delete_async_work(e, w->work));
    w->workCreated = false; w->work = nullptr;
    if(w->locationRefCreated){api(e,napi_delete_reference(e,w->locationRef));w->locationRefCreated=false;w->locationRef=nullptr;}
    api(e, napi_delete_reference(e, w->cap));
    w->referenceCreated = false; w->cap = nullptr;
    if (joinHost) {
      auto* o = w->o;
      need(o->hostCapRefCreated && !o->hostCapRefDeleteSubmitted && o->hostCapRef, "HOST_CAP_REFERENCE_UNKNOWN");
      o->hostCapRefDeleteSubmitted = true; api(e, napi_delete_reference(e, o->hostCapRef));
      o->hostCapRefCreated = false; o->hostCapRefDeleted = true; o->hostCapRef = nullptr;
      // localCap roots this scope; the registry/deletion guard retains Owner
      // through later finalization even if the wrapper is subsequently collected.
      const auto lifetime = o->hostLifetime; need(lifetime != nullptr, "HOST_LIFETIME_RESOURCE_UNKNOWN");
      o->hostReleaseSubmitted.store(true); o->hostLifetime = nullptr;
      const auto released = napi_release_threadsafe_function(lifetime, napi_tsfn_release);
      // No ref/unref/query/retry may use lifetime after this call.
      if (released != napi_ok) o->hostLifetimeUnknown.store(true);
      api(e, released); o->hostReleaseAcknowledged.store(true);
      return; // No pool waiter: the finalizer alone can finish this deferred join.
    }
    api(e, resolve ? napi_resolve_deferred(e, w->deferred, settlement) : napi_reject_deferred(e, w->deferred, settlement));
    if(w->locationBusy){w->locationPin->pendingWork=nullptr;w->locationPin->busy.store(false);w->locationBusy=false;}w->o->pendingWork = nullptr; w->o->busy.store(false); delete w;
  } catch (...) {
    // No C++ exception crosses this callback. Keep work/reference/owner custody
    // and the busy fence when completion bookkeeping was not acknowledged.
    if (!w->o->primaryException) w->o->primaryException = std::current_exception(); if (w->o->hostAcquireSubmitted) w->o->hostLifetimeUnknown.store(true); w->o->note({"NAPI_COMPLETION_RETAINED", 0});
  }
}

napi_value prepare(napi_env e, napi_callback_info info) {
  try { size_t n = 1; napi_value a[1]; api(e, napi_get_cb_info(e, info, &n, a, nullptr, nullptr)); need(n == 1, "PREPARE_ARGUMENTS");
    Owner* o = nullptr; { std::lock_guard<std::mutex> lock(ownersMutex); need(owners.size() < 32, "OWNER_LIMIT"); auto provisional = std::make_unique<Owner>(); provisional->env = e; owners.insert(provisional.get()); o = provisional.release(); }
    napi_value cap; api(e, napi_create_object(e, &cap)); api(e, napi_wrap(e, cap, o, finalize, nullptr, nullptr)); api(e, napi_type_tag_object(e, cap, &ownerTag)); api(e, napi_object_freeze(e, cap)); // Issued before any Windows effect.
    o->windows.reserve(128); o->closeErrors.reserve(68); o->crypto.reserve(2);
    o->root = wide(e, prop(e, a[0], "root"), 220); rootSyntax(o->root);
    auto files = prop(e, a[0], "expectedFiles"); bool array = false; api(e, napi_is_array(e, files, &array)); uint32_t count = 0; api(e, napi_get_array_length(e, files, &count)); need(array && count == 2, "TWO_CRITICAL_FILES_REQUIRED");
    for (uint32_t i = 0; i < 2; ++i) { napi_value f; api(e, napi_get_element(e, files, i, &f)); auto& target = o->files[i]; target.relative = wide(e, prop(e, f, "relativePath"), 64); need(target.relative == (i ? L"resources/app.asar" : L"Diagnostic Hub.exe"), "FIXED_FILE_REQUIRED"); double size; api(e, napi_get_value_double(e, prop(e, f, "size"), &size)); need(size > 0 && size <= 536870912 && size == uint64_t(size), "FILE_SIZE_BOUND"); target.size = uint64_t(size); target.expected = utf8(e, prop(e, f, "sha256"), 64); need(target.expected.size() == 64 && target.expected.find_first_not_of("0123456789abcdef") == std::string::npos, "DIGEST_INVALID"); }
    return cap;
  } catch (const Fault& f) { napi_throw_error(e, f.code, f.code); return nullptr; } catch (...) { napi_throw_error(e, "WINDOWS_NATIVE_EXCEPTION", "WINDOWS_NATIVE_EXCEPTION_RETAINED"); return nullptr; }
}
napi_value prepareSetupKind(napi_env e, napi_callback_info info, bool installPlan, bool canary = false) {
  try {
    size_t n = 1; napi_value a[1]; api(e, napi_get_cb_info(e, info, &n, a, nullptr, nullptr)); need(n == 1, "SETUP_PREPARE_ARGUMENTS");
    Owner* o = nullptr; { std::lock_guard<std::mutex> lock(ownersMutex); need(owners.size() < 32, "OWNER_LIMIT"); auto provisional = std::make_unique<Owner>(); provisional->env = e; provisional->setupOnly = true; owners.insert(provisional.get()); o = provisional.release(); }
    napi_value cap; api(e, napi_create_object(e, &cap)); api(e, napi_wrap(e, cap, o, finalize, nullptr, nullptr)); api(e, napi_type_tag_object(e, cap, &setupOwnerTag)); api(e, napi_object_freeze(e, cap));
    // The distinct owner/capability is registered before any Windows API effect.
    o->closeErrors.reserve(68); o->crypto.reserve(1); o->root = wide(e, prop(e, a[0], "root"), 220); rootSyntax(o->root);
    auto& file = o->setupFile; file.relative = L"Diagnostic-Hub-Windows-x64-Setup.exe";
    double size; api(e, napi_get_value_double(e, prop(e, a[0], "bytes"), &size)); need(size > 0 && size <= 2147483648.0 && size == uint64_t(size), "SETUP_FILE_SIZE_BOUND"); file.size = uint64_t(size);
    file.expected = utf8(e, prop(e, a[0], "sha256"), 64); need(file.expected.size() == 64 && file.expected.find_first_not_of("0123456789abcdef") == std::string::npos, "DIGEST_INVALID");
    if (canary) {
      double value = 0;
      api(e, napi_get_value_double(e, prop(e, a[0], "variant"), &value));
      need(value >= 1 && value <= 4 && value == unsigned(value), "SETUP_CANARY_VARIANT");
      o->setupCanaryMode = unsigned(value); file.relative = L"where.exe";
      o->setupInstallRoot = wide(e, prop(e, a[0], "expectedInstallRoot"), 220);
      rootSyntax(o->setupInstallRoot);
      need(!eq(o->setupInstallRoot, o->root), "SETUP_INSTALL_TARGET_IS_STAGE");
    }
    if (installPlan) { o->setupInstallRoot = wide(e, prop(e, a[0], "expectedInstallRoot"), 220); rootSyntax(o->setupInstallRoot); need(!eq(o->setupInstallRoot, o->root), "SETUP_INSTALL_TARGET_IS_STAGE"); o->setupInstallPlan = true; }
    return cap;
  } catch (const Fault& f) { napi_throw_error(e, f.code, f.code); return nullptr; } catch (...) { napi_throw_error(e, "WINDOWS_NATIVE_EXCEPTION", "WINDOWS_NATIVE_EXCEPTION_RETAINED"); return nullptr; }
}
napi_value prepareSetup(napi_env e, napi_callback_info i) { return prepareSetupKind(e, i, false); }
napi_value prepareSetupCanary(napi_env e, napi_callback_info i) { return prepareSetupKind(e, i, false, true); }
napi_value prepareSetupInstall(napi_env e, napi_callback_info i) { return prepareSetupKind(e, i, true); }
napi_value acquireHostLifetimeKind(napi_env e, napi_callback_info info, bool setup) {
  Owner* o = nullptr;
  try {
    size_t n = 1; napi_value a[1]; api(e, napi_get_cb_info(e, info, &n, a, nullptr, nullptr)); need(n == 1, "HOST_LIFETIME_ARGUMENTS");
    o = setup ? setupOwner(e, a[0]) : owner(e, a[0]);
    need(o->pins && !o->busy.load() && !o->releaseSubmitted && !o->cancelled.load() && !o->failure && !o->processObserved && !o->launchReserved, "HOST_LIFETIME_NOT_ACTIVE");
    need(!o->hostAcquireSubmitted, "HOST_LIFETIME_ALREADY_SUBMITTED"); o->hostAcquireSubmitted = true;
    api(e, napi_create_reference(e, a[0], 1, &o->hostCapRef)); o->hostCapRefCreated = true;
    api(e, napi_create_threadsafe_function(e, nullptr, nullptr, text(e, "windows-created-process-host-lifetime"),
      1, 1, o, hostFinalizer, o, hostNoop, &o->hostLifetime)); o->hostCreateAcknowledged = true;
    api(e, napi_ref_threadsafe_function(e, o->hostLifetime)); o->hostReferenceAcknowledged = true;
    // Node cleanup hooks are LIFO: register this marker AFTER the TSFN's hook.
    o->hostHookRegistrationSubmitted = true; api(e, napi_add_env_cleanup_hook(e, hostCleanupMarker, o)); o->hostHookRegistered = true;
    return text(e, "{\"created\":true,\"referenced\":true,\"cleanupMarkerRegistered\":true}");
  } catch (const Fault& f) {
    if (o && o->hostAcquireSubmitted) { o->hostLifetimeUnknown.store(true); o->note(f); }
    napi_throw_error(e, f.code, f.code); return nullptr;
  } catch (...) {
    if (o && o->hostAcquireSubmitted) { o->hostLifetimeUnknown.store(true); if (!o->primaryException) o->primaryException = std::current_exception(); o->note({"HOST_ACQUISITION_UNCONFIRMED", 0}); }
    napi_throw_error(e, "WINDOWS_NATIVE_HOST_ACQUISITION", "WINDOWS_NATIVE_HOST_ACQUISITION_UNCONFIRMED"); return nullptr;
  }
}
napi_value acquireHostLifetime(napi_env e, napi_callback_info i) { return acquireHostLifetimeKind(e, i, false); }
napi_value acquireSetupLifetime(napi_env e, napi_callback_info i) { return acquireHostLifetimeKind(e, i, true); }
// Known, unqueued bookkeeping can be released. A failed delete remains retained.
void unqueuedFailure(Work* w, const Fault& original) noexcept {
  if (!w) return; w->o->note(original);
  if (w->queueSubmitted) return;
  bool acknowledged = true;
  if ((w->cap && !w->referenceCreated) || (w->work && !w->workCreated) || (w->locationRef && !w->locationRefCreated)) acknowledged = false;
  if(w->locationRefCreated){if(napi_delete_reference(w->env,w->locationRef)!=napi_ok)acknowledged=false;else{w->locationRefCreated=false;w->locationRef=nullptr;}}
  if(w->workCreated){if(napi_delete_async_work(w->env,w->work)!=napi_ok)acknowledged=false;else{w->workCreated=false;w->work=nullptr;}}
  if(w->referenceCreated){if(napi_delete_reference(w->env,w->cap)!=napi_ok)acknowledged=false;else{w->referenceCreated=false;w->cap=nullptr;}}
  if (acknowledged) { if(w->locationBusy){w->locationPin->pendingWork=nullptr;w->locationPin->busy.store(false);}w->o->pendingWork = nullptr; w->o->busy.store(false); delete w; }
}
uint64_t locationDeadlineArgument(napi_env e,napi_value value){auto raw=utf8(e,value,20);uint64_t result=0;need(!raw.empty()&&raw[0]!='0'&&raw.find_first_not_of("0123456789")==std::string::npos,"LOCATION_HOST_DEADLINE");for(char digit:raw){auto v=uint64_t(digit-'0');need(result<=(std::numeric_limits<uint64_t>::max()-v)/10,"LOCATION_HOST_DEADLINE");result=result*10+v;}return result;}
napi_value checkSetupLocationBudget(napi_env e,napi_callback_info i){try{size_t n=2;napi_value a[2];api(e,napi_get_cb_info(e,i,&n,a,nullptr,nullptr));need(n==2,"LOCATION_BUDGET_ARGUMENTS");auto* o=setupOwner(e,a[0]);need(o->setupInstallPlan&&o->setupNextReserved==1&&!o->busy.load()&&!o->releaseSubmitted&&!o->failure&&!o->cancelled.load()&&!o->hostLifetimeUnknown.load()&&o->creationSucceeded&&!o->createdExitObserved,"LOCATION_BUDGET_NOT_ADMITTED");locationBudget(locationDeadlineArgument(e,a[1]));return text(e,"ready");}catch(const Fault& f){napi_throw_error(e,f.code,f.code);return nullptr;}catch(...){napi_throw_error(e,"LOCATION_BUDGET_UNCONFIRMED","LOCATION_BUDGET_UNCONFIRMED");return nullptr;}}
void bindLocationInput(Work* w, Owner* pin, uint64_t deadline) {
  need(pin && pin!=w->o && !pin->busy.load() && !pin->setupOnly && pin->pins && !pin->releaseSubmitted && !pin->launchReserved && !pin->hostAcquireSubmitted && !pin->processObserved && !pin->failure && !pin->cancelled.load(),"LOCATION_READ_CAP_INACTIVE");
  auto envPath=[](const wchar_t* key){std::array<wchar_t,1024> value{};DWORD n=GetEnvironmentVariableW(key,value.data(),DWORD(value.size()));need(n>0&&n<value.size(),"LOCATION_TEMP_IDENTITY");return std::wstring(value.data(),n);};
  const auto local=envPath(L"LOCALAPPDATA"),temp=envPath(L"TEMP"),tmp=envPath(L"TMP");
  need(eq(temp,tmp)&&eq(temp,local+L"\\Temp"),"LOCATION_TEMP_IDENTITY");
  const auto prefix=temp+L"\\";need(pin->root.size()>prefix.size()&&eq(pin->root.substr(0,prefix.size()),prefix),"LOCATION_TEMP_SCOPE");
  const auto candidate=pin->root.substr(prefix.size());const auto split=candidate.find(L'\\');
  need(split!=std::wstring::npos&&eq(candidate.substr(split),L"\\payload"),"LOCATION_PAYLOAD_SCOPE");
  const auto directory=candidate.substr(0,split);need(directory.size()>6&&eq(directory.substr(0,2),L"ns")&&eq(directory.substr(directory.size()-4),L".tmp"),"LOCATION_PAYLOAD_SCOPE");
  for(auto ch:directory.substr(2,directory.size()-6))need((ch>=L'A'&&ch<=L'Z')||(ch>=L'a'&&ch<=L'z')||(ch>=L'0'&&ch<=L'9'),"LOCATION_PAYLOAD_SCOPE");
  need(pin->files[0].handle!=INVALID_HANDLE_VALUE&&pin->files[1].handle!=INVALID_HANDLE_VALUE,"LOCATION_READ_PIN_MISSING");
  locationBudget(deadline);w->location=std::make_unique<LocationDispatch>();auto& d=*w->location;d.hostDeadline=deadline;
  d.pinCancelled=&pin->cancelled;
  d.input={w->o->launched.hProcess,w->o->launched.dwProcessId,w->o->createdTime,pin->files[0].handle,pin->files[0].id,pin->root+L"\\Diagnostic Hub.exe",pin->rootGuid+L"\\Diagnostic Hub.exe"};
  w->locationPin=pin;
}
napi_value start(napi_env e, napi_callback_info info, Operation operation, bool setup = false) {
  Work* w = nullptr; Owner* candidateRead=nullptr;
  auto knownRefusal=[&](const char* code){
    // Only an exact idle retained read capability may be released by the caller.
    if(candidateRead&&!candidateRead->busy.load()&&!candidateRead->pendingWork&&!candidateRead->releaseSubmitted&&candidateRead->pins&&!candidateRead->launchReserved&&!candidateRead->hostAcquireSubmitted){
      napi_value error,yes; if(napi_create_error(e,nullptr,text(e,code),&error)==napi_ok&&napi_get_boolean(e,true,&yes)==napi_ok&&napi_set_named_property(e,error,"locationReleaseEligible",yes)==napi_ok){napi_throw(e,error);return;}
    }
    napi_throw_error(e,code,code);
  };
  try {
    const bool observe = operation == Operation::Observe, launch = operation == Operation::Launch;
    const bool setupLaunch = operation == Operation::SetupLaunch;
    const bool setupAction = operation == Operation::SetupReviewApply || operation == Operation::SetupFinish;
    const bool next = operation == Operation::SetupNext;
    const bool release = operation == Operation::ReleaseRead || operation == Operation::ReleaseOwned;
    const bool terminal = operation == Operation::SampleOwned || operation == Operation::SetupSample || operation == Operation::SetupCallbacks || operation == Operation::DrainStdio || operation == Operation::ReleaseOwned;
    size_t n = 3; napi_value a[3]; api(e, napi_get_cb_info(e, info, &n, a, nullptr, nullptr));
    need(next ? (n==1u||n==3u) : n == (observe ? 3u : launch ? 2u : 1u), "OP_ARGUMENTS"); auto* o = setup ? setupOwner(e, a[0]) : owner(e, a[0]);
    need(!o->busy.load() && !o->releaseSubmitted, "CAPABILITY_NOT_ACTIVE");
    if(next)need(n==(o->setupNextReserved==1?3u:1u),"LOCATION_WITNESS_ARGUMENTS");
    if(next&&o->setupNextReserved==2)need(o->setupLocationReturnedAndClosed,"LOCATION_TRANSITION_NOT_ACKNOWLEDGED");
    if (!terminal && !release) need(!o->failure && !o->cancelled.load() && !o->hostLifetimeUnknown.load(), "CAPABILITY_NOT_ACTIVE");
    if (operation == Operation::ObserveInterfaceStatus) { need(!o->interfaceSubmitted, "INTERFACE_OPERATION_ALREADY_SUBMITTED"); o->interfaceSubmitted = true; }
    if (operation == Operation::Pin || operation == Operation::SetupPin) need(!o->pins && !o->launchReserved, "OP_ALREADY_SUBMITTED");
    if (observe) need(o->pins && !o->processObserved && !o->launchReserved, "OP_ALREADY_SUBMITTED");
    if (launch || setupLaunch) {
      need(o->pins && !o->processObserved && !o->launchReserved, "OP_ALREADY_SUBMITTED");
      need(o->hostCreateAcknowledged && o->hostReferenceAcknowledged && o->hostHookRegistered && !o->hostReleaseSubmitted.load() && !o->hostEnvironmentClosing.load(), "HOST_LIFETIME_REFERENCE_REQUIRED");
    }
    if (operation == Operation::SampleOwned || operation == Operation::SetupSample || operation == Operation::SetupCallbacks || operation == Operation::DrainStdio) need(o->pins, "FILE_PINS_REQUIRED");
    if (operation == Operation::SetupCallbacks) need(o->setupInstallPlan, "SETUP_INSTALL_PLAN_REQUIRED");
    if (setupAction) { need(o->setupInstallPlan, "SETUP_INSTALL_PLAN_REQUIRED"); need(!(operation == Operation::SetupFinish ? o->setupFinishReserved : o->setupReviewReserved), "SETUP_ACTION_ALREADY_SUBMITTED"); }
    if (operation == Operation::SetupStartupControls)
      need(o->setupInstallPlan && o->setupNextReserved == 0 && !o->setupReviewReserved &&
        !o->setupFinishReserved && !o->createdExitObserved, "SETUP_STARTUP_NOT_ADMITTED");
    if (next) need(o->setupInstallPlan && o->setupNextReserved < 3 &&
      !o->setupReviewReserved && !o->setupFinishReserved, "SETUP_NEXT_NOT_ADMITTED");
    if (operation == Operation::SetupControls || operation == Operation::SetupStartupControls || setupAction || next) {
      need(o->creationSucceeded && o->createdTime, "SETUP_CREATED_PROCESS_REQUIRED"); need(o->setupControlSamples < 32, "SETUP_CONTROL_SAMPLE_LIMIT"); ++o->setupControlSamples;
      if (setupAction) (operation == Operation::SetupFinish ? o->setupFinishReserved : o->setupReviewReserved) = true;
    }
    if (operation == Operation::ObserveOwnedWindows) need(o->creationSucceeded && o->createdTime && !o->createdExitObserved, "OWNED_WINDOW_PROCESS_REQUIRED");
    if (operation == Operation::ReleaseRead) need(!o->launchReserved && !o->hostAcquireSubmitted, "OWNED_LAUNCH_RELEASE_REQUIRED");
    // Refusal here precedes release submission/invalidation and closes nothing.
    if (operation == Operation::ReleaseOwned) requireCreatedTerminal(o);
    std::wstring profile;
    if (launch) { profile = wide(e, a[1], 260); const bool sibling = profile == o->root + L".native-launch-profile"; need(sibling || profile == o->root + L"\\native-launch-profile", "FIXED_PROFILE_REQUIRED"); o->siblingProfileRequested = sibling; o->launchReserved = true; }
    if (setupLaunch) o->launchReserved = true;
    w = new Work{o, e}; w->operation = operation; w->profile = std::move(profile);
    if (operation == Operation::ObserveOwnedWindows) w->ownedWindows.reserve(128); // Before queueing or any window API.
    if (operation == Operation::SetupControls || operation == Operation::SetupStartupControls || setupAction || next) w->setupControls.reserve(64);
    if (next) w->setupPhase = o->setupNextReserved++; // Reserve before queue; never retry an uncertain click.
    if(next&&w->setupPhase==1){auto* read=owner(e,a[1]);candidateRead=read;const auto deadline=locationDeadlineArgument(e,a[2]);bindLocationInput(w,read,deadline);read->pendingWork=w;read->busy.store(true);w->locationBusy=true;o->pendingWork=w;o->busy.store(true);api(e,napi_create_reference(e,a[1],1,&w->locationRef));w->locationRefCreated=true;}
    if (observe) { double rawPid; api(e, napi_get_value_double(e, a[1], &rawPid)); need(rawPid > 0 && rawPid <= 4294967295.0 && rawPid == uint32_t(rawPid), "PID_INVALID"); w->pid = uint32_t(rawPid); auto s = utf8(e, a[2], 20); need(s[0] != '0' && s.find_first_not_of("0123456789") == std::string::npos, "CREATION_INVALID"); w->creation = 0; for (char digit : s) { auto value = uint64_t(digit - '0'); need(w->creation <= (std::numeric_limits<uint64_t>::max() - value) / 10, "CREATION_OVERFLOW"); w->creation = w->creation * 10 + value; } }
    o->pendingWork = w; o->busy.store(true); if (release) o->releaseSubmitted = true;
    api(e, napi_create_reference(e, a[0], 1, &w->cap)); w->referenceCreated = true;
    api(e, napi_create_async_work(e, nullptr, text(e, "windows-owned-handle-operation"), execute, complete, w, &w->work)); w->workCreated = true;
    napi_value promise; api(e, napi_create_promise(e, &w->deferred, &promise));
    w->queueSubmitted = true;
    const auto queued = napi_queue_async_work(e, w->work);
    if (queued != napi_ok) {
      o->note({"ASYNC_QUEUE_UNCONFIRMED", 0}); napi_value error; api(e, napi_create_error(e, nullptr, text(e, "WINDOWS_NATIVE_ASYNC_QUEUE_UNCONFIRMED"), &error)); api(e, napi_reject_deferred(e, w->deferred, error));
    }
    return promise;
  } catch (const Fault& f) { unqueuedFailure(w, f); try{knownRefusal(f.code);}catch(...){napi_throw_error(e,"LOCATION_ADMISSION_UNCONFIRMED","LOCATION_ADMISSION_UNCONFIRMED");} return nullptr; }
  catch (...) { unqueuedFailure(w, {"NATIVE_SETUP_EXCEPTION_RETAINED", 0}); try{knownRefusal("WINDOWS_NATIVE_EXCEPTION_RETAINED");}catch(...){napi_throw_error(e,"LOCATION_ADMISSION_UNCONFIRMED","LOCATION_ADMISSION_UNCONFIRMED");} return nullptr; }
}

napi_value pinCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::Pin); }
napi_value processCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::Observe); }
napi_value interfaceStatusCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::ObserveInterfaceStatus); }
napi_value releaseCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::ReleaseRead); }
napi_value launchCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::Launch); }
napi_value sampleOwnedCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::SampleOwned); }
napi_value observeOwnedWindowsCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::ObserveOwnedWindows); }
napi_value drainStdioCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::DrainStdio); }
napi_value releaseOwnedCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::ReleaseOwned); }
napi_value assertCap(napi_env e, napi_callback_info i) { try { size_t n = 1; napi_value a[1]; api(e, napi_get_cb_info(e, i, &n, a, nullptr, nullptr)); need(n == 1, "CAP_ARGUMENT"); auto* o = owner(e, a[0]); need(!o->busy.load() && !o->releaseSubmitted && !o->cancelled.load() && !o->failure && !o->hostLifetimeUnknown.load(), "CAPABILITY_INVALIDATED"); napi_value yes; api(e, napi_get_boolean(e, true, &yes)); return yes; } catch (const Fault& f) { napi_throw_error(e, f.code, f.code); return nullptr; } catch (...) { napi_throw_error(e, "WINDOWS_NATIVE_EXCEPTION", "WINDOWS_NATIVE_EXCEPTION_RETAINED"); return nullptr; } }
napi_value cancel(napi_env e, napi_callback_info i) { try { size_t n = 1; napi_value a[1]; api(e, napi_get_cb_info(e, i, &n, a, nullptr, nullptr)); need(n == 1, "CAP_ARGUMENT"); owner(e, a[0])->cancelled.store(true); napi_value v; napi_get_undefined(e, &v); return v; } catch (const Fault& f) { napi_throw_error(e, f.code, f.code); return nullptr; } catch (...) { napi_throw_error(e, "WINDOWS_NATIVE_EXCEPTION", "WINDOWS_NATIVE_EXCEPTION_RETAINED"); return nullptr; } }
napi_value setupPinCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::SetupPin, true); }
napi_value setupLaunchCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::SetupLaunch, true); }
napi_value setupSampleCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::SetupSample, true); }
napi_value setupControlsCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::SetupControls, true); }
napi_value setupStartupControlsCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::SetupStartupControls, true); }
napi_value setupReviewApplyCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::SetupReviewApply, true); }
napi_value setupFinishCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::SetupFinish, true); }
napi_value setupNextCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::SetupNext, true); }
napi_value setupCallbacksCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::SetupCallbacks, true); }
napi_value setupDrainCall(napi_env e, napi_callback_info i) { return start(e, i, Operation::DrainStdio, true); }
napi_value setupReleaseCall(napi_env e, napi_callback_info i) {
  try {
    size_t n = 1; napi_value a[1]; api(e, napi_get_cb_info(e, i, &n, a, nullptr, nullptr)); need(n == 1, "CAP_ARGUMENT"); auto* o = setupOwner(e, a[0]);
    return start(e, i, (o->launchReserved || o->hostAcquireSubmitted) ? Operation::ReleaseOwned : Operation::ReleaseRead, true);
  } catch (const Fault& f) { napi_throw_error(e, f.code, f.code); return nullptr; } catch (...) { napi_throw_error(e, "WINDOWS_NATIVE_EXCEPTION", "WINDOWS_NATIVE_EXCEPTION_RETAINED"); return nullptr; }
}
napi_value assertSetupCap(napi_env e, napi_callback_info i) {
  try {
    size_t n = 1; napi_value a[1]; api(e, napi_get_cb_info(e, i, &n, a, nullptr, nullptr)); need(n == 1, "CAP_ARGUMENT"); auto* o = setupOwner(e, a[0]);
    need(!o->busy.load() && !o->releaseSubmitted && !o->cancelled.load() && !o->failure && !o->hostLifetimeUnknown.load(), "SETUP_CAPABILITY_INVALIDATED");
    napi_value yes; api(e, napi_get_boolean(e, true, &yes)); return yes;
  } catch (const Fault& f) { napi_throw_error(e, f.code, f.code); return nullptr; } catch (...) { napi_throw_error(e, "WINDOWS_NATIVE_EXCEPTION", "WINDOWS_NATIVE_EXCEPTION_RETAINED"); return nullptr; }
}
napi_value cancelSetup(napi_env e, napi_callback_info i) {
  try {
    size_t n = 1; napi_value a[1]; api(e, napi_get_cb_info(e, i, &n, a, nullptr, nullptr)); need(n == 1, "CAP_ARGUMENT"); setupOwner(e, a[0])->cancelled.store(true);
    napi_value v; api(e, napi_get_undefined(e, &v)); return v;
  } catch (const Fault& f) { napi_throw_error(e, f.code, f.code); return nullptr; } catch (...) { napi_throw_error(e, "WINDOWS_NATIVE_EXCEPTION", "WINDOWS_NATIVE_EXCEPTION_RETAINED"); return nullptr; }
}
napi_value refuseClose(napi_env e, napi_callback_info) { napi_throw_error(e, "WINDOWS_ATOMIC_NORMAL_CLOSE_UNAVAILABLE", "WINDOWS_ATOMIC_NORMAL_CLOSE_UNAVAILABLE"); return nullptr; }
napi_value init(napi_env e, napi_value exports) {
  napi_property_descriptor props[] = {{"prepare", nullptr, prepare, nullptr, nullptr, nullptr, napi_default, nullptr}, {"assertCapability", nullptr, assertCap, nullptr, nullptr, nullptr, napi_default, nullptr}, {"pinFiles", nullptr, pinCall, nullptr, nullptr, nullptr, napi_default, nullptr}, {"observeProcess", nullptr, processCall, nullptr, nullptr, nullptr, napi_default, nullptr}, {"release", nullptr, releaseCall, nullptr, nullptr, nullptr, napi_default, nullptr}, {"cancel", nullptr, cancel, nullptr, nullptr, nullptr, napi_default, nullptr}, {"refuseNormalClose", nullptr, refuseClose, nullptr, nullptr, nullptr, napi_default, nullptr}, {"acquireLaunchLifetime", nullptr, acquireHostLifetime, nullptr, nullptr, nullptr, napi_default, nullptr}, {"launchPinnedProcess", nullptr, launchCall, nullptr, nullptr, nullptr, napi_default, nullptr}, {"sampleOwnedProcess", nullptr, sampleOwnedCall, nullptr, nullptr, nullptr, napi_default, nullptr}, {"drainOwnedStdio", nullptr, drainStdioCall, nullptr, nullptr, nullptr, napi_default, nullptr}, {"releaseOwnedProcessHandles", nullptr, releaseOwnedCall, nullptr, nullptr, nullptr, napi_default, nullptr}};
  napi_property_descriptor interfaceStatus = {"observeInterfaceStatus", nullptr, interfaceStatusCall, nullptr, nullptr, nullptr, napi_default, nullptr};
  napi_property_descriptor ownedWindows = {"observeOwnedWindows", nullptr, observeOwnedWindowsCall, nullptr, nullptr, nullptr, napi_default, nullptr};
  napi_property_descriptor setupProps[] = {
    {"prepareSetup", nullptr, prepareSetup, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"assertSetupCapability", nullptr, assertSetupCap, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"pinSetup", nullptr, setupPinCall, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"acquireSetupLifetime", nullptr, acquireSetupLifetime, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"launchSetupProcess", nullptr, setupLaunchCall, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"sampleSetupProcess", nullptr, setupSampleCall, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"observeSetupControls", nullptr, setupControlsCall, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"observeSetupStartupControls", nullptr, setupStartupControlsCall, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"drainSetupStdio", nullptr, setupDrainCall, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"releaseSetupHandles", nullptr, setupReleaseCall, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"cancelSetup", nullptr, cancelSetup, nullptr, nullptr, nullptr, napi_default, nullptr}};
  napi_property_descriptor setupActions[] = {
    {"prepareSetupCreatePathCanary", nullptr, prepareSetupCanary, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"prepareSetupInstall", nullptr, prepareSetupInstall, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"requestSetupReviewApply", nullptr, setupReviewApplyCall, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"requestSetupFinish", nullptr, setupFinishCall, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"observeSetupCallbacks", nullptr, setupCallbacksCall, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"requestSetupNext", nullptr, setupNextCall, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"checkSetupLocationBudget", nullptr, checkSetupLocationBudget, nullptr, nullptr, nullptr, napi_default, nullptr}};
  if (napi_define_properties(e, exports, sizeof(props) / sizeof(props[0]), props) != napi_ok || napi_define_properties(e, exports, 1, &ownedWindows) != napi_ok || napi_define_properties(e, exports, 1, &interfaceStatus) != napi_ok || napi_define_properties(e, exports, sizeof(setupProps) / sizeof(setupProps[0]), setupProps) != napi_ok || napi_define_properties(e, exports, sizeof(setupActions) / sizeof(setupActions[0]), setupActions) != napi_ok) { napi_throw_error(e, "WINDOWS_NATIVE_EXPORTS", "WINDOWS_NATIVE_EXPORTS"); return nullptr; } return exports;
}
} // namespace
NAPI_MODULE(NODE_GYP_MODULE_NAME, init)
