// Dormant same-process original Setup worker native launcher core.
// No main, N-API binding, generic spawn endpoint, protocol GO, registry or
// product activation. Exact package/review issuer and transport are external.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <array>
#include <string>
#include <string_view>
#include <vector>
#include <cstring>
#include <cstddef>
#include <cstdint>
namespace hub_original_worker_launcher_dormant {
class TrustedInWorkerBinding;
class Launcher;
struct FilePin {
 HANDLE held=nullptr;FILE_ID_INFO id{};std::wstring guidName;
};
class Permit final {
 friend class TrustedInWorkerBinding;friend class Launcher;
 Permit()=default;Permit(const Permit&)=delete;Permit&operator=(const Permit&)=delete;
 // Only the exact original setup worker private admission may issue this.
 // Exact manifest selected/held guardian image+dir and worker source.
 std::wstring workerDos,guardianDirectoryDos,guardianDos;
 FilePin directory,image;
 std::array<BYTE,32> imageDigest{},challenge{};
 alignas(DWORD) std::array<BYTE,SECURITY_MAX_SID_SIZE> sid{};
 DWORD sidSize=0,session=0;
};
class TrustedInWorkerBinding {
 public:
 // Undefined: independently recheck live original review/consent/worker,
 // actual package + exact pinned manifest image bytes/held named source,
 // private launch challenge and no concurrent unadmitted inheritance
 // launch for the entire lifetime of every inheritable duplicate, including
 // parked/refused paths. This is not caller path authority or metadata.
 static bool recheck(const Permit&);
};
bool valid(HANDLE h){return h&&h!=INVALID_HANDLE_VALUE;}
bool equalId(const FILE_ID_INFO&a,const FILE_ID_INFO&b){
 return a.VolumeSerialNumber==b.VolumeSerialNumber&&
  std::memcmp(a.FileId.Identifier,b.FileId.Identifier,sizeof(a.FileId.Identifier))==0;
}
bool file(HANDLE h,bool dir,const FilePin&want){
 if(!valid(h)||GetFileType(h)!=FILE_TYPE_DISK)return false;
 FILE_ID_INFO id{};FILE_STANDARD_INFO standard{};FILE_ATTRIBUTE_TAG_INFO attr{};
 std::array<wchar_t,64> fs{};std::array<wchar_t,32768> name{};
 if(!GetFileInformationByHandleEx(h,FileIdInfo,&id,sizeof(id))||
    !GetFileInformationByHandleEx(h,FileStandardInfo,&standard,sizeof(standard))||
    !GetFileInformationByHandleEx(h,FileAttributeTagInfo,&attr,sizeof(attr))||
    !GetVolumeInformationByHandleW(h,nullptr,0,nullptr,nullptr,nullptr,fs.data(),static_cast<DWORD>(fs.size()))||
    !equalId(id,want.id)||!id.VolumeSerialNumber||standard.DeletePending||
    ((standard.Directory!=FALSE)!=dir)||(((attr.FileAttributes&FILE_ATTRIBUTE_DIRECTORY)!=0)!=dir)||
    (attr.FileAttributes&FILE_ATTRIBUTE_REPARSE_POINT)||
    (!dir&&(standard.NumberOfLinks!=1||standard.EndOfFile.QuadPart<=0||standard.EndOfFile.QuadPart>134217728LL))||
    std::memcmp(fs.data(),L"NTFS",sizeof(L"NTFS"))!=0)return false;
 BYTE nonzeroId=0;for(BYTE b:id.FileId.Identifier)nonzeroId=static_cast<BYTE>(nonzeroId|b);
 if(!nonzeroId)return false;
 DWORD n=GetFinalPathNameByHandleW(h,name.data(),static_cast<DWORD>(name.size()),VOLUME_NAME_GUID|FILE_NAME_NORMALIZED);
 return n>0&&n<name.size()&&name[n]==0&&std::wstring_view(name.data(),n)==want.guidName;
}
bool localName(std::wstring_view v){
 if(v.size()<4||v.size()>32767||!((v[0]>=L'A'&&v[0]<=L'Z')||(v[0]>=L'a'&&v[0]<=L'z'))||
    v[1]!=L':'||v[2]!=L'\\')return false;
 size_t start=3;
 for(size_t i=3;i<v.size();++i){
  const wchar_t c=v[i];
  if(c==L'\\'){
   if(i==start||v[i-1]==L'.'||v[i-1]==L' ')return false;
   start=i+1;continue;
  }
  if(c<32||c==127||std::wstring_view(L"/:<>|?*\"").find(c)!=std::wstring_view::npos)return false;
 }
 if(start>=v.size()||v.back()==L'.'||v.back()==L' ')return false;
 std::array<wchar_t,4> drive{v[0],L':',L'\\',0};
 return GetDriveTypeW(drive.data())==DRIVE_FIXED;
}
bool nonzero(const std::array<BYTE,32>&v){BYTE x=0;for(BYTE b:v)x=static_cast<BYTE>(x|b);return x!=0;}
bool matchesPin(const FilePin&a,const FilePin&b){
 return a.held==b.held&&equalId(a.id,b.id)&&a.guidName==b.guidName;
}
bool sidInside(PSID p,const BYTE*data,DWORD n){
 const auto q=reinterpret_cast<uintptr_t>(p),base=reinterpret_cast<uintptr_t>(data);
 if(!q||q%alignof(DWORD)||q<base||q-base>n||n-(q-base)<offsetof(SID,SubAuthority))return false;
 const SID*s=reinterpret_cast<const SID*>(p);
 return s->SubAuthorityCount<=SID_MAX_SUB_AUTHORITIES&&
  offsetof(SID,SubAuthority)+sizeof(DWORD)*s->SubAuthorityCount<=n-(q-base)&&IsValidSid(p);
}
std::uint64_t ticks(const FILETIME&t){
 return (static_cast<std::uint64_t>(t.dwHighDateTime)<<32)|t.dwLowDateTime;
}
enum class Stage { held_refusal,held_prehello };
class Launcher final {
 friend class TrustedInWorkerBinding;
 const Permit& permit;
 FilePin directory,image;
 std::wstring workerDos,guardianDirectoryDos,guardianDos;
 alignas(DWORD) std::array<BYTE,SECURITY_MAX_SID_SIZE> sid{};
 std::array<BYTE,32> imageDigest{},challenge{};
 DWORD sidSize=0,session=0,threadId=0,workerPid=0;
 std::uint64_t workerBirth=0,childBirth=0;
 HANDLE thread=nullptr,unexpectedToken=nullptr,worker=nullptr,workerToken=nullptr,childToken=nullptr;
 HANDLE namedDirectory=nullptr,namedImage=nullptr;
 HANDLE originalIn=nullptr,parentIn=nullptr,parentOut=nullptr,originalOut=nullptr;
 HANDLE parentErr=nullptr,originalErr=nullptr;
 std::array<HANDLE,4> inherited{}; // child stdin, stdout, stderr, original worker
 // Private numeric correlation value for the first inherited stream frame;
 // not exposed to JS or external IPC. Retain even after own duplicate close.
 std::uintptr_t inheritedWorkerValue=0;
 PROCESS_INFORMATION child{};
 LPPROC_THREAD_ATTRIBUTE_LIST attributes=nullptr;
 bool attributesReady=false,attempted=false,active=false,inTrusted=false,failed=false;
 Stage state=Stage::held_refusal;
 bool refuse(){active=false;failed=true;state=Stage::held_refusal;return false;}
 bool live()const{return active&&!failed&&!inTrusted&&state==Stage::held_refusal;}
 bool samePermit()const{
  return workerDos==permit.workerDos&&guardianDirectoryDos==permit.guardianDirectoryDos&&
   guardianDos==permit.guardianDos&&matchesPin(directory,permit.directory)&&matchesPin(image,permit.image)&&
   sid==permit.sid&&sidSize==permit.sidSize&&session==permit.session&&
   imageDigest==permit.imageDigest&&challenge==permit.challenge;
 }
 bool trusted(){
  if(!live()||!samePermit())return refuse();
  inTrusted=true;bool ok=false;
  try{ok=TrustedInWorkerBinding::recheck(permit);}catch(...){ok=false;}
  inTrusted=false;
  if(!ok||!live()||!samePermit())return refuse();
  return true;
 }
 bool noImpersonation(){
  if(!live()||unexpectedToken||!valid(thread)||!threadId||GetCurrentThreadId()!=threadId||
     GetThreadId(thread)!=threadId||WaitForSingleObject(thread,0)!=WAIT_TIMEOUT)return false;
  HANDLE observed=nullptr;
  const BOOL opened=OpenThreadToken(GetCurrentThread(),TOKEN_QUERY,TRUE,&observed);
  const DWORD error=GetLastError();if(observed)unexpectedToken=observed;
  return !opened&&!observed&&error==ERROR_NO_TOKEN;
 }
 bool standard(HANDLE token)const{
  if(!valid(token)||!sidSize||sidSize>sid.size()||!sidInside(const_cast<BYTE*>(sid.data()),sid.data(),sidSize)||
     GetLengthSid(const_cast<BYTE*>(sid.data()))!=sidSize)return false;
  TOKEN_ELEVATION elevation{};TOKEN_ELEVATION_TYPE elevationType{};TOKEN_TYPE type{};
  DWORD r=0,observedSession=0;
  if(!GetTokenInformation(token,TokenElevation,&elevation,sizeof(elevation),&r)||r!=sizeof(elevation)||elevation.TokenIsElevated||
     !GetTokenInformation(token,TokenElevationType,&elevationType,sizeof(elevationType),&r)||r!=sizeof(elevationType)||elevationType!=TokenElevationTypeDefault||
     !GetTokenInformation(token,TokenType,&type,sizeof(type),&r)||r!=sizeof(type)||type!=TokenPrimary||
     !GetTokenInformation(token,TokenSessionId,&observedSession,sizeof(observedSession),&r)||r!=sizeof(observedSession)||observedSession!=session)return false;
  alignas(void*) std::array<BYTE,65536>user{},groups{};
  if(!GetTokenInformation(token,TokenUser,user.data(),static_cast<DWORD>(user.size()),&r)||r<sizeof(TOKEN_USER)||r>user.size())return false;
  const auto*u=reinterpret_cast<const TOKEN_USER*>(user.data());
  if(!sidInside(u->User.Sid,user.data(),r)||!EqualSid(u->User.Sid,const_cast<BYTE*>(sid.data())))return false;
  if(!GetTokenInformation(token,TokenGroups,groups.data(),static_cast<DWORD>(groups.size()),&r)||r<offsetof(TOKEN_GROUPS,Groups)||r>groups.size())return false;
  const auto*g=reinterpret_cast<const TOKEN_GROUPS*>(groups.data());
  if(g->GroupCount>(r - offsetof(TOKEN_GROUPS,Groups))/sizeof(SID_AND_ATTRIBUTES))return false;
  alignas(DWORD) std::array<BYTE,SECURITY_MAX_SID_SIZE>admin{};DWORD adminSize=static_cast<DWORD>(admin.size());
  if(!CreateWellKnownSid(WinBuiltinAdministratorsSid,nullptr,admin.data(),&adminSize))return false;
  for(DWORD i=0;i<g->GroupCount;++i)
   if(!sidInside(g->Groups[i].Sid,groups.data(),r)||EqualSid(g->Groups[i].Sid,admin.data()))return false;
  return true;
 }
 bool imageBirth(HANDLE process,DWORD pid,std::wstring_view expected,std::uint64_t&creation)const{
  FILETIME start{},end{},kernel{},user{};std::array<wchar_t,32768> name{};
  DWORD n=static_cast<DWORD>(name.size());
  if(!valid(process)||!pid||GetProcessId(process)!=pid||WaitForSingleObject(process,0)!=WAIT_TIMEOUT||
     !GetProcessTimes(process,&start,&end,&kernel,&user)||!ticks(start)||
     !QueryFullProcessImageNameW(process,0,name.data(),&n)||!n||n>=name.size()||name[n]||
     std::wstring_view(name.data(),n)!=expected||WaitForSingleObject(process,0)!=WAIT_TIMEOUT)return false;
  if(creation&&creation!=ticks(start))return false;
  creation=ticks(start);return true;
 }
 bool sourceStableLocal(){
  return live()&&samePermit()&&noImpersonation()&&
   file(directory.held,true,directory)&&file(image.held,false,image)&&
   file(namedDirectory,true,directory)&&file(namedImage,false,image)&&
   imageBirth(worker,workerPid,workerDos,workerBirth)&&standard(workerToken);
 }
 bool sourceStable(){
  return sourceStableLocal()&&trusted()&&sourceStableLocal();
 }
 bool flag(HANDLE h,bool inherit)const{
  DWORD f=0;return valid(h)&&GetHandleInformation(h,&f)&&((f&HANDLE_FLAG_INHERIT)!=0)==inherit;
 }
 bool closeKnown(HANDLE&h){
  if(!valid(h)||!CloseHandle(h))return false;
  h=nullptr;return true;
 }
 bool pipe(HANDLE&r,HANDLE&w){
  SECURITY_ATTRIBUTES sa{};sa.nLength=sizeof(sa);sa.bInheritHandle=FALSE;
  return CreatePipe(&r,&w,&sa,0)&&flag(r,false)&&flag(w,false)&&
   r!=w&&GetFileType(r)==FILE_TYPE_PIPE&&GetFileType(w)==FILE_TYPE_PIPE;
 }
 bool duplicatePipe(HANDLE from,HANDLE&to){
  return flag(from,false)&&DuplicateHandle(GetCurrentProcess(),from,GetCurrentProcess(),&to,0,TRUE,DUPLICATE_SAME_ACCESS)&&
   flag(to,true)&&to!=from&&GetFileType(to)==FILE_TYPE_PIPE;
 }
 bool exactInheritance(){
  const std::array<HANDLE,7> originals{worker,originalIn,parentIn,parentOut,originalOut,parentErr,originalErr};
  for(size_t i=0;i<originals.size();++i){
   if(!flag(originals[i],false))return false;
   for(size_t j=0;j<i;++j)if(originals[i]==originals[j])return false;
  }
  for(size_t i=0;i<inherited.size();++i){
   if(!flag(inherited[i],true))return false;
   for(HANDLE h:originals)if(inherited[i]==h)return false;
   for(size_t j=0;j<i;++j)if(inherited[i]==inherited[j])return false;
  }
  return GetProcessId(inherited[3])==workerPid&&
   imageBirth(inherited[3],workerPid,workerDos,workerBirth);
 }
 bool allocateAttributes(){
  SIZE_T bytes=0;SetLastError(ERROR_SUCCESS);
  if(InitializeProcThreadAttributeList(nullptr,1,0,&bytes)||
     GetLastError()!=ERROR_INSUFFICIENT_BUFFER||!bytes||bytes>65536)return false;
  attributes=static_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(HeapAlloc(GetProcessHeap(),HEAP_ZERO_MEMORY,bytes));
  if(!attributes||!InitializeProcThreadAttributeList(attributes,1,0,&bytes))return false;
  attributesReady=true;return true;
 }
 bool bindAttributes(){
  if(!attributesReady||!attributes)return false;
  // Deliberately only explicit handle inheritance; no parent process
  // attribute, no extra handle, no general environment or shell.
  return UpdateProcThreadAttribute(attributes,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
   inherited.data(),sizeof(HANDLE)*inherited.size(),nullptr,nullptr)!=FALSE;
 }
 bool makeEnv(std::vector<wchar_t>&out)const{
  std::array<wchar_t,32768> system{};
  const UINT n=GetWindowsDirectoryW(system.data(),static_cast<UINT>(system.size()));
  if(!n||n>=system.size()||system[n]||std::wstring_view(system.data(),n).find(L'=')!=std::wstring_view::npos)return false;
  const std::wstring value(system.data(),n);
  if(!localName(value))return false;
  const std::wstring a=L"SystemRoot="+value,b=L"WINDIR="+value;
  out.assign(a.begin(),a.end());out.push_back(0);
  out.insert(out.end(),b.begin(),b.end());out.push_back(0);out.push_back(0);return true;
 }
 bool childStableLocal(){
  return live()&&noImpersonation()&&valid(child.hProcess)&&valid(child.hThread)&&
   child.dwProcessId&&child.dwProcessId!=workerPid&&child.dwThreadId&&
   GetProcessId(child.hProcess)==child.dwProcessId&&GetThreadId(child.hThread)==child.dwThreadId&&
   GetProcessIdOfThread(child.hThread)==child.dwProcessId&&WaitForSingleObject(child.hThread,0)==WAIT_TIMEOUT&&
   imageBirth(child.hProcess,child.dwProcessId,guardianDos,childBirth)&&childBirth>workerBirth&&
   standard(childToken)&&sourceStableLocal()&&live()&&noImpersonation();
 }
 public:
 explicit Launcher(const Permit&p):permit(p){}
 Launcher(const Launcher&)=delete;Launcher&operator=(const Launcher&)=delete;
 // Must remain in actual original worker thread. No public raw path,
 // handle, flags or executable spawn method. Future fixed Node binding
 // obtains an opaque retained private session, downstream GO not implemented.
 Stage launch(){
  if(attempted||failed||active||inTrusted){refuse();return state;}
  attempted=true;active=true;state=Stage::held_refusal;
  try{
   if(!localName(permit.workerDos)||!localName(permit.guardianDirectoryDos)||!localName(permit.guardianDos)||
      !nonzero(permit.imageDigest)||!nonzero(permit.challenge)||
      !permit.sidSize||permit.sidSize>permit.sid.size()||
      permit.guardianDos!=permit.guardianDirectoryDos+L"\\DiagnosticHub-RegistrationGuardian.exe"||
      permit.image.guidName!=permit.directory.guidName+L"\\DiagnosticHub-RegistrationGuardian.exe"||
      !valid(permit.directory.held)||!valid(permit.image.held)||permit.directory.held==permit.image.held||
      permit.directory.id.VolumeSerialNumber!=permit.image.id.VolumeSerialNumber||equalId(permit.directory.id,permit.image.id)){refuse();return state;}
   workerDos=permit.workerDos;guardianDirectoryDos=permit.guardianDirectoryDos;guardianDos=permit.guardianDos;
   directory=permit.directory;image=permit.image;sid=permit.sid;sidSize=permit.sidSize;session=permit.session;
   imageDigest=permit.imageDigest;challenge=permit.challenge;
   threadId=GetCurrentThreadId();if(!threadId){refuse();return state;}
   thread=OpenThread(THREAD_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,FALSE,threadId);
   if(!noImpersonation()||!trusted()||!live()||!noImpersonation()){refuse();return state;}
   workerPid=GetCurrentProcessId();if(!workerPid){refuse();return state;}
   worker=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,FALSE,workerPid);
   if(!flag(worker,false)||!imageBirth(worker,workerPid,workerDos,workerBirth)||
      !OpenProcessToken(worker,TOKEN_QUERY,&workerToken)||!standard(workerToken)||!noImpersonation()){refuse();return state;}
   namedDirectory=CreateFileW(guardianDirectoryDos.c_str(),FILE_READ_ATTRIBUTES|READ_CONTROL|FILE_LIST_DIRECTORY,
     FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
   if(!noImpersonation()||!file(namedDirectory,true,directory)){refuse();return state;}
   namedImage=CreateFileW(guardianDos.c_str(),FILE_READ_DATA|FILE_READ_ATTRIBUTES|READ_CONTROL,
     FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
   if(!sourceStable()||!pipe(originalIn,parentIn)||!pipe(parentOut,originalOut)||!pipe(parentErr,originalErr)){refuse();return state;}
   // Build dynamic command/environment and allocate the attribute list
   // before any inheritable duplicate. No C++ dynamic allocation or trusted
   // callback is needed in the subsequent temporary inheritance window.
   std::wstring command=L"\""+guardianDos+L"\" --setup-registration-guardian";
   std::vector<wchar_t> env;
   if(!makeEnv(env)||!allocateAttributes()||!sourceStable()){refuse();return state;}
   // Keep parent originals noninheritable. Only these four exact duplicate
   // handles become inheritable. Actual independently controlled launch
   // context must persist through every parked or refused handle lifetime;
   // HANDLE_LIST is not a claim about unrelated launches.
   if(!duplicatePipe(originalIn,inherited[0])||!duplicatePipe(originalOut,inherited[1])||
      !duplicatePipe(originalErr,inherited[2])||
      !DuplicateHandle(GetCurrentProcess(),worker,GetCurrentProcess(),&inherited[3],
       PROCESS_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,TRUE,0)||
      !exactInheritance()||!bindAttributes()||!sourceStableLocal()){refuse();return state;}
   inheritedWorkerValue=reinterpret_cast<std::uintptr_t>(inherited[3]);
   STARTUPINFOEXW startup{};startup.StartupInfo.cb=sizeof(startup);
   startup.StartupInfo.dwFlags=STARTF_USESTDHANDLES;startup.StartupInfo.hStdInput=inherited[0];
   startup.StartupInfo.hStdOutput=inherited[1];startup.StartupInfo.hStdError=inherited[2];
   startup.lpAttributeList=attributes;
   if(!attributesReady||!exactInheritance()||!sourceStableLocal()||!noImpersonation()){refuse();return state;}
   // Child waits complete private first frame, exact inherited worker
   // handle and challenge, then later verified GO. This source sends no GO.
   const BOOL launched=CreateProcessW(guardianDos.c_str(),command.data(),nullptr,nullptr,TRUE,
    EXTENDED_STARTUPINFO_PRESENT|CREATE_UNICODE_ENVIRONMENT|CREATE_NO_WINDOW,
    env.data(),guardianDirectoryDos.c_str(),&startup.StartupInfo,&child);
   if(!launched||!valid(child.hProcess)||!valid(child.hThread)||!noImpersonation()||
      !OpenProcessToken(child.hProcess,TOKEN_QUERY,&childToken)||!childStableLocal()){refuse();return state;}
   // Close only parent's copies after acknowledged actual child launch;
   // actual original worker handle and parent stream ends stay held.
   for(HANDLE& h:inherited)if(!closeKnown(h)){refuse();return state;}
   if(!closeKnown(originalIn)||!closeKnown(originalOut)||!closeKnown(originalErr)){refuse();return state;}
   DeleteProcThreadAttributeList(attributes);attributesReady=false;
   if(!HeapFree(GetProcessHeap(),0,attributes)){refuse();return state;}
   attributes=nullptr;
   if(!childStableLocal()||!trusted()||!childStableLocal()||!live()||!samePermit()){refuse();return state;}
   active=false;state=Stage::held_prehello;return state;
  }catch(...){refuse();return state;}
 }
 // No public raw HANDLE access, no automatic close/terminate/retry, no
 // launch of another executable, and no protocol operation/retirement.
 // Native first-frame/custody ledger must retain this session and actual
 // returned child and parent pipe handles including on every refusal.
};
}
