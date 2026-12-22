// Dedicated hosted standard-user native memory precursor; NOT shipping code.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#define PSAPI_VERSION 2
#include <psapi.h>
#include <tlhelp32.h>
#include <sddl.h>
#include <cstdint>
#include <cstddef>
#include <cwchar>
#include <cstring>
#include <iostream>
#include <limits>
#include <string>
#include <vector>

struct Handle {
    HANDLE h;
    explicit Handle(HANDLE value):h(value){}
    ~Handle(){ if(h && h!=INVALID_HANDLE_VALUE) CloseHandle(h); }
    Handle(const Handle&)=delete; Handle& operator=(const Handle&)=delete;
    bool valid() const { return h && h!=INVALID_HANDLE_VALUE; }
};
struct Refusal {};
void require(bool value) { if(!value) throw Refusal{}; }
std::wstring env(const wchar_t* key) {
    wchar_t bytes[32768]{};
    const auto n=GetEnvironmentVariableW(key,bytes,32768);
    require(n>0 && n<32768);
    return std::wstring(bytes,n);
}
uint64_t decimal(const wchar_t* text) {
    require(text && *text && (text[0]!=L'0' || text[1]==0));
    uint64_t value=0;
    for(const wchar_t* p=text;*p;++p) {
        require(*p>=L'0' && *p<=L'9');
        uint64_t digit=static_cast<uint64_t>(*p-L'0');
        require(value<=(std::numeric_limits<uint64_t>::max()-digit)/10);
        value=value*10+digit;
    }
    return value;
}
bool equalPath(const std::wstring& a,const std::wstring& b) {
    return CompareStringOrdinal(a.c_str(),-1,b.c_str(),-1,TRUE)==CSTR_EQUAL;
}
std::wstring image(HANDLE process) {
    wchar_t path[32768]{};
    DWORD n=32768;
    require(QueryFullProcessImageNameW(process,0,path,&n) && n>0 && n<32768);
    return std::wstring(path,n);
}
uint64_t birth(HANDLE process) {
    FILETIME begin{},exit{},kernel{},user{};
    require(GetProcessTimes(process,&begin,&exit,&kernel,&user)!=FALSE);
    uint64_t value=(static_cast<uint64_t>(begin.dwHighDateTime)<<32)|begin.dwLowDateTime;
    require(value>0 && value<=static_cast<uint64_t>(std::numeric_limits<int64_t>::max()));
    return value;
}
// Fixed-size scalar queries deliberately match the verified retained C# observer.
// Dynamic SID buffers retain their stricter in-buffer SID checks.
const char* tokenStage="none";
std::vector<BYTE> tokenInfo(HANDLE token,TOKEN_INFORMATION_CLASS type,DWORD capacity,
                            const char* api,const char* length) {
    std::vector<BYTE> data(capacity);
    DWORD used=0;
    tokenStage=api;
    require(GetTokenInformation(token,type,data.data(),capacity,&used)!=FALSE);
    tokenStage=length;
    require(used>0 && used<=data.size());data.resize(used);return data;
}
bool safeSid(const std::vector<BYTE>& data,PSID sid) {
    uintptr_t base=reinterpret_cast<uintptr_t>(data.data()),addr=reinterpret_cast<uintptr_t>(sid);
    if(addr<base || addr-base>data.size() || data.size()-(addr-base)<8) return false;
    auto count=*(reinterpret_cast<const BYTE*>(sid)+1);
    return count<=SID_MAX_SUB_AUTHORITIES && 8+4*static_cast<size_t>(count)<=data.size()-(addr-base)
        && IsValidSid(sid)!=FALSE;
}
void sameSid(const std::vector<BYTE>& data,PSID actual,const wchar_t* expected,
             const char* bounds,const char* parse,const char* matchStage) {
    tokenStage=bounds;
    require(safeSid(data,actual));
    tokenStage=parse;
    PSID parsed=nullptr;
    require(ConvertStringSidToSidW(expected,&parsed)!=FALSE);
    bool match=EqualSid(actual,parsed)!=FALSE;
    LocalFree(parsed);
    tokenStage=matchStage;
    require(match);
}
void requireStandardToken(HANDLE process) {
    tokenStage="open";
    HANDLE raw=nullptr;require(OpenProcessToken(process,TOKEN_QUERY,&raw)!=FALSE);Handle token(raw);
    auto user=tokenInfo(token.h,TokenUser,65536,"user-api","user-length");
    require(user.size()>=sizeof(TOKEN_USER));
    auto actual=reinterpret_cast<const TOKEN_USER*>(user.data())->User.Sid;
    tokenStage="user-expected";
    sameSid(user,actual,env(L"HUB_TEST_NODE_STANDARD_SID").c_str(),"user-sid-bounds","user-sid-parse","user-sid-match");
    static_assert(sizeof(TOKEN_ELEVATION)==sizeof(DWORD));
    static_assert(sizeof(TOKEN_ELEVATION_TYPE)==sizeof(DWORD));
    auto elevation=tokenInfo(token.h,TokenElevation,static_cast<DWORD>(sizeof(TOKEN_ELEVATION)),"elevation-api","elevation-length");
    require(elevation.size()==sizeof(TOKEN_ELEVATION));
    tokenStage="elevation-value";
    require(reinterpret_cast<const TOKEN_ELEVATION*>(elevation.data())->TokenIsElevated==0);
    auto kind=tokenInfo(token.h,TokenElevationType,static_cast<DWORD>(sizeof(TOKEN_ELEVATION_TYPE)),"elevation-type-api","elevation-type-length");
    require(kind.size()==sizeof(TOKEN_ELEVATION_TYPE));
    tokenStage="elevation-type-value";
    require(*reinterpret_cast<const TOKEN_ELEVATION_TYPE*>(kind.data())==TokenElevationTypeDefault);
    auto integrity=tokenInfo(token.h,TokenIntegrityLevel,65536,"integrity-api","integrity-length");
    require(integrity.size()>=sizeof(TOKEN_MANDATORY_LABEL));
    sameSid(integrity,reinterpret_cast<const TOKEN_MANDATORY_LABEL*>(integrity.data())->Label.Sid,L"S-1-16-8192",
        "integrity-sid-bounds","integrity-sid-parse","integrity-sid-match");
    auto groups=tokenInfo(token.h,TokenGroups,65536,"groups-api","groups-length");
    constexpr size_t begin=offsetof(TOKEN_GROUPS,Groups);
    require(groups.size()>=begin);
    auto tg=reinterpret_cast<const TOKEN_GROUPS*>(groups.data());
    tokenStage="groups-count";
    require(tg->GroupCount<=(groups.size()-begin)/sizeof(SID_AND_ATTRIBUTES));
    BYTE admin[SECURITY_MAX_SID_SIZE]{};DWORD size=sizeof(admin);
    tokenStage="admin-sid-build";
    require(CreateWellKnownSid(WinBuiltinAdministratorsSid,nullptr,admin,&size)!=FALSE);
    for(DWORD i=0;i<tg->GroupCount;++i) {
        tokenStage="group-sid-bounds";
        require(safeSid(groups,tg->Groups[i].Sid));
        tokenStage="admin-group-match";
        require(!EqualSid(admin,tg->Groups[i].Sid));
    }
    tokenStage="none";
}
DWORD parentPid() {
    Handle snap(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0));
    require(snap.valid());
    PROCESSENTRY32W row{};row.dwSize=sizeof(row);
    require(Process32FirstW(snap.h,&row)!=FALSE);
    DWORD parent=0;
    do { if(row.th32ProcessID==GetCurrentProcessId()) {
        require(parent==0);parent=row.th32ParentProcessID;
    }} while(Process32NextW(snap.h,&row));
    require(GetLastError()==ERROR_NO_MORE_FILES);
    require(parent>1);return parent;
}
int wmain(int argc,wchar_t**argv) {
    const char* phase="preflight";
    try {
        require(argc==4 && env(L"GITHUB_REPOSITORY")==L"brucerry/embedded-linux-diagnostic-hub" &&
            env(L"GITHUB_REF")==L"refs/heads/ci/v060-windows-stock-native-token-trace-20261223" &&
            env(L"RUNNER_ENVIRONMENT")==L"github-hosted" && env(L"GITHUB_RUN_ATTEMPT")==L"1");
        require(sizeof(void*)==8);
        const std::wstring operation(argv[1]);require(operation==L"sample" || operation==L"retired");
        uint64_t pid64=decimal(argv[2]),want=decimal(argv[3]);
        require(pid64>1 && pid64<=0x7fffffff && want<=static_cast<uint64_t>(std::numeric_limits<int64_t>::max()));
        DWORD pid=static_cast<DWORD>(pid64);
        phase="self-image";require(equalPath(image(GetCurrentProcess()),env(L"HUB_TEST_NATIVE_PROBE_IMAGE")));
        phase="self-token";requireStandardToken(GetCurrentProcess());
        phase="self-session";DWORD session=0;require(ProcessIdToSessionId(GetCurrentProcessId(),&session)!=FALSE);
        require(session==decimal(env(L"HUB_TEST_NODE_SESSION").c_str()));
        phase="parent-id";require(parentPid()==pid);
        phase="target-handle";
        DWORD access=PROCESS_QUERY_LIMITED_INFORMATION|SYNCHRONIZE;
        if(operation==L"sample") access|=PROCESS_VM_READ;
        Handle process(OpenProcess(access,FALSE,pid));
        require(process.valid());
        phase="target-birth";uint64_t created=birth(process.h);
        require(created<birth(GetCurrentProcess()));
        phase="target-image";require(equalPath(image(process.h),env(L"HUB_TEST_NODE_IMAGE")));
        require(GetProcessId(process.h)==pid);
        if(operation==L"retired") {
            require(want>0);
            if(created!=want) { std::cout<<"{\"state\":\"different-instance\"}\n"; return 0; }
            phase="target-wait";DWORD state=WaitForSingleObject(process.h,0);
            require(state==WAIT_OBJECT_0 || state==WAIT_TIMEOUT);
            std::cout<<(state==WAIT_TIMEOUT ? "{\"state\":\"still-running\"}\n" : "{\"state\":\"exited-instance\"}\n");
            return 0;
        }
        phase="target-running";require((want==0 || want==created) && WaitForSingleObject(process.h,0)==WAIT_TIMEOUT);
        phase="target-token";requireStandardToken(process.h);
        phase="target-memory";PROCESS_MEMORY_COUNTERS_EX counters{};counters.cb=static_cast<DWORD>(sizeof(counters));
        require(K32GetProcessMemoryInfo(process.h,reinterpret_cast<PPROCESS_MEMORY_COUNTERS>(&counters),static_cast<DWORD>(sizeof(counters)))!=FALSE);
        phase="target-recheck";require(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT && birth(process.h)==created && GetProcessId(process.h)==pid);
        require(equalPath(image(process.h),env(L"HUB_TEST_NODE_IMAGE")));
        std::cout<<"{\"pid\":"<<pid<<",\"created\":\""<<created<<"\",\"workingSetBytes\":"<<counters.WorkingSetSize
            <<",\"privateCommitBytes\":"<<counters.PrivateUsage<<"}\n";
        return 0;
    } catch(...) {
        std::cerr<<"HUB_WINDOWS_NATIVE_PROBE_FAIL="<<phase;
        if(!std::strcmp(phase,"self-token") || !std::strcmp(phase,"target-token")) std::cerr<<" TOKEN_STAGE="<<tokenStage;
        std::cerr<<"\n";
        return 1;
    }
}
