// Diagnostic-only HKCU transaction lifecycle. No commit, delete, update, or arbitrary operation endpoint.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <tlhelp32.h>
#include <shlobj.h>
#include <ktmw32.h>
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
using Rows = std::array<Text, 8>;
constexpr std::array<const wchar_t*,8> names{L"DisplayName",L"DisplayVersion",
 L"Publisher",L"InstallLocation",L"DisplayIcon",L"UninstallString",L"NoModify",L"NoRepair"};
constexpr std::array<const wchar_t*,5> parentParts{L"Software",L"Microsoft",L"Windows",L"CurrentVersion",L"Uninstall"};
constexpr wchar_t uninstaller[] = L"Uninstall Diagnostic Hub.exe";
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
Rows expected(const Text&id,const Text&root,const Text&v){
 return {L"Diagnostic Hub "+v+L" ("+id.substr(0,8)+L")",v,L"Diagnostic Hub contributors",
 root,root+L"\\Diagnostic Hub.exe",L"\""+root+L"\\"+uninstaller+L"\" /ROOT=\""+root+L"\"",L"1",L"1"};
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
enum class State { absent, exact, foreign, error };
bool missing(LSTATUS s){return s==ERROR_FILE_NOT_FOUND||s==ERROR_PATH_NOT_FOUND;}
State scan(HKEY key,const Rows&wanted){
 DWORD subkeys=0,values=0,maxName=0,maxData=0;FILETIME before{},after{};
 if(RegQueryInfoKeyW(key,nullptr,nullptr,nullptr,&subkeys,nullptr,nullptr,&values,&maxName,&maxData,nullptr,&before)!=ERROR_SUCCESS)return State::error;
 if(subkeys||values!=names.size()||maxName>64||maxData>8192)return State::foreign;
 std::array<bool,8>seen{};std::array<wchar_t,65>nb{};std::array<wchar_t,4096>db{};
 for(DWORD i=0;i<values;++i){
  DWORD n=static_cast<DWORD>(nb.size()),b=static_cast<DWORD>(db.size()*sizeof(wchar_t)),t=0;
  const auto rc=RegEnumValueW(key,i,nb.data(),&n,nullptr,&t,reinterpret_cast<BYTE*>(db.data()),&b);
  if(rc!=ERROR_SUCCESS)return State::error;
  if(n>=nb.size()||t!=REG_SZ||b<sizeof(wchar_t)||b>db.size()*sizeof(wchar_t)||b%sizeof(wchar_t))return State::foreign;
  const size_t l=b/sizeof(wchar_t);if(db[l-1]!=0||std::find(db.begin(),db.begin()+l-1,0)!=db.begin()+l-1)return State::foreign;
  const Text name(nb.data(),n),value(db.data(),l-1);
  size_t j=0;for(;j<names.size();++j)if(name==names[j])break;
  if(j==names.size()||seen[j]||value!=wanted[j])return State::foreign;seen[j]=true;
 }
 DWORD finalSub=0,finalValues=0;
 if(RegQueryInfoKeyW(key,nullptr,nullptr,nullptr,&finalSub,nullptr,nullptr,&finalValues,nullptr,nullptr,nullptr,&after)!=ERROR_SUCCESS)return State::error;
 if(finalSub||finalValues!=values||CompareFileTime(&before,&after)!=0)return State::error;
 return std::all_of(seen.begin(),seen.end(),[](bool b){return b;})?State::exact:State::foreign;
}
State inspect(HKEY user,const Text&p,const Rows&wanted){
 Key k;const auto rc=RegOpenKeyExW(user,p.c_str(),REG_OPTION_OPEN_LINK,KEY_QUERY_VALUE|KEY_WOW64_64KEY,&k.h);
 if(missing(rc))return State::absent;
 if(rc!=ERROR_SUCCESS)return State::error;
 const auto r=scan(k.h,wanted);return k.close()?r:State::error;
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
bool exactNewParentShape(HKEY parent,DWORD expectedChildren){
 DWORD children=0,values=0,type=0,size=0;
 return RegQueryValueExW(parent,L"SymbolicLinkValue",nullptr,&type,nullptr,&size)==ERROR_FILE_NOT_FOUND&&
  RegQueryInfoKeyW(parent,nullptr,nullptr,nullptr,&children,nullptr,nullptr,&values,nullptr,nullptr,nullptr,nullptr)==ERROR_SUCCESS&&
  children==expectedChildren&&values==0;
}
int reply(const char*s,int code){if(std::fputs(s,stdout)==EOF||std::fflush(stdout)!=0)return 3;return code;}
int refuse(){return reply("refused",2);}
int partial(){return reply("uncertain",3);}
}
int wmain(int argc,wchar_t**argv){
 // Exact frozen command family only, relation and token checked before registry access.
 if(argc!=3)return refuse();
 const Text root(argv[2]),v=L"0.6.0";DWORD pid=0;
 if(!parsePid(argv[1],pid)||!rootName(root)||!fixtureRoot(root))return refuse();
 Text id;if(!freshUuid(id))return refuse();
 Handle parent(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,FALSE,pid));
 if(!parent.h)return refuse();
 if(const char* reason=directParent(pid,parent.h))return reply(reason,2);
 Text image;if(!ownImage(image))return refuse();
 Handle selfPin(CreateFileW(image.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr));
 ImageFacts beforeImage{};if(!selfPin.h||selfPin.h==INVALID_HANDLE_VALUE||!selfImageFacts(selfPin.h,beforeImage))return refuse();
 Key current,user;
 if(RegOpenCurrentUser(KEY_READ,&current.h)!=ERROR_SUCCESS)return refuse();
 std::array<Key,parentParts.size()> ancestors;
 HKEY previous=current.h;bool missingParent=false;
 for(size_t i=0;i<parentParts.size();++i){
  const REGSAM access=KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|KEY_WOW64_64KEY|
   (i+1==parentParts.size()?KEY_CREATE_SUB_KEY:0);
  const LSTATUS ancestorRc=RegOpenKeyExW(previous,parentParts[i],REG_OPTION_OPEN_LINK,access,&ancestors[i].h);
  if(ancestorRc!=ERROR_SUCCESS){
   // Missing final Uninstall only. All preceding ordinary ancestors were held and checked.
   if(i+1!=parentParts.size()||ancestorRc!=ERROR_FILE_NOT_FOUND||ancestors[i].h)return refuse();
   // Non-predefined held HKEY + empty relative name opens a new handle to the same key;
   // no full-name resolution or creation outside our transaction.
   HKEY reopened=nullptr;
   const LSTATUS rc=RegOpenKeyExW(previous,L"",0,
    KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|KEY_CREATE_SUB_KEY|KEY_WOW64_64KEY,&reopened);
   if(rc!=ERROR_SUCCESS||!reopened||reopened==previous)return refuse();
   // Never adopt another held handle twice.
   if(reopened==current.h)return refuse();
   for(const auto& ancestor:ancestors)if(reopened==ancestor.h)return refuse();
   user.h=reopened;
   DWORD type=0,size=0;
   if(RegQueryValueExW(user.h,L"SymbolicLinkValue",nullptr,&type,nullptr,&size)!=ERROR_FILE_NOT_FOUND)return refuse();
   missingParent=true;break;
  }
  // A link is not an ordinary ancestor. Refuse even an unexpected ordinary value with this reserved name.
  DWORD type=0,size=0;
  if(RegQueryValueExW(ancestors[i].h,L"SymbolicLinkValue",nullptr,&type,nullptr,&size)!=ERROR_FILE_NOT_FOUND)return refuse();
  previous=ancestors[i].h;
 }
 // Transfer the exact final held handle, without resolving the full path again.
 if(!missingParent){user.h=ancestors.back().h;ancestors.back().h=nullptr;}
 if(!current.close())return refuse();
 for(auto& ancestor:ancestors)if(!ancestor.close())return refuse();
 const Text p=L"DiagnosticHub-"+id;const Rows wanted=expected(id,root,v);
 const auto before=missingParent?(ordinaryUninstallAbsent(user.h)?State::absent:State::error):inspect(user.h,p,wanted);
 // Initial ordinary-view read: exact random candidate must be absent, not unknown or foreign.
 if(before!=State::absent||WaitForSingleObject(parent.h,0)!=WAIT_TIMEOUT)return reply("read-refused",2);
 // Private transaction only; null attributes mean non-inheritable, no distributed manager,
 // no commit function or public delete command is linked by this source.
 Handle transaction(CreateTransaction(nullptr,nullptr,TRANSACTION_DO_NOT_PROMOTE,0,0,15000,nullptr));
 if(transaction.h==INVALID_HANDLE_VALUE||!transaction.h)return reply("txn-refused",2);
 // Public RegOpenKeyTransactedW accepts a RegOpenKeyEx handle. Its ulOptions
 // is reserved and zero. Open the already-held ordinary parent itself (empty
 // relative subkey), not a name that could follow a different ancestor/link.
 Key txParent,createdParent,created;DWORD disposition=0;
 const LSTATUS parentRc=RegOpenKeyTransactedW(user.h,L"",0,
  KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|KEY_CREATE_SUB_KEY|KEY_WOW64_64KEY,
  &txParent.h,transaction.h,nullptr);
 bool exact=parentRc==ERROR_SUCCESS&&txParent.h&&txParent.h!=user.h;
 if(txParent.h==user.h)txParent.h=nullptr; // Never adopt the original ordinary handle twice.
 if(exact){
  DWORD type=0,size=0;
  exact=RegQueryValueExW(txParent.h,L"SymbolicLinkValue",nullptr,&type,nullptr,&size)==ERROR_FILE_NOT_FOUND;
 }
 HKEY fixtureParent=txParent.h;
 if(exact&&missingParent){
  DWORD parentDisposition=0;
  const LSTATUS rc=RegCreateKeyTransactedW(txParent.h,L"Uninstall",0,nullptr,REG_OPTION_NON_VOLATILE,
   KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|KEY_CREATE_SUB_KEY|KEY_WOW64_64KEY,nullptr,&createdParent.h,&parentDisposition,transaction.h,nullptr);
  exact=rc==ERROR_SUCCESS&&parentDisposition==REG_CREATED_NEW_KEY&&createdParent.h&&
   createdParent.h!=txParent.h&&createdParent.h!=user.h;
  if(createdParent.h==txParent.h||createdParent.h==user.h)createdParent.h=nullptr;
  if(exact)exact=exactNewParentShape(createdParent.h,0);
  if(exact)fixtureParent=createdParent.h;
 }
 if(exact){
  const LSTATUS rc=RegCreateKeyTransactedW(fixtureParent,p.c_str(),0,nullptr,REG_OPTION_NON_VOLATILE,
   KEY_QUERY_VALUE|KEY_SET_VALUE|KEY_WOW64_64KEY,nullptr,&created.h,&disposition,transaction.h,nullptr);
  exact=rc==ERROR_SUCCESS&&disposition==REG_CREATED_NEW_KEY&&created.h&&created.h!=txParent.h&&created.h!=user.h&&created.h!=createdParent.h;
  if(created.h==txParent.h||created.h==user.h||created.h==createdParent.h)created.h=nullptr;
 }
 // Only this exact newly created transacted handle receives writes.
 if(exact){
  for(size_t i=0;i<wanted.size();++i){
   if(WaitForSingleObject(parent.h,0)!=WAIT_TIMEOUT){exact=false;break;}
   const auto& x=wanted[i];const DWORD bytes=static_cast<DWORD>((x.size()+1)*sizeof(wchar_t));
   if(RegSetValueExW(created.h,names[i],0,REG_SZ,reinterpret_cast<const BYTE*>(x.c_str()),bytes)!=ERROR_SUCCESS){exact=false;break;}
  }
 }
 if(exact)exact=scan(created.h,wanted)==State::exact;
 if(exact&&missingParent)exact=exactNewParentShape(createdParent.h,1);
 // Microsoft documents non-transacted operations on the key before commit may
 // roll it back. No ordinary-view probes at all until rollback / handle closure.
 const bool keyClosed=created.close();
 const bool createdParentClosed=createdParent.close();
 const bool txParentClosed=txParent.close();
 DWORD beforeOutcome=0;
 const bool queriedBefore=GetTransactionInformation(transaction.h,&beforeOutcome,nullptr,nullptr,nullptr,0,nullptr)!=FALSE;
 const bool pending=queriedBefore&&beforeOutcome==TransactionOutcomeUndetermined;
 // Explicit rollback of our own transaction only if still undetermined. If it
 // already aborted (e.g. timeout), close and verify absence but never claim pass.
 const bool rollback=pending&&RollbackTransaction(transaction.h)!=FALSE;
 DWORD afterOutcome=0;
 const bool aborted=GetTransactionInformation(transaction.h,&afterOutcome,nullptr,nullptr,nullptr,0,nullptr)!=FALSE&&
  afterOutcome==TransactionOutcomeAborted;
 const bool transactionClosed=transaction.close();
 // Missing Uninstall implies the fixture child is absent by containment at this ordinary view.
 // Never traverse a newly appeared shared parent after rollback.
 const bool absentAfter=aborted&&transactionClosed&&(missingParent?ordinaryUninstallAbsent(user.h):inspect(user.h,p,wanted)==State::absent);
 const bool parentAlive=WaitForSingleObject(parent.h,0)==WAIT_TIMEOUT;
 const bool userClosed=user.close();
 ImageFacts afterImage{};const bool imageBound=selfImageFacts(selfPin.h,afterImage)&&sameImageFacts(beforeImage,afterImage);
 const bool imageClosed=selfPin.close();
 if(!imageBound||!imageClosed||!keyClosed||!createdParentClosed||!txParentClosed||!queriedBefore||!aborted||!transactionClosed||!absentAfter||!parentAlive||!userClosed)return partial();
 if(!exact||!pending||!rollback)return reply("txn-refused",2);
 return reply(missingParent?"parent-rollback":"rolled-back",0);
}
