// Inert, exact two-symbol runtime diagnostic only. Never part of Setup.
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <delayimp.h>
#include <cstdint>
#include <cstring>
#include <cwchar>
#include "node_api.h"
// This header is generated from the independently verified official ZIP data
// receipt, then pinned in the source overlay before any actual hosted job.
#include "vendor-selected.h"

#if !defined(_WIN32) || !defined(_M_X64) || !defined(BUILDING_NODE_EXTENSION)
#error Unsupported target
#endif
#if NAPI_VERSION != 8 || defined(NAPI_EXPERIMENTAL)
#error Unsupported Node-API selection
#endif

namespace {
constexpr char kVersion[]="napi_get_version";
constexpr char kTag[]="napi_check_object_type_tag";
constexpr char kHost[]="NODE.EXE";
enum class Result {ok,module,named,image,eat,delay_pre,delay_resolve,iat,version,tag,final_iat,close};
enum class NamedFailure {ok,module_path,path_env,path_form,id_env,id_text,open,id_query,tag_query,legacy_query,kind,final_query,final_form,id_mismatch};
const char* marker(Result r,NamedFailure reason,bool addon) noexcept {
    switch(r) {
    case Result::ok: return "HUB_ABI8_RUNTIME_NATIVE_OK\n";
    case Result::module: return "HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=module\n";
    case Result::named:
        switch(reason) {
        case NamedFailure::module_path: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-module-path\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-module-path\n";
        case NamedFailure::path_env: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-path-env\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-path-env\n";
        case NamedFailure::path_form: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-path-form\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-path-form\n";
        case NamedFailure::id_env: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-id-env\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-id-env\n";
        case NamedFailure::id_text: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-id-text\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-id-text\n";
        case NamedFailure::open: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-open\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-open\n";
        case NamedFailure::id_query: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-id-query\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-id-query\n";
        case NamedFailure::tag_query: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-tag-query\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-tag-query\n";
        case NamedFailure::legacy_query: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-legacy-query\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-legacy-query\n";
        case NamedFailure::kind: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-kind\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-kind\n";
        case NamedFailure::final_query: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-final-query\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-final-query\n";
        case NamedFailure::final_form: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-final-form\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-final-form\n";
        case NamedFailure::id_mismatch: return addon?"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-addon-id-mismatch\n":"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named-host-id-mismatch\n";
        case NamedFailure::ok: return "HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=named\n";
        }
        return nullptr;
    case Result::image: return "HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=image\n";
    case Result::eat: return "HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=eat\n";
    case Result::delay_pre: return "HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=delay-pre\n";
    case Result::delay_resolve: return "HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=delay-resolve\n";
    case Result::iat: return "HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=iat\n";
    case Result::version: return "HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=napi-version\n";
    case Result::tag: return "HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=napi-tag\n";
    case Result::final_iat: return "HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=final-iat\n";
    case Result::close: return "HUB_ABI8_RUNTIME_NATIVE_REFUSED phase=native-close\n";
    }
    return nullptr;
}
constexpr DWORD kMaxImage=512u*1024u*1024u;

bool mapped(HMODULE image, const void* address, size_t n, bool code=false) noexcept {
    const auto begin=reinterpret_cast<uintptr_t>(address);
    if (!image || !n || begin>UINTPTR_MAX-n) return false;
    const auto finish=begin+n;
    auto cursor=begin;
    while(cursor<finish) {
        MEMORY_BASIC_INFORMATION m{};
        if(VirtualQuery(reinterpret_cast<const void*>(cursor),&m,sizeof(m))!=sizeof(m)
           || m.AllocationBase!=image || m.Type!=MEM_IMAGE || m.State!=MEM_COMMIT
           || (m.Protect&(PAGE_GUARD|PAGE_NOACCESS))) return false;
        const DWORD prot=m.Protect&0xffu;
        if(code) {
            if(prot!=PAGE_EXECUTE && prot!=PAGE_EXECUTE_READ) return false;
        } else if(prot!=PAGE_READONLY && prot!=PAGE_READWRITE && prot!=PAGE_WRITECOPY
               && prot!=PAGE_EXECUTE_READ && prot!=PAGE_EXECUTE_READWRITE
               && prot!=PAGE_EXECUTE_WRITECOPY) return false;
        const auto region=reinterpret_cast<uintptr_t>(m.BaseAddress);
        if(region>cursor || !m.RegionSize || region>UINTPTR_MAX-m.RegionSize
           || region+m.RegionSize<=cursor) return false;
        cursor=region+m.RegionSize;
    }
    return true;
}
struct Image {
    HMODULE module=nullptr;
    DWORD size=0;
    IMAGE_NT_HEADERS64* nt=nullptr;
    template<class T> T* get(DWORD rva,size_t count=1) const noexcept {
        const auto base=reinterpret_cast<uintptr_t>(module);
        if(!count || count>SIZE_MAX/sizeof(T)) return nullptr;
        const size_t n=count*sizeof(T);
        if(rva>size || n>size-rva || base>UINTPTR_MAX-rva) return nullptr;
        auto* p=reinterpret_cast<T*>(base+rva);
        return mapped(module,p,n)?p:nullptr;
    }
    bool open(HMODULE m,bool dll) noexcept {
        if(!m || !mapped(m,m,sizeof(IMAGE_DOS_HEADER))) return false;
        const auto* dos=reinterpret_cast<const IMAGE_DOS_HEADER*>(m);
        if(dos->e_magic!=IMAGE_DOS_SIGNATURE || dos->e_lfanew<64 || dos->e_lfanew>1048576) return false;
        const auto base=reinterpret_cast<uintptr_t>(m);
        const auto offset=static_cast<DWORD>(dos->e_lfanew);
        if(base>UINTPTR_MAX-offset) return false;
        auto* selected=reinterpret_cast<IMAGE_NT_HEADERS64*>(base+offset);
        if(!mapped(m,selected,sizeof(*selected)) || selected->Signature!=IMAGE_NT_SIGNATURE
           || selected->FileHeader.Machine!=IMAGE_FILE_MACHINE_AMD64
           || selected->FileHeader.SizeOfOptionalHeader!=sizeof(IMAGE_OPTIONAL_HEADER64)
           || !(selected->FileHeader.Characteristics&IMAGE_FILE_EXECUTABLE_IMAGE)
           || ((selected->FileHeader.Characteristics&IMAGE_FILE_DLL)!=0)!=dll
           || selected->OptionalHeader.Magic!=IMAGE_NT_OPTIONAL_HDR64_MAGIC
           || selected->OptionalHeader.NumberOfRvaAndSizes!=IMAGE_NUMBEROF_DIRECTORY_ENTRIES
           || !selected->OptionalHeader.SizeOfImage || selected->OptionalHeader.SizeOfImage>kMaxImage
           || offset>selected->OptionalHeader.SizeOfImage
           || sizeof(*selected)>selected->OptionalHeader.SizeOfImage-offset) return false;
        module=m;size=selected->OptionalHeader.SizeOfImage;nt=selected;return true;
    }
    bool name(DWORD rva,const char* exact,size_t n) const noexcept {
        const auto* p=get<char>(rva,n);
        return p && std::memcmp(p,exact,n)==0;
    }
};
bool export_pair(const Image& i) noexcept {
    if(i.size!=kExpectedElectronImageSize) return false;
    const auto d=i.nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_EXPORT];
    if(d.Size<sizeof(IMAGE_EXPORT_DIRECTORY) || !i.get<unsigned char>(d.VirtualAddress,d.Size)) return false;
    const auto* e=i.get<IMAGE_EXPORT_DIRECTORY>(d.VirtualAddress);
    if(!e || !e->NumberOfFunctions || e->NumberOfFunctions>200000
       || !e->NumberOfNames || e->NumberOfNames>e->NumberOfFunctions) return false;
    const auto* funcs=i.get<DWORD>(e->AddressOfFunctions,e->NumberOfFunctions);
    const auto* names=i.get<DWORD>(e->AddressOfNames,e->NumberOfNames);
    const auto* ords=i.get<WORD>(e->AddressOfNameOrdinals,e->NumberOfNames);
    if(!funcs || !names || !ords) return false;
    if(kExpectedVersionOrdinal<e->Base || kExpectedTagOrdinal<e->Base) return false;
    const DWORD vo=kExpectedVersionOrdinal-e->Base, to=kExpectedTagOrdinal-e->Base;
    if(vo>=e->NumberOfFunctions || to>=e->NumberOfFunctions || vo==to
       || funcs[vo]!=kExpectedVersionRva || funcs[to]!=kExpectedTagRva || funcs[vo]==funcs[to]) return false;
    unsigned v=0,t=0;
    for(DWORD n=0;n<e->NumberOfNames;++n) {
        if(ords[n]>=e->NumberOfFunctions) return false;
        const bool vn=i.name(names[n],kVersion,sizeof(kVersion));
        const bool tn=i.name(names[n],kTag,sizeof(kTag));
        if(vn!=(ords[n]==vo) || tn!=(ords[n]==to)) return false;
        if(vn) ++v;
        if(tn) ++t;
    }
    if(v!=1 || t!=1) return false;
    v=t=0;
    for(DWORD n=0;n<e->NumberOfFunctions;++n) {
        if(funcs[n]==kExpectedVersionRva) ++v;
        if(funcs[n]==kExpectedTagRva) ++t;
    }
    if(v!=1 || t!=1) return false;
    const DWORD targets[2]={kExpectedVersionRva,kExpectedTagRva};
    for(DWORD x:targets) {
        if(x>=d.VirtualAddress && x-d.VirtualAddress<d.Size) return false;
        auto* p=i.get<unsigned char>(x);
        if(!p || !mapped(i.module,p,1,true)) return false;
    }
    return true;
}
struct Delay {
    HMODULE* hmod=nullptr;
    ULONG_PTR* iat=nullptr;
    unsigned version=2,tag=2;
};
bool delay_pair(const Image& i,Delay& out) noexcept {
    const auto d=i.nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_DELAY_IMPORT];
    if(d.Size!=64) return false;
    const auto* p=i.get<DWORD>(d.VirtualAddress,16);
    if(!p || p[0]!=1 || !p[1] || !p[2] || !p[3] || !p[4] || p[5] || p[6] || p[7]
       || !i.name(p[1],kHost,sizeof(kHost))) return false;
    for(unsigned n=8;n<16;++n) if(p[n]) return false;
    const auto* lookup=i.get<ULONGLONG>(p[4],3);
    out.iat=i.get<ULONG_PTR>(p[3],3);
    out.hmod=i.get<HMODULE>(p[2]);
    if(!lookup || !out.iat || !out.hmod || lookup[2] || out.iat[2]) return false;
    for(unsigned n=0;n<2;++n) {
        if(!lookup[n] || lookup[n]>UINT32_MAX-2) return false;
        const auto rva=static_cast<DWORD>(lookup[n]);
        if(i.name(rva+2,kVersion,sizeof(kVersion))) {
            if(out.version!=2) return false;
            out.version=n;
        } else if(i.name(rva+2,kTag,sizeof(kTag))) {
            if(out.tag!=2) return false;
            out.tag=n;
        } else return false;
    }
    return out.version<2 && out.tag<2 && out.version!=out.tag;
}
bool env_exact(const wchar_t* key,wchar_t* out,DWORD capacity,DWORD& n) noexcept {
    n=GetEnvironmentVariableW(key,out,capacity);
    return n>0 && n<capacity && out[n]==L'\0';
}
// A loaded module's spelling is not generally canonicalized by Win32.
// Only the exact independently selected local DOS path is admissible, with
// the single documented extended-DOS spelling for the Node-loaded addon.
// No case-folding, UNC, short name, traversal or other aliases accepted.
bool exact_prefixed(const wchar_t* value,DWORD n,const wchar_t* expected,DWORD len) noexcept {
    constexpr wchar_t prefix[]=L"\\\\?\\";
    return len<=32763 && n==len+4
        && std::wmemcmp(value,prefix,4)==0
        && std::wmemcmp(value+4,expected,len)==0;
}
NamedFailure named_id(HMODULE m,const wchar_t* pathKey,const wchar_t* idKey,
                      bool addon,HANDLE& held) noexcept {
    wchar_t path[32768]{},expected[32768]{},id[49]{};
    DWORD len=0,idlen=0;
    const DWORD actual=GetModuleFileNameW(m,path,32768);
    if(!actual || actual>=32768 || path[actual]!=L'\0') return NamedFailure::module_path;
    if(!env_exact(pathKey,expected,32768,len) || len<4
       || !((expected[0]>=L'A'&&expected[0]<=L'Z')||(expected[0]>=L'a'&&expected[0]<=L'z'))
       || expected[1]!=L':' || expected[2]!=L'\\') return NamedFailure::path_env;
    const bool exactDos=len==actual && std::wmemcmp(path,expected,actual)==0;
    if(!exactDos && !(addon && exact_prefixed(path,actual,expected,len)))
        return NamedFailure::path_form;
    if(!env_exact(idKey,id,49,idlen) || idlen!=48) return NamedFailure::id_env;
    for(unsigned n=0;n<48;++n)
        if(!((id[n]>=L'0'&&id[n]<=L'9')||(id[n]>=L'a'&&id[n]<=L'f')))
            return NamedFailure::id_text;
    // Use the actual loaded module path, not a substituted named path.
    // Parent independently retains the same selected no-write/delete-share
    // file and its full FileIdInfo bytes across this process.
    held=CreateFileW(path,FILE_READ_ATTRIBUTES|SYNCHRONIZE,FILE_SHARE_READ,nullptr,
                     OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
    if(held==INVALID_HANDLE_VALUE) return NamedFailure::open;
    FILE_ID_INFO identity{};
    FILE_ATTRIBUTE_TAG_INFO attr{};
    BY_HANDLE_FILE_INFORMATION basic{};
    if(!GetFileInformationByHandleEx(held,FileIdInfo,&identity,sizeof(identity)))
        return NamedFailure::id_query;
    if(!GetFileInformationByHandleEx(held,FileAttributeTagInfo,&attr,sizeof(attr)))
        return NamedFailure::tag_query;
    if(!GetFileInformationByHandle(held,&basic)) return NamedFailure::legacy_query;
    if(basic.nNumberOfLinks!=1 || (attr.FileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT))
       || (basic.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT)))
        return NamedFailure::kind;
    wchar_t finalPath[32768]{};
    const DWORD finalLen=GetFinalPathNameByHandleW(held,finalPath,32768,0);
    if(!finalLen || finalLen>=32768 || finalPath[finalLen]!=L'\0') return NamedFailure::final_query;
    if(!exact_prefixed(finalPath,finalLen,expected,len)) return NamedFailure::final_form;
    static_assert(sizeof(identity.VolumeSerialNumber)==8);
    static_assert(sizeof(identity.FileId.Identifier)==16);
    unsigned char bytes[24]{};
    std::memcpy(bytes,&identity.VolumeSerialNumber,8);
    std::memcpy(bytes+8,identity.FileId.Identifier,16);
    constexpr wchar_t alphabet[]=L"0123456789abcdef";
    for(unsigned n=0;n<24;++n)
        if(id[2*n]!=alphabet[bytes[n]>>4] || id[2*n+1]!=alphabet[bytes[n]&15]) return NamedFailure::id_mismatch;
    return NamedFailure::ok;
}
bool resolve() noexcept {
    // Only the unchanged official node-gyp hook may resolve NODE.EXE.
    // A delay-load exception cannot be a positive.
    __try { return __HrLoadAllImportsForDll(kHost)==S_OK; }
    __except(EXCEPTION_EXECUTE_HANDLER) { return false; }
}
bool bound(const Image& host,const Image& addon,const Delay& d) noexcept {
    if(GetModuleHandleW(L"libnode.dll")!=nullptr
       || !mapped(addon.module,d.hmod,sizeof(HMODULE))
       || !mapped(addon.module,d.iat,3*sizeof(ULONG_PTR))
       || *d.hmod!=host.module || d.iat[2]) return false;
    const auto base=reinterpret_cast<uintptr_t>(host.module);
    const auto* v=host.get<unsigned char>(kExpectedVersionRva);
    const auto* t=host.get<unsigned char>(kExpectedTagRva);
    if(!v || !t || base>UINTPTR_MAX-kExpectedVersionRva || base>UINTPTR_MAX-kExpectedTagRva) return false;
    return d.iat[d.version]==base+kExpectedVersionRva && d.iat[d.tag]==base+kExpectedTagRva
        && mapped(host.module,v,1,true) && mapped(host.module,t,1,true);
}
Result actual_probe(napi_env env,napi_value exports,HANDLE& hostFile,HANDLE& addonFile,
                    NamedFailure& reason,bool& namedAddon) noexcept {
    HMODULE self=nullptr;
    if(!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                           reinterpret_cast<LPCWSTR>(&actual_probe),&self)) return Result::module;
    const HMODULE h=GetModuleHandleW(nullptr);
    if(!h || !self || h==self || GetModuleHandleW(L"libnode.dll")!=nullptr) return Result::module;
    namedAddon=false;
    reason=named_id(h,L"HUB_ABI8_HOST_PATH",L"HUB_ABI8_HOST_ID",false,hostFile);
    if(reason!=NamedFailure::ok) return Result::named;
    namedAddon=true;
    reason=named_id(self,L"HUB_ABI8_ADDON_PATH",L"HUB_ABI8_ADDON_ID",true,addonFile);
    if(reason!=NamedFailure::ok) return Result::named;
    Image host,addon;Delay d;
    if(!host.open(h,false) || !addon.open(self,true)) return Result::image;
    if(!export_pair(host)) return Result::eat;
    if(!delay_pair(addon,d) || *d.hmod!=nullptr || !d.iat[0] || !d.iat[1]
       || d.iat[0]==d.iat[1] || !mapped(self,reinterpret_cast<const void*>(d.iat[0]),1,true)
       || !mapped(self,reinterpret_cast<const void*>(d.iat[1]),1,true)) return Result::delay_pre;
    if(!resolve()) return Result::delay_resolve;
    if(!bound(host,addon,d)) return Result::iat;
    uint32_t version=0;
    if(napi_get_version(env,&version)!=napi_ok || version<8) return Result::version;
    constexpr napi_type_tag tag{0x7165b7c4a3d29801ULL,0x84fd103e9b7a6c52ULL};
    bool tagged=true;
    if(napi_check_object_type_tag(env,exports,&tag,&tagged)!=napi_ok || tagged) return Result::tag;
    return bound(host,addon,d)?Result::ok:Result::final_iat;
}
} // namespace

NAPI_MODULE_INIT() {
    HANDLE host=INVALID_HANDLE_VALUE,addon=INVALID_HANDLE_VALUE;
    NamedFailure reason=NamedFailure::ok;
    bool namedAddon=false;
    Result result=actual_probe(env,exports,host,addon,reason,namedAddon);
    if(addon!=INVALID_HANDLE_VALUE && !CloseHandle(addon)) result=Result::close;
    if(host!=INVALID_HANDLE_VALUE && !CloseHandle(host)) result=Result::close;
    const char* text=marker(result,reason,namedAddon);
    if(!text) return nullptr;
    const auto n=static_cast<DWORD>(std::strlen(text));
    const HANDLE out=GetStdHandle(STD_OUTPUT_HANDLE);
    DWORD written=0;
    if(out==INVALID_HANDLE_VALUE || !out || GetFileType(out)!=FILE_TYPE_PIPE
       || !WriteFile(out,text,n,&written,nullptr) || written!=n) return nullptr;
    return result==Result::ok?exports:nullptr;
}
