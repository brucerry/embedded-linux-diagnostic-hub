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
void requireRoleToken(HANDLE process,bool restrictedRenderer=false) {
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
    auto integritySid=reinterpret_cast<const TOKEN_MANDATORY_LABEL*>(integrity.data())->Label.Sid;
    if (!restrictedRenderer) {
        sameSid(integrity,integritySid,L"S-1-16-8192","integrity-sid-bounds","integrity-sid-parse","integrity-sid-match");
    } else {
        // Chromium 152 renderer policy initial LOW, delayed UNTRUSTED.
        // Never relabel a restricted renderer medium or infer sandbox role from PID.
        tokenStage="integrity-sid-bounds";require(safeSid(integrity,integritySid));
        PSID low=nullptr,untrusted=nullptr;
        tokenStage="integrity-sid-parse";require(ConvertStringSidToSidW(L"S-1-16-4096",&low)!=FALSE);
        if(!ConvertStringSidToSidW(L"S-1-16-0",&untrusted)) {LocalFree(low);throw Refusal{};}
        bool match=EqualSid(integritySid,low)||EqualSid(integritySid,untrusted);
        LocalFree(low);LocalFree(untrusted);
        tokenStage="integrity-sid-match";require(match);
        tokenStage="renderer-restricted";require(IsTokenRestricted(token.h)!=FALSE);
    }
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
void requireStandardToken(HANDLE process) { requireRoleToken(process,false); }
DWORD parentPid(DWORD wanted=GetCurrentProcessId()) {
    Handle snap(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0));
    require(snap.valid());
    PROCESSENTRY32W row{};row.dwSize=sizeof(row);
    require(Process32FirstW(snap.h,&row)!=FALSE);
    DWORD parent=0;
    do { if(row.th32ProcessID==wanted) {
        require(parent==0);parent=row.th32ParentProcessID;
    }} while(Process32NextW(snap.h,&row));
    require(GetLastError()==ERROR_NO_MORE_FILES);
    require(parent>1);return parent;
}
// Own two exact stock actor handles through ordinary app shutdown. No PID reopen after binding.
struct Actor {
    DWORD pid;Handle h;uint64_t created;
    Actor(DWORD id):pid(id),h(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|PROCESS_VM_READ|SYNCHRONIZE,FALSE,id)),created(0) {
        require(h.valid() && GetProcessId(h.h)==pid);created=birth(h.h);
    }
};
void checkLive(const Actor& actor,const std::wstring& expected) {
    require(WaitForSingleObject(actor.h.h,0)==WAIT_TIMEOUT && GetProcessId(actor.h.h)==actor.pid &&
            birth(actor.h.h)==actor.created && equalPath(image(actor.h.h),expected));
}
void requireRetired(const Actor& actor) {
    require(WaitForSingleObject(actor.h.h,0)==WAIT_OBJECT_0 && GetProcessId(actor.h.h)==actor.pid &&
            birth(actor.h.h)==actor.created);
}
PROCESS_MEMORY_COUNTERS_EX measure(const Actor& a,const std::wstring& expected) {
    checkLive(a,expected);
    PROCESS_MEMORY_COUNTERS_EX counters{};counters.cb=static_cast<DWORD>(sizeof(counters));
    require(K32GetProcessMemoryInfo(a.h.h,reinterpret_cast<PPROCESS_MEMORY_COUNTERS>(&counters),static_cast<DWORD>(sizeof(counters)))!=FALSE);
    checkLive(a,expected);
    require(counters.WorkingSetSize>0 && counters.PrivateUsage>0);
    return counters;
}
void actorFields(const Actor& a,const PROCESS_MEMORY_COUNTERS_EX* counters=nullptr) {
    std::cout<<"{\"pid\":"<<a.pid<<",\"created\":\""<<a.created<<"\",\"imageVerified\":true";
    if(counters) std::cout<<",\"workingSetBytes\":"<<counters->WorkingSetSize<<",\"privateCommitBytes\":"<<counters->PrivateUsage;
    std::cout<<"}";
}
std::string protocolLine() {
    std::string value;
    for(size_t n=0;n<96;++n){
        int c=std::cin.get();
        require(c!=EOF);
        if(c=='\n') return value;
        require(c>=32 && c<127); value.push_back(static_cast<char>(c));
    }
    throw Refusal{};
}
uint64_t protocolDecimal(const std::string& value) {
    require(!value.empty() && value.size()<=19);
    std::wstring wide(value.begin(),value.end());
    return decimal(wide.c_str());
}
int observeStock(int argc,wchar_t**argv,const char*& phase) {
    require(argc==6);
    auto own64=decimal(argv[2]),main64=decimal(argv[3]),renderer64=decimal(argv[4]),ownBirth=decimal(argv[5]);
    require(own64>1 && main64>1 && renderer64>1 && own64<=0x7fffffff && main64<=0x7fffffff &&
            renderer64<=0x7fffffff && own64!=main64 && main64!=renderer64 && own64!=renderer64 && ownBirth>0);
    DWORD owner=static_cast<DWORD>(own64),mainPid=static_cast<DWORD>(main64),rendererPid=static_cast<DWORD>(renderer64);
    phase="stock-self-image";require(equalPath(image(GetCurrentProcess()),env(L"HUB_TEST_NATIVE_PROBE_IMAGE")));
    phase="self-token";requireStandardToken(GetCurrentProcess());
    phase="stock-self-session";DWORD session=0;require(ProcessIdToSessionId(GetCurrentProcessId(),&session)!=FALSE &&
            session==decimal(env(L"HUB_TEST_NODE_SESSION").c_str()));
    phase="stock-parent";require(parentPid()==owner);
    Handle ownerHandle(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,FALSE,owner));
    require(ownerHandle.valid());
    auto ownerImage=env(L"HUB_TEST_NODE_IMAGE"),expected=env(L"HUB_TEST_EXECUTABLE");
    auto checkOwner=[&] {
        require(GetProcessId(ownerHandle.h)==owner && birth(ownerHandle.h)==ownBirth &&
                WaitForSingleObject(ownerHandle.h,0)==WAIT_TIMEOUT &&
                equalPath(image(ownerHandle.h),ownerImage) && parentPid()==owner);
    };
    checkOwner();phase="target-token";requireStandardToken(ownerHandle.h);
    phase="stock-actor-owner";require(parentPid(mainPid)==owner && parentPid(rendererPid)==mainPid);
    phase="stock-actor-handles";Actor main(mainPid),renderer(rendererPid);
    require(ownBirth<main.created && main.created<renderer.created && renderer.created<birth(GetCurrentProcess()));
    auto checkActors=[&]{
        checkOwner();checkLive(main,expected);checkLive(renderer,expected);
        require(parentPid(mainPid)==owner && parentPid(rendererPid)==mainPid);
        DWORD a=0,b=0;require(ProcessIdToSessionId(mainPid,&a)!=FALSE &&
            ProcessIdToSessionId(rendererPid,&b)!=FALSE && a==session && b==session);
        checkLive(main,expected);checkLive(renderer,expected);
    };
    phase="stock-actor-owner";checkActors();
    phase="stock-main-token";requireStandardToken(main.h.h);
    phase="stock-renderer-token";requireRoleToken(renderer.h.h,true);
    phase="stock-bound";checkActors();
    std::cout<<"{\"kind\":\"bound\",\"main\":";actorFields(main);std::cout<<",\"renderer\":";actorFields(renderer);std::cout<<"}"<<std::endl;
    phase="stock-wrong-instance";
    auto wrong=protocolLine();require(wrong.rfind("wrong ",0)==0);
    require(protocolDecimal(wrong.substr(6))!=main.created);checkActors();
    // A mismatched caller creation cannot proceed to memory reading.
    std::cout<<"{\"kind\":\"wrong-instance\"}"<<std::endl;
    phase="stock-sample-command";
    auto command=protocolLine();require(command=="sample "+std::to_string(main.created)+" "+std::to_string(renderer.created));
    phase="stock-sample";checkActors();
    auto mainMemory=measure(main,expected),rendererMemory=measure(renderer,expected);
    checkActors();
    std::cout<<"{\"kind\":\"sample\",\"main\":";actorFields(main,&mainMemory);std::cout<<",\"renderer\":";actorFields(renderer,&rendererMemory);std::cout<<"}"<<std::endl;
    phase="stock-retired-command";require(protocolLine()=="retired");
    phase="stock-retired";checkOwner();
    HANDLE retiredHandles[]={main.h.h,renderer.h.h};
    require(WaitForMultipleObjects(2,retiredHandles,TRUE,14000)==WAIT_OBJECT_0);
    requireRetired(main);requireRetired(renderer);checkOwner();
    std::cout<<"{\"kind\":\"retired\",\"main\":\"exited-instance\",\"renderer\":\"exited-instance\"}"<<std::endl;
    return 0;
}
int wmain(int argc,wchar_t**argv) {
    const char* phase="preflight";
    try {
        require((argc==4 || argc==6) && env(L"GITHUB_REPOSITORY")==L"brucerry/embedded-linux-diagnostic-hub" &&
            env(L"GITHUB_REF")==L"refs/heads/ci/v060-windows-stock-owned-observer-20261223" &&
            env(L"RUNNER_ENVIRONMENT")==L"github-hosted" && env(L"GITHUB_RUN_ATTEMPT")==L"1");
        require(sizeof(void*)==8);
        const std::wstring operation(argv[1]);
        if(operation==L"owned-stock") return observeStock(argc,argv,phase);
        require(argc==4 && (operation==L"sample" || operation==L"retired"));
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
        if(!std::strcmp(phase,"self-token") || !std::strcmp(phase,"target-token") || !std::strcmp(phase,"stock-main-token") || !std::strcmp(phase,"stock-renderer-token")) std::cerr<<" TOKEN_STAGE="<<tokenStage;
        std::cerr<<"\n";
        return 1;
    }
}
