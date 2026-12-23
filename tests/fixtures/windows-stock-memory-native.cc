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
DWORD parentOf(DWORD target) {
    Handle snap(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0));
    require(snap.valid());
    PROCESSENTRY32W row{};row.dwSize=sizeof(row);
    require(Process32FirstW(snap.h,&row)!=FALSE);
    DWORD parent=0;
    do { if(row.th32ProcessID==target) {
        require(parent==0);parent=row.th32ParentProcessID;
    }} while(Process32NextW(snap.h,&row));
    require(GetLastError()==ERROR_NO_MORE_FILES);
    require(parent>1);return parent;
}
DWORD parentPid();
// Synthetic visible peer only: its own fixed button callback sleeps 1500ms,
// then closes its own window normally. No product or other window is touched.
constexpr wchar_t peerClass[]=L"HubSetupMessagePrecursorPeer";
constexpr wchar_t buttonCaption[]=L"Controlled probe";
int callbackCount=0;
bool callbackCompleted=false;
LRESULT CALLBACK peerProc(HWND hwnd,UINT msg,WPARAM wp,LPARAM lp) {
    if(msg==WM_COMMAND && LOWORD(wp)==1 && HIWORD(wp)==BN_CLICKED &&
        reinterpret_cast<HWND>(lp)==GetDlgItem(hwnd,1)) {
        ++callbackCount;
        if(callbackCount!=1)return 0;
        Sleep(1500);callbackCompleted=true;
        if(!SetTimer(hwnd,1,250,nullptr)) {callbackCompleted=false;DestroyWindow(hwnd);return 0;}
        return 0;
    }
    if(msg==WM_TIMER&&wp==1){KillTimer(hwnd,1);DestroyWindow(hwnd);return 0;}
    if(msg==WM_TIMER&&wp==2){KillTimer(hwnd,2);DestroyWindow(hwnd);return 0;}
    if(msg==WM_CLOSE){DestroyWindow(hwnd);return 0;}
    if(msg==WM_DESTROY){PostQuitMessage(callbackCount==1&&callbackCompleted?0:1);return 0;}
    return DefWindowProcW(hwnd,msg,wp,lp);
}
int peerMain(DWORD pid,uint64_t created) {
    require(parentPid()==pid);
    Handle parent(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,FALSE,pid));
    require(parent.valid()&&GetProcessId(parent.h)==pid&&birth(parent.h)==created&&
        WaitForSingleObject(parent.h,0)==WAIT_TIMEOUT&&equalPath(image(parent.h),image(GetCurrentProcess())));
    requireStandardToken(parent.h);
    HINSTANCE instance=GetModuleHandleW(nullptr);
    WNDCLASSW wc{};wc.lpfnWndProc=peerProc;wc.hInstance=instance;wc.lpszClassName=peerClass;
    require(RegisterClassW(&wc)!=0);
    HWND window=CreateWindowExW(0,peerClass,L"Owned synthetic precursor",WS_OVERLAPPEDWINDOW,
        CW_USEDEFAULT,CW_USEDEFAULT,320,180,nullptr,nullptr,instance,nullptr);
    require(window!=nullptr);
    HWND button=CreateWindowExW(0,L"Button",buttonCaption,WS_CHILD|WS_VISIBLE|BS_PUSHBUTTON,
        15,15,200,35,window,reinterpret_cast<HMENU>(1),instance,nullptr);
    require(button!=nullptr);
    require(SetTimer(window,2,10000,nullptr)!=0);
    ShowWindow(window,SW_SHOWNORMAL);UpdateWindow(window);SetActiveWindow(window);SetFocus(button);
    MSG msg{};int status=0;
    while((status=GetMessageW(&msg,nullptr,0,0))>0){TranslateMessage(&msg);DispatchMessageW(&msg);}
    require(status==0);
    return static_cast<int>(msg.wParam);
}
struct WindowSearch { DWORD pid;HWND result;bool ambiguous; };
BOOL CALLBACK findPeer(HWND h,LPARAM value) {
    auto* scan=reinterpret_cast<WindowSearch*>(value);DWORD pid=0;
    if(!GetWindowThreadProcessId(h,&pid)||pid!=scan->pid||!IsWindowVisible(h))return TRUE;
    wchar_t cls[128]{};
    if(GetClassNameW(h,cls,128)>0&&wcscmp(cls,peerClass)==0) {
        if(scan->result)scan->ambiguous=true;else scan->result=h;
    }
    return TRUE;
}
void exactPeerWindow(HWND window,HWND button,DWORD pid) {
    DWORD a=0,b=0;const DWORD ta=GetWindowThreadProcessId(window,&a),tb=GetWindowThreadProcessId(button,&b);
    require(IsWindow(window)&&IsWindowVisible(window)&&IsWindow(button)&&IsWindowVisible(button)&&IsWindowEnabled(button)&&
        a==pid&&b==pid&&ta&&ta==tb&&GetAncestor(button,GA_ROOT)==window&&GetDlgCtrlID(button)==1);
    wchar_t cls[128]{};require(GetClassNameW(button,cls,128)>0&&wcscmp(cls,L"Button")==0);
    wchar_t label[32]{};DWORD_PTR got=0;
    constexpr UINT flags=SMTO_BLOCK|SMTO_ABORTIFHUNG|SMTO_ERRORONEXIT;
    require(SendMessageTimeoutW(button,WM_GETTEXT,32,reinterpret_cast<LPARAM>(label),flags,30,&got)!=0&&
        got==wcslen(buttonCaption)&&wcscmp(label,buttonCaption)==0);
}
void runPeer(bool longBudget) {
    const std::wstring own=image(GetCurrentProcess());
    require(own.find(L'"')==std::wstring::npos);
    std::wstring command=L"\""+own+L"\" dialog-peer "+std::to_wstring(GetCurrentProcessId())+L" "+std::to_wstring(birth(GetCurrentProcess()));
    STARTUPINFOW si{};si.cb=sizeof(si);PROCESS_INFORMATION pi{};
    require(CreateProcessW(own.c_str(),command.data(),nullptr,nullptr,FALSE,0,nullptr,nullptr,&si,&pi)!=FALSE);
    Handle process(pi.hProcess),thread(pi.hThread);require(process.valid()&&thread.valid()&&GetProcessId(process.h)==pi.dwProcessId&&parentOf(pi.dwProcessId)==GetCurrentProcessId());
    const uint64_t created=birth(process.h);require(created>birth(GetCurrentProcess())&&equalPath(image(process.h),own));
    requireStandardToken(process.h);DWORD session=0,ours=0;
    require(ProcessIdToSessionId(pi.dwProcessId,&session)&&ProcessIdToSessionId(GetCurrentProcessId(),&ours)&&session==ours);
    HWND window=nullptr;const auto until=GetTickCount64()+3000;
    while(GetTickCount64()<until){
        require(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT);
        WindowSearch scan{pi.dwProcessId,nullptr,false};require(EnumWindows(findPeer,reinterpret_cast<LPARAM>(&scan))&&!scan.ambiguous);
        if(scan.result){window=scan.result;break;}Sleep(20);
    }
    require(window!=nullptr);HWND button=GetDlgItem(window,1);require(button!=nullptr);
    exactPeerWindow(window,button,pi.dwProcessId);
    require(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT&&birth(process.h)==created&&
        GetProcessId(process.h)==pi.dwProcessId&&equalPath(image(process.h),own));
    constexpr UINT flags=SMTO_BLOCK|SMTO_ABORTIFHUNG|SMTO_ERRORONEXIT;
    DWORD_PTR result=0;const auto t=GetTickCount64();SetLastError(ERROR_SUCCESS);
    const auto sent=SendMessageTimeoutW(button,BM_CLICK,0,0,flags,longBudget?3000:1000,&result);
    const DWORD error=GetLastError();const auto elapsed=GetTickCount64()-t;
    // The callback itself owns normal closure. No second message, retry, or force.
    require(WaitForSingleObject(process.h,5000)==WAIT_OBJECT_0&&birth(process.h)==created&&GetProcessId(process.h)==pi.dwProcessId);
    DWORD code=1;require(GetExitCodeProcess(process.h,&code)&&code==0);
    if(longBudget)require(sent!=0&&elapsed>=1400&&elapsed<=3500);
    else require(sent==0&&(error==ERROR_TIMEOUT||error==ERROR_SUCCESS)&&elapsed>=900&&elapsed<=1400);
    std::cout<<(longBudget?"HUB_SETUP_MESSAGE_PRECURSOR=separate-returned-ordinary-close":"HUB_SETUP_MESSAGE_PRECURSOR=one-second-nonreturn-ordinary-close")
        <<(longBudget?"":error==ERROR_TIMEOUT?" ERROR=timeout":" ERROR=zero-unconfirmed")<<"\n";
}
DWORD parentPid(){return parentOf(GetCurrentProcessId());}
int wmain(int argc,wchar_t**argv) {
    const char* phase="preflight";
    try {
        require(argc==4 && env(L"GITHUB_REPOSITORY")==L"brucerry/embedded-linux-diagnostic-hub" &&
            env(L"GITHUB_REF")==L"refs/heads/ci/v060-windows-setup-message-precursor-20261223" &&
            env(L"RUNNER_ENVIRONMENT")==L"github-hosted" && env(L"GITHUB_RUN_ATTEMPT")==L"1");
        require(sizeof(void*)==8);
        const std::wstring operation(argv[1]);require(operation==L"sample" || operation==L"retired" || operation==L"dialog-controller" || operation==L"dialog-peer");
        uint64_t pid64=decimal(argv[2]),want=decimal(argv[3]);
        require(pid64>1 && pid64<=0x7fffffff && want<=static_cast<uint64_t>(std::numeric_limits<int64_t>::max()));
        DWORD pid=static_cast<DWORD>(pid64);
        phase="self-image";require(equalPath(image(GetCurrentProcess()),env(L"HUB_TEST_NATIVE_PROBE_IMAGE")));
        phase="self-token";requireStandardToken(GetCurrentProcess());
        phase="self-session";DWORD session=0;require(ProcessIdToSessionId(GetCurrentProcessId(),&session)!=FALSE);
        require(session==decimal(env(L"HUB_TEST_NODE_SESSION").c_str()));
        phase="parent-id";require(parentPid()==pid);
        if(operation==L"dialog-peer"){phase="dialog-peer";return peerMain(pid,want);}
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
        if(operation==L"dialog-controller"){
            phase="dialog-short";runPeer(false);
            phase="dialog-long";runPeer(true);return 0;
        }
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
