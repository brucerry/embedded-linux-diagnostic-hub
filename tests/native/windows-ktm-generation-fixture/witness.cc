// Independent ordinary read-only witness core; deliberately does not include
// coordinator source, transaction API, mutation, or executable entry.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <array>
#include <string>
#include <set>
#include <vector>
#include <algorithm>
namespace hub_ktm_witness {
using S=std::wstring;
constexpr REGSAM access=KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|KEY_WOW64_64KEY;
struct Held {HKEY h=nullptr;bool close(){if(!h)return true;if(RegCloseKey(h)!=ERROR_SUCCESS)return false;h=nullptr;return true;}};
struct Input {S nonce,install,seed,a,b;};
bool token(const S&x){return x.size()==32&&x.find_first_not_of(L"0123456789abcdef")==S::npos;}
bool valid(const Input&i){
 const std::set<S> all{i.nonce,i.install,i.seed,i.a,i.b};
 return all.size()==5&&std::all_of(all.begin(),all.end(),token);
}
bool open(HKEY p,const S&name,Held&k){
 const LSTATUS rc=RegOpenKeyExW(p,name.c_str(),REG_OPTION_OPEN_LINK,access,&k.h);
 if(k.h==p){k.h=nullptr;return false;}
 if(rc!=ERROR_SUCCESS||!k.h)return false;
 DWORD type=0,size=0;
 return RegQueryValueExW(k.h,L"SymbolicLinkValue",nullptr,&type,nullptr,&size)==ERROR_FILE_NOT_FOUND;
}
bool shape(HKEY key,const std::set<S>&expected){
 DWORD child=0,values=0,maxname=0;
 if(RegQueryInfoKeyW(key,nullptr,nullptr,nullptr,&child,&maxname,nullptr,&values,nullptr,nullptr,nullptr,nullptr)!=ERROR_SUCCESS||
    child!=expected.size()||values!=0||maxname>64)return false;
 std::set<S> got;
 for(DWORD j=0;j<child;++j){
  std::array<wchar_t,65>b{};DWORD n=static_cast<DWORD>(b.size());
  if(RegEnumKeyExW(key,j,b.data(),&n,nullptr,nullptr,nullptr,nullptr)!=ERROR_SUCCESS||n>=b.size())return false;
  if(!got.insert(S(b.data(),n)).second)return false;
 }
 return got==expected;
}
using Fields=std::array<std::pair<S,S>,5>;
Fields fields(const Input&i,const S&gen,const S&op,const S&effect,const S&prior){
 return {{{L"Install",i.install},{L"Generation",gen},{L"Operation",op},{L"Effect",effect},{L"Predecessor",prior}}};
}
bool record(HKEY key,const Fields&expected){
 DWORD children=0,values=0,maxName=0,maxBytes=0;FILETIME first{},last{};
 if(RegQueryInfoKeyW(key,nullptr,nullptr,nullptr,&children,nullptr,nullptr,&values,&maxName,&maxBytes,nullptr,&first)!=ERROR_SUCCESS||
    children||values!=expected.size()||maxName>64||maxBytes>256)return false;
 std::set<S> names;
 for(DWORD n=0;n<values;++n){
  std::array<wchar_t,65>b{};DWORD len=static_cast<DWORD>(b.size());
  if(RegEnumValueW(key,n,b.data(),&len,nullptr,nullptr,nullptr,nullptr)!=ERROR_SUCCESS||len>=b.size()||!names.insert(S(b.data(),len)).second)return false;
 }
 for(const auto&e:expected){
  if(!names.count(e.first))return false;
  std::array<wchar_t,128> buffer{};DWORD bytes=static_cast<DWORD>(buffer.size()*sizeof(wchar_t)),ty=0;
  if(RegQueryValueExW(key,e.first.c_str(),nullptr,&ty,reinterpret_cast<BYTE*>(buffer.data()),&bytes)!=ERROR_SUCCESS||
    ty!=REG_SZ||bytes!=(e.second.size()+1)*sizeof(wchar_t)||buffer[e.second.size()]!=0||
    S(buffer.data(),e.second.size())!=e.second)return false;
 }
 DWORD afterChildren=0,afterValues=0;
 return RegQueryInfoKeyW(key,nullptr,nullptr,nullptr,&afterChildren,nullptr,nullptr,&afterValues,nullptr,nullptr,nullptr,&last)==ERROR_SUCCESS&&
  afterChildren==0&&afterValues==values&&CompareFileTime(&first,&last)==0;
}
enum class Result { seed_exact,a_exact,b_exact,refused,closure_uncertain };
struct Witness {
 Held root,scope,head,receipts,effect,seed,winner;
 bool close(){
  bool ok=true;for(Held* h:{&winner,&seed,&effect,&receipts,&head,&scope,&root})if(!h->close())ok=false;
  return ok;
 }
 // phase is fixed seed or post. No caller-provided key path/operation.
 // Must run only after independently established normal worker retirement.
 Result inspect(HKEY software,const Input&i,bool initial){
  if(!valid(i)||!software)return Result::refused;
  auto refuse=[&](){return close()?Result::refused:Result::closure_uncertain;};
  if(!open(software,L"HubKtmGenerationFixtureV1-"+i.nonce,root)||
     !shape(root.h,{L"Scope"})||!open(root.h,L"Scope",scope)||
     !shape(scope.h,{L"Head",L"Receipts",L"Effect"})||
     !open(scope.h,L"Head",head)||!open(scope.h,L"Receipts",receipts)||!open(scope.h,L"Effect",effect)||
     !open(receipts.h,i.seed,seed))return refuse();
  const Fields base=fields(i,L"1",i.seed,L"seed",L"none");
  if(!record(seed.h,base))return refuse();
  Result r=Result::refused;
  if(initial){
   if(!shape(receipts.h,{i.seed})||!record(head.h,base)||!record(effect.h,base))return refuse();
   r=Result::seed_exact;
  }else{
   const bool a=shape(receipts.h,{i.seed,i.a}),b=shape(receipts.h,{i.seed,i.b});
   if(a==b)return refuse();
   const S&op=a?i.a:i.b;
   const auto desired=fields(i,L"2",op,a?L"A":L"B",i.seed);
   if(!open(receipts.h,op,winner)||!record(winner.h,desired)||!record(head.h,desired)||!record(effect.h,desired))return refuse();
   r=a?Result::a_exact:Result::b_exact;
  }
  return close()?r:Result::closure_uncertain;
 }
};
} // namespace, intentionally no executable entry or mutation imports

// Shared entry admission only, not registry transaction/verification logic.
#include <windows.h>
#include <sddl.h>
#include <userenv.h>
#include <shlobj.h>
#include <tlhelp32.h>
#ifndef PSAPI_VERSION
#define PSAPI_VERSION 2
#endif
#include <psapi.h>
#include <array>
#include <string>
#include <vector>
#include <cstdio>
#include <cstdint>
#include <cstddef>
namespace entry {
using Text=std::wstring;
struct Handle {
 HANDLE h = nullptr;
 explicit Handle(HANDLE h_=nullptr):h(h_) {}
 ~Handle(){ if(h && h!=INVALID_HANDLE_VALUE) CloseHandle(h); }
 Handle(const Handle&)=delete; Handle& operator=(const Handle&)=delete;
 bool close(){ if(!h||h==INVALID_HANDLE_VALUE)return true; if(!CloseHandle(h))return false;h=nullptr;return true; }
};
bool eq(const Text&a,const Text&b){
 return CompareStringOrdinal(a.c_str(),static_cast<int>(a.size()),b.c_str(),static_cast<int>(b.size()),TRUE)==CSTR_EQUAL;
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
bool selfImageFacts(HANDLE file,ImageFacts&facts){
 BY_HANDLE_FILE_INFORMATION f{};
 if(!GetFileInformationByHandle(file,&f)||f.nNumberOfLinks!=1||
  (f.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT))||
  (!f.nFileIndexHigh&&!f.nFileIndexLow))return false;
 std::array<wchar_t,32768>mapped{},finalName{};
 const HMODULE module=GetModuleHandleW(nullptr);if(!module)return false;
 DWORD a=K32GetMappedFileNameW(GetCurrentProcess(),reinterpret_cast<LPVOID>(module),mapped.data(),static_cast<DWORD>(mapped.size()));
 DWORD b=GetFinalPathNameByHandleW(file,finalName.data(),static_cast<DWORD>(finalName.size()),VOLUME_NAME_NT|FILE_NAME_NORMALIZED);
 if(!a||a>=mapped.size()||!b||b>=finalName.size())return false;
 facts.mapped.assign(mapped.data(),a);facts.finalName.assign(finalName.data(),b);
 if(facts.mapped.rfind(L"\\Device\\",0)!=0||!eq(facts.mapped,facts.finalName))return false;
 facts.volume=f.dwVolumeSerialNumber;facts.high=f.nFileIndexHigh;facts.low=f.nFileIndexLow;
 facts.sizeHigh=f.nFileSizeHigh;facts.sizeLow=f.nFileSizeLow;
 return facts.sizeHigh==0&&facts.sizeLow>=256&&facts.sizeLow<=1024*1024;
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

bool exactSid(HANDLE process,const Text&expected,Text*profile){
 HANDLE raw=nullptr;
 if(!OpenProcessToken(process,TOKEN_QUERY,&raw)||!raw||raw==INVALID_HANDLE_VALUE)return false;
 Handle token(raw);std::vector<BYTE>buf;DWORD got=0;
 if(tokenUserInfo(raw,buf,got)!=Query::ok)return false;
 PSID sid=nullptr;if(validatedUserSid(buf,got,true,sid))return false;
 LPWSTR stringSid=nullptr;
 if(!ConvertSidToStringSidW(sid,&stringSid)||!stringSid)return false;
 const Text actual=stringSid; if(LocalFree(stringSid)!=nullptr||actual!=expected)return false;
 if(profile){
  DWORD n=32768;std::array<wchar_t,32768> p{};
  if(!GetUserProfileDirectoryW(raw,p.data(),&n)||n==0||n>p.size())return false;
  PWSTR known=nullptr;
  HRESULT r=SHGetKnownFolderPath(FOLDERID_Profile,0,nullptr,&known);
  if(FAILED(r)||!known){if(known)CoTaskMemFree(known);return false;}
  Text k=known;CoTaskMemFree(known);
  *profile=p.data();if(profile->empty()||!eq(*profile,k))return false;
 }
 return token.close();
}
bool exactParent(DWORD pid,HANDLE h,const Text&wanted){
 if(WaitForSingleObject(h,0)!=WAIT_TIMEOUT)return false;
 Handle snap(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0));
 if(!snap.h||snap.h==INVALID_HANDLE_VALUE)return false;
 PROCESSENTRY32W e{};e.dwSize=sizeof(e);if(!Process32FirstW(snap.h,&e))return false;
 bool matched=false;
 do{if(e.th32ProcessID==GetCurrentProcessId()){if(matched||e.th32ParentProcessID!=pid)return false;matched=true;}}while(Process32NextW(snap.h,&e));
 if(GetLastError()!=ERROR_NO_MORE_FILES||!matched||!snap.close())return false;
 Text actual;if(!processPath(h,actual)||!eq(actual,wanted)||ordinarySameUser(h)!=nullptr)return false;
 return WaitForSingleObject(h,0)==WAIT_TIMEOUT;
}
bool noLink(HKEY k){DWORD t=0,n=0;return RegQueryValueExW(k,L"SymbolicLinkValue",nullptr,&t,nullptr,&n)==ERROR_FILE_NOT_FOUND;}
struct LoadedHive {
 HKEY user=nullptr,software=nullptr;
 bool open(const Text&sid,bool writes){
  // Explicit own canonical SID under HKEY_USERS; no RegOpenCurrentUser/.Default fallback.
  constexpr REGSAM read=KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|KEY_WOW64_64KEY;
  LSTATUS r=RegOpenKeyExW(HKEY_USERS,sid.c_str(),REG_OPTION_OPEN_LINK,read,&user);
  if(r!=ERROR_SUCCESS||!user||user==HKEY_USERS||!noLink(user))return false;
  r=RegOpenKeyExW(user,L"Software",REG_OPTION_OPEN_LINK,read|(writes?KEY_CREATE_SUB_KEY:0),&software);
  return r==ERROR_SUCCESS&&software&&software!=user&&software!=HKEY_USERS&&noLink(software);
 }
 bool close(){
  if(software){if(software==user||software==HKEY_USERS||RegCloseKey(software)!=ERROR_SUCCESS)return false;software=nullptr;}
  if(user){if(user==HKEY_USERS||RegCloseKey(user)!=ERROR_SUCCESS)return false;user=nullptr;}
  return true;
 }
};
struct Admission {
 Handle parent,selfPin;
 ImageFacts imageFacts{};
 Text sid,mode,nonce,install,seed,a,b;
 LoadedHive hive;
 bool admit(int argc,wchar_t**argv,const Text&basename){
  // Exact controller-private argument family, no key/path operation endpoint.
  if(argc!=11)return false;
  DWORD pid=0;if(!parsePid(argv[1],pid))return false;
  sid=argv[2];const Text parentExe=argv[3],expectedProfile=argv[4];
  mode=argv[5];nonce=argv[6];install=argv[7];seed=argv[8];a=argv[9];b=argv[10];
  if(sid.size()>128||sid.rfind(L"S-1-5-21-",0)!=0||sid.find_first_not_of(L"S-0123456789")!=Text::npos||
     parentExe.size()>1024||expectedProfile.size()>1024)return false;
  parent.h=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,FALSE,pid);
  if(!parent.h||!exactParent(pid,parent.h,parentExe))return false;
  Text profile;
  if(!exactSid(GetCurrentProcess(),sid,&profile)||!exactSid(parent.h,sid,nullptr)||!eq(profile,expectedProfile))return false;
  Text own;if(!ownImage(own)||own.size()<=basename.size()+1||!eq(own.substr(own.size()-basename.size()-1),L"\\"+basename))return false;
  selfPin.h=CreateFileW(own.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
  if(!selfPin.h||selfPin.h==INVALID_HANDLE_VALUE||!selfImageFacts(selfPin.h,imageFacts))return false;
  // Parent independently checks exact spawned child token/image before releasing GO.
  char gate[64]{};if(!std::fgets(gate,sizeof(gate),stdin)||std::string(gate)!="GO_HUB_KTM_FIXTURE_V1\n")return false;
  if(std::fgetc(stdin)!=EOF||std::ferror(stdin))return false;
  return WaitForSingleObject(parent.h,0)==WAIT_TIMEOUT;
 }
 bool readyHive(bool writes){return hive.open(sid,writes);}
 bool close(){
  ImageFacts after{};
  if(!hive.close()||!selfImageFacts(selfPin.h,after)||!sameImageFacts(imageFacts,after)||
     WaitForSingleObject(parent.h,0)!=WAIT_TIMEOUT)return false;
  return selfPin.close()&&parent.close();
 }
};
[[noreturn]] void park(){for(;;)Sleep(10000);}
int output(const char*s,int code){if(std::fputs(s,stdout)==EOF||std::fflush(stdout)!=0)park();return code;}
}

int wmain(int argc,wchar_t**argv){
 using namespace hub_ktm_witness;
 entry::Admission admitted;
 try{if(!admitted.admit(argc,argv,L"ktm-witness.exe"))entry::park();}catch(...){entry::park();}
 Input s{admitted.nonce,admitted.install,admitted.seed,admitted.a,admitted.b};
 if(!valid(s)||(admitted.mode!=L"seed-check"&&admitted.mode!=L"post-check"))entry::park();
 try{if(!admitted.readyHive(false))entry::park();}catch(...){entry::park();}
 Witness witness;
 Result r=Result::closure_uncertain;
 try{r=witness.inspect(admitted.hive.software,s,admitted.mode==L"seed-check");}catch(...){entry::park();}
 if(r==Result::closure_uncertain||!admitted.close())entry::park();
 if(r==Result::seed_exact)return entry::output("seed-exact",0);
 if(r==Result::a_exact)return entry::output("a-exact",0);
 if(r==Result::b_exact)return entry::output("b-exact",0);
 return entry::output("witness-refused",1);
}
