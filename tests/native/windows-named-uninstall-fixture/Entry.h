// Exact hosted-only named Uninstall observation fixture entry. No arbitrary
// registry endpoint. Actual native module/standard account/child custody,
// one private GO and one absolute monotonic deadline. No implicit cleanup.
#ifndef HUB_NAMED_UNINSTALL_FIXTURE_ENTRY_H
#define HUB_NAMED_UNINSTALL_FIXTURE_ENTRY_H
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <sddl.h>
#include <userenv.h>
#include <tlhelp32.h>
#ifndef PSAPI_VERSION
#define PSAPI_VERSION 2
#endif
#include <psapi.h>
#include <array>
#include <vector>
#include <string>
#include <string_view>
#include <cstdio>
#include <cstdint>
#include <cstddef>
#include <cstring>
#include <algorithm>
#include "registry-key-name-observer.h"
// Static import address is observed only; actual name query always uses the
// exact separately compiled observer. No dynamic resolution or alternate.
enum NativeKeyNameInformationClass : int { native_key_name_information = 3 };
extern "C" __declspec(dllimport) LONG NTAPI NtQueryKey(HANDLE,NativeKeyNameInformationClass,PVOID,ULONG,PULONG);
namespace named_uninstall_fixture {
using Text=std::wstring;using View=std::wstring_view;
namespace obs=diagnostic_hub::windows_registration;
constexpr REGSAM ReadKey=KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|KEY_WOW64_64KEY;
bool valid(HANDLE h){return h&&h!=INVALID_HANDLE_VALUE;}
bool realKey(HKEY h){
 if(!valid(h)||h==HKEY_CURRENT_USER||h==HKEY_USERS||h==HKEY_CLASSES_ROOT||
  h==HKEY_LOCAL_MACHINE||h==HKEY_CURRENT_CONFIG||h==HKEY_PERFORMANCE_DATA)return false;
#ifdef HKEY_CURRENT_USER_LOCAL_SETTINGS
 if(h==HKEY_CURRENT_USER_LOCAL_SETTINGS)return false;
#endif
#ifdef HKEY_PERFORMANCE_TEXT
 if(h==HKEY_PERFORMANCE_TEXT)return false;
#endif
#ifdef HKEY_PERFORMANCE_NLSTEXT
 if(h==HKEY_PERFORMANCE_NLSTEXT)return false;
#endif
#ifdef HKEY_DYN_DATA
 if(h==HKEY_DYN_DATA)return false;
#endif
 return true;
}
bool eq(View a,View b){
 return !a.empty()&&a.size()==b.size()&&CompareStringOrdinal(a.data(),static_cast<int>(a.size()),b.data(),static_cast<int>(b.size()),TRUE)==CSTR_EQUAL;
}
bool number(View s,std::uint64_t&v){
 if(s.empty()||s.size()>20||s.front()==L'0')return false;
 v=0;for(wchar_t c:s){if(c<L'0'||c>L'9')return false;const auto d=static_cast<std::uint64_t>(c-L'0');
  if(v>(UINT64_MAX-d)/10)return false;v=v*10+d;}
 return v!=0;
}
bool nonceText(View s){return s.size()==32&&s.find_first_not_of(L"0123456789abcdef")==View::npos;}
[[noreturn]] void park(){for(;;)Sleep(10000);}
struct ImageFacts {
 FILE_ID_INFO id{};DWORD links=0;std::uint64_t size=0;Text mapped,finalName;
};
bool equalId(const FILE_ID_INFO&a,const FILE_ID_INFO&b){
 return a.VolumeSerialNumber==b.VolumeSerialNumber&&
  std::memcmp(a.FileId.Identifier,b.FileId.Identifier,sizeof(a.FileId.Identifier))==0;
}
bool sameFacts(const ImageFacts&a,const ImageFacts&b){
 return equalId(a.id,b.id)&&a.links==b.links&&a.size==b.size&&eq(a.mapped,b.mapped)&&eq(a.finalName,b.finalName);
}
struct Admission {
 HANDLE parent=nullptr,selfFile=nullptr,ntdllFile=nullptr,ownToken=nullptr,parentToken=nullptr,snapshot=nullptr,threadToken=nullptr;
 LPWSTR ownSidString=nullptr,parentSidString=nullptr;
 HMODULE ownModule=nullptr,ntdllModule=nullptr; // borrowed, unchanged refcount
 ImageFacts selfFacts{},dllFacts{};
 Text sid,profile,parentExe,mode,nonce,selfPath,dllPath;
 std::uint64_t deadline=0;DWORD pid=0;
 bool live()const{return deadline&&GetTickCount64()<deadline&&valid(parent)&&WaitForSingleObject(parent,0)==WAIT_TIMEOUT;}
 bool noninherit(HANDLE h){DWORD flags=0;return valid(h)&&GetHandleInformation(h,&flags)&&!(flags&HANDLE_FLAG_INHERIT);}
 bool distinct(const HANDLE&h){
  if(!noninherit(h))return false;
  const HANDLE*const all[]={&parent,&selfFile,&ntdllFile,&ownToken,&parentToken,&snapshot,&threadToken};
  for(auto p:all)if(p!=&h&&*p==h)return false;
  return true;
 }
 bool distinctRegistry(HKEY h)const{
  if(!realKey(h))return false;
  for(HANDLE k:{parent,selfFile,ntdllFile,ownToken,parentToken,snapshot,threadToken})if(h==k)return false;
  return true;
 }
 bool noThread(){
  if(threadToken)return false;
  if(OpenThreadToken(GetCurrentThread(),TOKEN_QUERY,TRUE,&threadToken))return false;
  return !threadToken&&GetLastError()==ERROR_NO_TOKEN;
 }
 bool tokenCheck(const HANDLE&token,LPWSTR&sidString,const Text*expectedProfile){
  if(!live()||!distinct(token)||sidString)return false;
  TOKEN_ELEVATION elevation{};DWORD got=0;
  static_assert(sizeof(TOKEN_ELEVATION)==sizeof(DWORD));
  if(!GetTokenInformation(token,TokenElevation,&elevation,static_cast<DWORD>(sizeof(elevation)),&got)||got!=sizeof(elevation)||elevation.TokenIsElevated)return false;
  TOKEN_ELEVATION_TYPE type=TokenElevationTypeFull;
  if(!GetTokenInformation(token,TokenElevationType,&type,static_cast<DWORD>(sizeof(type)),&got)||got!=sizeof(type)||type!=TokenElevationTypeDefault)return false;
  DWORD n=0;SetLastError(ERROR_SUCCESS);
  if(GetTokenInformation(token,TokenUser,nullptr,0,&n)||GetLastError()!=ERROR_INSUFFICIENT_BUFFER||n<sizeof(TOKEN_USER)||n>65536)return false;
  std::vector<BYTE>buf(n);got=0;
  if(!GetTokenInformation(token,TokenUser,buf.data(),n,&got)||got<sizeof(TOKEN_USER)||got>n)return false;
  const auto* u=reinterpret_cast<const TOKEN_USER*>(buf.data());PSID p=u->User.Sid;
  const auto base=reinterpret_cast<std::uintptr_t>(buf.data()),at=reinterpret_cast<std::uintptr_t>(p);
  if(!p||at<base||at%alignof(DWORD)||at-base>got||got-(at-base)<offsetof(SID,SubAuthority))return false;
  const auto* rawSid=static_cast<const SID*>(p);
  const auto required=offsetof(SID,SubAuthority)+static_cast<size_t>(rawSid->SubAuthorityCount)*sizeof(DWORD);
  if(rawSid->SubAuthorityCount>SID_MAX_SUB_AUTHORITIES||required>got-(at-base)||!IsValidSid(p)||GetLengthSid(p)!=required)return false;
  if(!ConvertSidToStringSidW(p,&sidString)||!sidString||sid!=sidString)return false;
  if(expectedProfile){
   std::array<wchar_t,32768> name{};DWORD cap=static_cast<DWORD>(name.size());
   if(!GetUserProfileDirectoryW(token,name.data(),&cap)||!cap||cap>name.size())return false;
   const auto end=std::find(name.begin(),name.end(),L'\0');
   if(end==name.end()||!eq(View(name.data(),static_cast<size_t>(end-name.begin())),*expectedProfile))return false;
  }
  return live();
 }
 bool processImage(HANDLE h,const Text&expected){
  std::array<wchar_t,32768> w{};DWORD n=static_cast<DWORD>(w.size());
  return QueryFullProcessImageNameW(h,0,w.data(),&n)&&n&&n<w.size()&&eq(View(w.data(),n),expected);
 }
 bool actualParent(){
  if(!live()||!processImage(parent,parentExe)||!noThread())return false;
  snapshot=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);
  if(!distinct(snapshot))return false;
  PROCESSENTRY32W e{};e.dwSize=sizeof(e);if(!Process32FirstW(snapshot,&e))return false;
  bool found=false;
  do{if(e.th32ProcessID==GetCurrentProcessId()){if(found||e.th32ParentProcessID!=pid)return false;found=true;}}
  while(Process32NextW(snapshot,&e));
  if(GetLastError()!=ERROR_NO_MORE_FILES||!found||!CloseHandle(snapshot))return false;
  snapshot=nullptr;
  return live();
 }
 bool observeImage(const HANDLE&h,HMODULE module,bool singleLink,ImageFacts&f){
  if(!live()||!distinct(h)||!module||GetFileType(h)!=FILE_TYPE_DISK)return false;
  FILE_STANDARD_INFO st{};FILE_ATTRIBUTE_TAG_INFO tag{};
  if(!GetFileInformationByHandleEx(h,FileIdInfo,&f.id,static_cast<DWORD>(sizeof(f.id)))||
     !GetFileInformationByHandleEx(h,FileStandardInfo,&st,static_cast<DWORD>(sizeof(st)))||
     !GetFileInformationByHandleEx(h,FileAttributeTagInfo,&tag,static_cast<DWORD>(sizeof(tag)))||
     st.Directory||st.DeletePending||!st.NumberOfLinks||(singleLink&&st.NumberOfLinks!=1)||
     (tag.FileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT))||
     st.EndOfFile.QuadPart<256||st.EndOfFile.QuadPart>(singleLink?1048576LL:16777216LL))return false;
  BYTE nz=0;for(auto b:f.id.FileId.Identifier)nz=static_cast<BYTE>(nz|b);
  if(!f.id.VolumeSerialNumber||!nz)return false;
  f.links=st.NumberOfLinks;f.size=static_cast<std::uint64_t>(st.EndOfFile.QuadPart);
  std::array<wchar_t,32768>m{},n{};
  DWORD a=K32GetMappedFileNameW(GetCurrentProcess(),reinterpret_cast<LPVOID>(module),m.data(),static_cast<DWORD>(m.size()));
  DWORD b=GetFinalPathNameByHandleW(h,n.data(),static_cast<DWORD>(n.size()),VOLUME_NAME_NT|FILE_NAME_NORMALIZED);
  if(!a||a>=m.size()||!b||b>=n.size()||View(m.data(),a).find(L"\\Device\\")!=0||!eq(View(m.data(),a),View(n.data(),b)))return false;
  f.mapped.assign(m.data(),a);f.finalName.assign(n.data(),b);return live();
 }
 bool modulePath(HMODULE module,Text&v){
  std::array<wchar_t,32768>w{};DWORD n=GetModuleFileNameW(module,w.data(),static_cast<DWORD>(w.size()));
  if(!n||n>=w.size())return false;v.assign(w.data(),n);return true;
 }
 bool importModule(){
  HMODULE actual=nullptr;
  if(!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
     reinterpret_cast<LPCWSTR>(reinterpret_cast<ULONG_PTR>(&NtQueryKey)),&actual)||
     !actual||actual!=GetModuleHandleW(L"ntdll.dll"))return false;
  if(ntdllModule&&actual!=ntdllModule)return false;ntdllModule=actual;return live();
 }
 bool admit(int argc,wchar_t**argv,View basename,View firstMode,View secondMode){
  // pid, SID, exact actual parent exe/profile, closed role, nonce, absolute tick.
  if(argc!=8)return false;
  std::uint64_t parsedPid=0;if(!number(argv[1],parsedPid)||parsedPid>0x7fffffff||!number(argv[7],deadline))return false;
  pid=static_cast<DWORD>(parsedPid);sid=argv[2];parentExe=argv[3];profile=argv[4];mode=argv[5];nonce=argv[6];
  const auto now=GetTickCount64();
  if(deadline<=now||deadline-now>15000||sid.size()>128||sid.find(L"S-1-5-21-")!=0||
     sid.find_first_not_of(L"S-0123456789")!=Text::npos||parentExe.empty()||parentExe.size()>1024||
     profile.empty()||profile.size()>1024||(mode!=firstMode&&mode!=secondMode)||!nonceText(nonce)||!noThread())return false;
  parent=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,FALSE,pid);
  if(!distinct(parent)||!actualParent())return false;
  if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&ownToken)||!distinct(ownToken)||
     !OpenProcessToken(parent,TOKEN_QUERY,&parentToken)||!distinct(parentToken)||
     !tokenCheck(ownToken,ownSidString,&profile)||!tokenCheck(parentToken,parentSidString,nullptr))return false;
  ownModule=GetModuleHandleW(nullptr);
  if(!ownModule||!modulePath(ownModule,selfPath)||selfPath.size()<=basename.size()+1||
     !eq(View(selfPath).substr(selfPath.size()-basename.size()-1),Text(L"\\")+Text(basename))||!importModule())return false;
  std::array<wchar_t,32768>sys{};const UINT n=GetSystemDirectoryW(sys.data(),static_cast<UINT>(sys.size()));
  if(!n||n>=sys.size()||!modulePath(ntdllModule,dllPath)||!eq(dllPath,Text(sys.data(),n)+L"\\ntdll.dll"))return false;
  selfFile=CreateFileW(selfPath.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
  if(!distinct(selfFile)||!observeImage(selfFile,ownModule,true,selfFacts))return false;
  ntdllFile=CreateFileW(dllPath.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
  if(!distinct(ntdllFile)||!observeImage(ntdllFile,ntdllModule,false,dllFacts)||equalId(selfFacts.id,dllFacts.id))return false;
  // Fixed ASCII nonce-bound GO and real pipe EOF, never CRT text EOF.
  const HANDLE in=GetStdHandle(STD_INPUT_HANDLE);
  if(!valid(in)||GetFileType(in)!=FILE_TYPE_PIPE)return false;
  // Standard input is inherited by the admitted parent; it need not have
  // the noninherit flag of our own opened authority handles.
  for(HANDLE h:{parent,selfFile,ntdllFile,ownToken,parentToken,snapshot,threadToken})
   if(in==h)return false;
  std::string expected="GO_HUB_NAMED_UNINSTALL_V1 ";
  for(const wchar_t ch:nonce)expected.push_back(static_cast<char>(ch));
  expected.push_back('\n');
  std::array<char,64> gate{};std::size_t filled=0;
  if(expected.size()>=gate.size())return false;
  while(filled<expected.size()){
   DWORD got=0;if(!live()||!ReadFile(in,gate.data()+filled,static_cast<DWORD>(expected.size()-filled),&got,nullptr)||
     !got||got>expected.size()-filled)return false;
   filled+=got;
  }
  if(std::memcmp(gate.data(),expected.data(),expected.size())!=0||!live())return false;
  DWORD got=0;char extra=0;const BOOL read=ReadFile(in,&extra,1,&got,nullptr);
  const DWORD error=read?ERROR_SUCCESS:GetLastError();
  return !read&&error==ERROR_BROKEN_PIPE&&got==0&&live()&&noThread()&&live();
 }
 bool close(){
  ImageFacts a{},b{};
  if(!live()||!noThread()||!processImage(parent,parentExe)||!importModule()||
     !observeImage(selfFile,ownModule,true,a)||!observeImage(ntdllFile,ntdllModule,false,b)||
     !sameFacts(a,selfFacts)||!sameFacts(b,dllFacts))return false;
  if(!ownSidString||LocalFree(ownSidString)!=nullptr)return false;ownSidString=nullptr;
  if(!parentSidString||LocalFree(parentSidString)!=nullptr)return false;parentSidString=nullptr;
  for(HANDLE* h:{&ntdllFile,&selfFile,&parentToken,&ownToken,&parent}){
   if(!valid(*h)||!CloseHandle(*h))return false;*h=nullptr;
  }
  return GetTickCount64()<deadline;
 }
 int reply(const char*text,int status){
  if(!close()||GetTickCount64()>=deadline||std::fputs(text,stdout)==EOF||std::fflush(stdout)!=0)park();
  return status;
 }
};
struct OrdinaryChain {
 Admission& a;std::array<HKEY,5> keys{};HKEY observed=nullptr;
 explicit OrdinaryChain(Admission&owner):a(owner){}
 bool distinct(const HKEY&h)const{
  if(!a.distinctRegistry(h))return false;for(const auto&k:keys)if(&k!=&h&&k==h)return false;
  return &observed==&h||observed!=h;
 }
 bool noLink(HKEY k)const{
  DWORD type=0,size=0;return a.live()&&RegQueryValueExW(k,L"SymbolicLinkValue",nullptr,&type,nullptr,&size)==ERROR_FILE_NOT_FOUND&&a.live();
 }
 bool named(HKEY h,obs::RegistryNameSlot slot)const{
  return a.live()&&obs::observe_fixed_held_registry_name(h,{slot,a.sid,{},{}})==obs::RegistryNameObservation::matched&&a.live();
 }
 bool open(bool mutate){
  if(!a.live()||!a.noThread())return false;
  // Real current-account root, never predefined HKCU or .Default fallback.
  LSTATUS rc=RegOpenCurrentUser(ReadKey,&keys[0]);
  if(rc!=ERROR_SUCCESS||!distinct(keys[0])||!named(keys[0],obs::RegistryNameSlot::account_root)||!noLink(keys[0]))return false;
  constexpr const wchar_t* leaves[]={L"Software",L"Microsoft",L"Windows",L"CurrentVersion"};
  constexpr obs::RegistryNameSlot slots[]={obs::RegistryNameSlot::software,obs::RegistryNameSlot::microsoft,
    obs::RegistryNameSlot::windows,obs::RegistryNameSlot::current_version};
  for(size_t i=1;i<keys.size();++i){
   if(!a.live())return false;
   const REGSAM access=ReadKey|((mutate&&i==4)?KEY_CREATE_SUB_KEY:0);
   rc=RegOpenKeyExW(keys[i-1],leaves[i-1],REG_OPTION_OPEN_LINK,access,&keys[i]);
   if(rc!=ERROR_SUCCESS||!distinct(keys[i])||!named(keys[i],slots[i-1])||!noLink(keys[i]))return false;
  }
  return a.live();
 }
 HKEY parent()const{return keys[4];}
 enum class Absence { absent,present,unknown };
 Absence absence(){
  if(!a.live()||observed||!named(parent(),obs::RegistryNameSlot::current_version)||!noLink(parent()))return Absence::unknown;
  const LSTATUS s=RegOpenKeyExW(parent(),L"Uninstall",REG_OPTION_OPEN_LINK,ReadKey,&observed);
  if(s==ERROR_FILE_NOT_FOUND&&!observed&&a.live())return Absence::absent;
  if(s==ERROR_SUCCESS&&distinct(observed)&&a.live())return Absence::present;
  return Absence::unknown;
 }
 bool close(){
  if(observed){if(!distinct(observed)||RegCloseKey(observed)!=ERROR_SUCCESS)return false;observed=nullptr;}
  for(size_t i=keys.size();i>0;--i){auto& h=keys[i-1];if(h){if(!distinct(h)||RegCloseKey(h)!=ERROR_SUCCESS)return false;h=nullptr;}}
  return a.live();
 }
};
}
#endif
