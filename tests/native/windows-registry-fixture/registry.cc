// Isolated read-only packaged-caller prerequisite diagnostic. No transaction or registry mutation.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <tlhelp32.h>
#include <shlobj.h>
#include <bcrypt.h>
#ifndef PSAPI_VERSION
#define PSAPI_VERSION 2
#endif
#include <psapi.h>
#ifndef HUB_DIAGNOSTIC_SETUP_RUN
#error Diagnostic only: a fixed numeric run ID is required
#endif
#define HUB_WIDEN_INNER(x) L##x
#define HUB_WIDEN(x) HUB_WIDEN_INNER(x)
#include <array>
#include <string>
#include <vector>
#include <cstdio>
#include <cwchar>
#include <cstdint>
#include <cstddef>
#include <algorithm>

namespace {
using Text = std::wstring;
constexpr std::array<const wchar_t*,5> parentParts{L"Software",L"Microsoft",L"Windows",L"CurrentVersion",L"Uninstall"};
struct Handle {
 HANDLE h = nullptr;
 explicit Handle(HANDLE h_=nullptr):h(h_) {}
 ~Handle(){ if(h && h!=INVALID_HANDLE_VALUE) CloseHandle(h); }
 Handle(const Handle&)=delete; Handle& operator=(const Handle&)=delete;
 bool close(){ if(!h||h==INVALID_HANDLE_VALUE)return true; HANDLE old=h; h=nullptr; return CloseHandle(old)!=0; }
};
struct Key {
 HKEY h=nullptr;
 ~Key(){ if(h) RegCloseKey(h); }
 Key()=default; Key(const Key&)=delete; Key& operator=(const Key&)=delete;
 bool close(){ if(!h) return true; HKEY old=h; h=nullptr; return RegCloseKey(old)==ERROR_SUCCESS; }
};
bool eq(const Text&a,const Text&b){
 return CompareStringOrdinal(a.c_str(),static_cast<int>(a.size()),b.c_str(),static_cast<int>(b.size()),TRUE)==CSTR_EQUAL;
}
bool uuid(const Text&s){
 if(s.size()!=36||s[14]!=L'4'||Text(L"89ab").find(s[19])==Text::npos)return false;
 for(size_t i=0;i<s.size();++i){
  if(i==8||i==13||i==18||i==23){if(s[i]!=L'-')return false;}
  else if(Text(L"0123456789abcdef").find(s[i])==Text::npos)return false;
 } return true;
}
bool freshUuid(Text& out){
 std::array<BYTE,16>bytes{};
 if(BCryptGenRandom(nullptr,bytes.data(),static_cast<ULONG>(bytes.size()),BCRYPT_USE_SYSTEM_PREFERRED_RNG)!=0)return false;
 bytes[6]=static_cast<BYTE>((bytes[6]&0x0f)|0x40);
 bytes[8]=static_cast<BYTE>((bytes[8]&0x3f)|0x80);
 constexpr wchar_t hex[]=L"0123456789abcdef";
 out.clear();out.reserve(36);
 for(size_t i=0;i<bytes.size();++i){
  if(i==4||i==6||i==8||i==10)out.push_back(L'-');
  out.push_back(hex[bytes[i]>>4]);out.push_back(hex[bytes[i]&15]);
 }
 return uuid(out);
}
bool rootName(const Text&s){
 if(s.size()<4||s.size()>1024||!((s[0]>=L'A'&&s[0]<=L'Z')||(s[0]>=L'a'&&s[0]<=L'z'))||
  s[1]!=L':'||s[2]!=L'\\'||s.back()==L'\\')return false;
 size_t start=3;
 for(size_t i=3;i<=s.size();++i){
  if(i==s.size()||s[i]==L'\\'){
   if(i==start||s[i-1]==L'.'||s[i-1]==L' ')return false;
   start=i+1;
  }else if(s[i]<32||s[i]==127||Text(L"\"<>|?*:/").find(s[i])!=Text::npos)return false;
 }
 return true;
}
bool fixtureRoot(const Text&root){
 const Text run=HUB_WIDEN(HUB_DIAGNOSTIC_SETUP_RUN);
 if(run.empty()||run.size()>21||run[0]==L'0')return false;
 for(wchar_t c:run) if(c<L'0'||c>L'9')return false;
 PWSTR base=nullptr;
 const HRESULT hr=SHGetKnownFolderPath(FOLDERID_LocalAppData,0,nullptr,&base);
 if(FAILED(hr)||!base){if(base)CoTaskMemFree(base);return false;}
 const Text selected=Text(base)+L"\\HubObservedSetup-"+run;
 CoTaskMemFree(base);
 return rootName(selected)&&eq(selected,root);
}
bool parsePid(const Text&s,DWORD&pid){
 if(s.empty()||s.size()>10||s[0]==L'0')return false;
 uint64_t n=0;for(wchar_t c:s){if(c<L'0'||c>L'9')return false;n=n*10+(c-L'0'); if(n>0x7fffffff)return false;}
 pid=static_cast<DWORD>(n);return pid!=0;
}
bool processPath(HANDLE h,Text&out){
 std::array<wchar_t,32768>p{};DWORD n=static_cast<DWORD>(p.size());
 if(!QueryFullProcessImageNameW(h,0,p.data(),&n)||n==0||n>=p.size())return false;
 out.assign(p.data(),n);return true;
}
bool ownImage(Text&out){
 std::array<wchar_t,32768>p{};DWORD n=GetModuleFileNameW(nullptr,p.data(),static_cast<DWORD>(p.size()));
 if(n==0||n>=p.size())return false;out.assign(p.data(),n);return true;
}
struct ImageFacts {
 DWORD volume=0,high=0,low=0,sizeHigh=0,sizeLow=0;
 Text mapped,finalName;
};
const char* selfImageFacts(HANDLE file,ImageFacts&facts){
 BY_HANDLE_FILE_INFORMATION f{};
 if(!GetFileInformationByHandle(file,&f)||f.nNumberOfLinks!=1||
  (f.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT))||
  (!f.nFileIndexHigh&&!f.nFileIndexLow))return "self-info";
 std::array<wchar_t,32768>mapped{},finalName{};
 const HMODULE module=GetModuleHandleW(nullptr);if(!module)return "self-module";
 DWORD a=K32GetMappedFileNameW(GetCurrentProcess(),reinterpret_cast<LPVOID>(module),mapped.data(),static_cast<DWORD>(mapped.size()));
 DWORD b=GetFinalPathNameByHandleW(file,finalName.data(),static_cast<DWORD>(finalName.size()),VOLUME_NAME_NT|FILE_NAME_NORMALIZED);
 if(!a||a>=mapped.size())return "self-mapped";
 if(!b||b>=finalName.size())return "self-final";
 facts.mapped.assign(mapped.data(),a);facts.finalName.assign(finalName.data(),b);
 if(facts.mapped.rfind(L"\\Device\\",0)!=0||!eq(facts.mapped,facts.finalName))return "self-name";
 facts.volume=f.dwVolumeSerialNumber;facts.high=f.nFileIndexHigh;facts.low=f.nFileIndexLow;
 facts.sizeHigh=f.nFileSizeHigh;facts.sizeLow=f.nFileSizeLow;
 return facts.sizeHigh==0&&facts.sizeLow>=256&&facts.sizeLow<=1024*1024?nullptr:"self-size";
}
bool sameImageFacts(const ImageFacts&a,const ImageFacts&b){
 return a.volume==b.volume&&a.high==b.high&&a.low==b.low&&a.sizeHigh==b.sizeHigh&&a.sizeLow==b.sizeLow&&
  eq(a.mapped,b.mapped)&&eq(a.finalName,b.finalName);
}
enum class Query { ok, size_api, size_len, read_api, read_len };
Query tokenUserInfo(HANDLE token,std::vector<BYTE>&v,DWORD&actual){
 DWORD n=0;SetLastError(ERROR_SUCCESS);
 if(GetTokenInformation(token,TokenUser,nullptr,0,&n)||GetLastError()!=ERROR_INSUFFICIENT_BUFFER)return Query::size_api;
 if(n==0||n>65536)return Query::size_len;
 v.resize(n);actual=0;
 if(!GetTokenInformation(token,TokenUser,v.data(),n,&actual))return Query::read_api;
 return actual<=n?Query::ok:Query::read_len;
}
const char* userQueryReason(Query q,bool self){
 switch(q){
  case Query::size_api:return self?"ou-size-api":"pu-size-api";
  case Query::size_len:return self?"ou-size-len":"pu-size-len";
  case Query::read_api:return self?"ou-read-api":"pu-read-api";
  case Query::read_len:return self?"ou-read-len":"pu-read-len";
  default:return nullptr;
 }
}
// TOKEN_ELEVATION is one fixed DWORD. Previous NULL/0 sizing was actually refused
// while this documented exact-size operation succeeded on the same held ordinary token.
static_assert(sizeof(TOKEN_ELEVATION)==sizeof(DWORD),"Fixed elevation record must be one DWORD");
const char* fixedElevation(HANDLE token,bool self,TOKEN_ELEVATION&fixed){
 DWORD got=0;
 if(!GetTokenInformation(token,TokenElevation,&fixed,static_cast<DWORD>(sizeof(fixed)),&got))
  return self?"oe-read-api":"pe-read-api";
 if(got!=sizeof(fixed))return self?"oe-read-len":"pe-read-len";
 return nullptr;
}
const char* validatedUserSid(const std::vector<BYTE>&v,DWORD actual,bool self,PSID&sid){
 // Diagnostic bounds hardening before IsValidSid / GetLengthSid; retain exactly the SID equality test.
 if(v.size()<sizeof(TOKEN_USER)||actual<sizeof(TOKEN_USER)||actual>v.size())return self?"ou-meta-len":"pu-meta-len";
 const auto* user=reinterpret_cast<const TOKEN_USER*>(v.data());
 sid=user->User.Sid;
 const uintptr_t base=reinterpret_cast<uintptr_t>(v.data()),p=reinterpret_cast<uintptr_t>(sid);
 if(!sid||p<base||p%alignof(DWORD)!=0||p-base>actual||
    actual-(p-base)<offsetof(SID,SubAuthority))return self?"ou-sid-range":"pu-sid-range";
 if(!IsValidSid(sid))return self?"ou-sid-valid":"pu-sid-valid";
 const DWORD size=GetLengthSid(sid);
 if(size<offsetof(SID,SubAuthority)||size>actual-(p-base))return self?"ou-sid-size":"pu-sid-size";
 return nullptr;
}
const char* ordinarySameUser(HANDLE parent){
 HANDLE a=nullptr,b=nullptr;
 if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&a)||!a||a==INVALID_HANDLE_VALUE)return "own-token-open";
 Handle ah(a);
 if(!OpenProcessToken(parent,TOKEN_QUERY,&b)||!b||b==INVALID_HANDLE_VALUE)return "par-token-open";
 Handle bh(b);
 std::vector<BYTE>au,bu;DWORD auActual=0,buActual=0;TOKEN_ELEVATION ae{},be{};
 Query q=tokenUserInfo(a,au,auActual);
 if(const char* reason=userQueryReason(q,true))return reason;
 q=tokenUserInfo(b,bu,buActual);
 if(const char* reason=userQueryReason(q,false))return reason;
 if(const char* reason=fixedElevation(a,true,ae))return reason;
 if(const char* reason=fixedElevation(b,false,be))return reason;
 PSID own=nullptr,other=nullptr;
 if(const char* reason=validatedUserSid(au,auActual,true,own))return reason;
 if(const char* reason=validatedUserSid(bu,buActual,false,other))return reason;
 if(!EqualSid(own,other))return "sid-not-equal";
 if(ae.TokenIsElevated)return "own-elevated";
 if(be.TokenIsElevated)return "par-elevated";
 if(!ah.close())return "own-token-close";
 if(!bh.close())return "par-token-close";
 return nullptr;
}
const char* directParent(DWORD pid,HANDLE parent){
 if(WaitForSingleObject(parent,0)!=WAIT_TIMEOUT)return "pp-alive";
 Handle snap(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0));if(snap.h==INVALID_HANDLE_VALUE)return "pp-snapshot";
 PROCESSENTRY32W e{};e.dwSize=sizeof(e);if(!Process32FirstW(snap.h,&e))return "pp-first";
 bool matched=false;do{if(e.th32ProcessID==GetCurrentProcessId()){
  if(matched||e.th32ParentProcessID!=pid)return "pp-relation";matched=true;
 }}while(Process32NextW(snap.h,&e));
 if(GetLastError()!=ERROR_NO_MORE_FILES||!matched)return "pp-enum";
 Text self,caller;const Text tail=L"\\resources\\windows-setup-registry.exe";
 if(!ownImage(self)||!processPath(parent,caller)||self.size()<=tail.size()||
 !eq(self.substr(self.size()-tail.size()),tail)||!eq(caller,self.substr(0,self.size()-tail.size())+L"\\Diagnostic Hub.exe"))return "pp-image";
 if(const char* reason=ordinarySameUser(parent))return reason;
 return WaitForSingleObject(parent,0)==WAIT_TIMEOUT?nullptr:"pp-late";
}
// Missing final parent proof only: exact one-component ordinary name, never follow a link,
// inspect no contents and never modify a shared existing parent. File-not-found only.
bool ordinaryUninstallAbsent(HKEY currentVersion){
 HKEY found=nullptr;
 const LSTATUS rc=RegOpenKeyExW(currentVersion,L"Uninstall",REG_OPTION_OPEN_LINK,
  KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|KEY_WOW64_64KEY,&found);
 if(rc==ERROR_SUCCESS){
  if(found&&found!=currentVersion){Key opened;opened.h=found;(void)opened.close();}
  return false;
 }
 return rc==ERROR_FILE_NOT_FOUND&&found==nullptr;
}
int reply(const char*s,int code){if(std::fputs(s,stdout)==EOF||std::fflush(stdout)!=0)return 3;return code;}
int refuse(const char* phase){return reply(phase,2);}
}
int wmain(int argc,wchar_t**argv){
 // Exact original pretransaction admission only. No registration child read or transaction.
 if(argc!=3)return refuse("arg-count");
 const Text root(argv[2]);DWORD pid=0;
 if(!parsePid(argv[1],pid))return refuse("arg-pid");
 if(!rootName(root))return refuse("arg-root");
 if(!fixtureRoot(root))return refuse("arg-folder");
 Text id;if(!freshUuid(id))return refuse("arg-uuid");
 Handle parent(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,FALSE,pid));
 if(!parent.h)return refuse("parent-open");
 if(const char* reason=directParent(pid,parent.h))return refuse(reason);
 Text image;if(!ownImage(image))return refuse("self-path");
 Handle selfPin(CreateFileW(image.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr));
 ImageFacts beforeImage{};
 if(!selfPin.h||selfPin.h==INVALID_HANDLE_VALUE)return refuse("self-open");
 if(const char* reason=selfImageFacts(selfPin.h,beforeImage))return refuse(reason);
 Key current,user;
 if(RegOpenCurrentUser(KEY_READ,&current.h)!=ERROR_SUCCESS)return refuse("hkcu-open");
 std::array<Key,parentParts.size()> ancestors;
 constexpr std::array<const char*,5> openReason{"anc1-open","anc2-open","anc3-open","anc4-open","anc5-open"};
 constexpr std::array<const char*,5> linkReason{"anc1-link","anc2-link","anc3-link","anc4-link","anc5-link"};
 HKEY previous=current.h;bool missingParent=false;
 for(size_t i=0;i<parentParts.size();++i){
  const REGSAM access=KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|KEY_WOW64_64KEY|
   (i+1==parentParts.size()?KEY_CREATE_SUB_KEY:0);
  const LSTATUS ancestorRc=RegOpenKeyExW(previous,parentParts[i],REG_OPTION_OPEN_LINK,access,&ancestors[i].h);
  if(ancestorRc!=ERROR_SUCCESS){
   if(i+1!=parentParts.size()||ancestorRc!=ERROR_FILE_NOT_FOUND||ancestors[i].h)return refuse(openReason[i]);
   HKEY reopened=nullptr;
   const LSTATUS rc=RegOpenKeyExW(previous,L"",0,
    KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|KEY_CREATE_SUB_KEY|KEY_WOW64_64KEY,&reopened);
   if(rc!=ERROR_SUCCESS||!reopened)return refuse("parent-reopen");
   if(reopened==previous||reopened==current.h)return refuse("parent-alias");
   for(const auto& ancestor:ancestors)if(reopened==ancestor.h)return refuse("parent-alias");
   user.h=reopened;
   DWORD type=0,size=0;
   if(RegQueryValueExW(user.h,L"SymbolicLinkValue",nullptr,&type,nullptr,&size)!=ERROR_FILE_NOT_FOUND)return refuse("parent-link");
   missingParent=true;break;
  }
  DWORD type=0,size=0;
  if(RegQueryValueExW(ancestors[i].h,L"SymbolicLinkValue",nullptr,&type,nullptr,&size)!=ERROR_FILE_NOT_FOUND)return refuse(linkReason[i]);
  previous=ancestors[i].h;
 }
 if(!missingParent){user.h=ancestors.back().h;ancestors.back().h=nullptr;}
 if(!current.close())return refuse("close-hkcu");
 for(auto& ancestor:ancestors)if(!ancestor.close())return refuse("close-anc");
 if(missingParent&&!ordinaryUninstallAbsent(user.h))return refuse("parent-absent");
 if(WaitForSingleObject(parent.h,0)!=WAIT_TIMEOUT)return refuse("parent-late");
 if(!user.close())return refuse("close-user");
 ImageFacts afterImage{};
 if(const char* reason=selfImageFacts(selfPin.h,afterImage))return refuse(reason);
 if(!sameImageFacts(beforeImage,afterImage))return refuse("self-recheck");
 if(!selfPin.close())return refuse("self-close");
 if(WaitForSingleObject(parent.h,0)!=WAIT_TIMEOUT)return refuse("parent-late");
 if(!parent.close())return refuse("parent-close");
 return reply(missingParent?"admit-missing":"admit-present",0);
}
