// Dormant original worker identity witness, read-only native source.
// No launch, process lookup endpoint, pipe or product activation.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <tlhelp32.h>
#include <array>
#include <string>
#include <string_view>
#include <cstdint>
#include <cstddef>
namespace hub_product_guardian_dormant {class TrustedWorkerGateway;}
namespace hub_original_worker_witness_dormant {
class TrustedOriginalLauncher;
class Observer;
class Permit final {
 friend class TrustedOriginalLauncher;friend class Observer;
 Permit()=default;
 Permit(const Permit&)=delete;Permit&operator=(const Permit&)=delete;
 // From actual original worker native launcher explicit inherited
 // limited-query process HANDLE. Never OpenProcess on wire PID.
 HANDLE inheritedWorker=nullptr;
 DWORD workerPid=0,session=0;FILETIME workerBirth{};
 std::wstring workerImage,guardianImage;
 alignas(DWORD) std::array<BYTE,SECURITY_MAX_SID_SIZE> sid{};DWORD sidSize=0;
 // Issuer independently verifies actual pinned package image objects,
 // source review, private launch challenge, exact inherited handle list,
 // and the launcher-held direct child process/normal custody.
};
bool usable(HANDLE h){return h&&h!=INVALID_HANDLE_VALUE;}
std::uint64_t ticks(const FILETIME&t){
 return (static_cast<std::uint64_t>(t.dwHighDateTime)<<32)|t.dwLowDateTime;
}
bool fitsSid(PSID sid,const BYTE*base,DWORD size){
 const auto p=reinterpret_cast<uintptr_t>(sid),b=reinterpret_cast<uintptr_t>(base);
 if(!p||p%alignof(DWORD)||p<b||p-b>size||size-(p-b)<offsetof(SID,SubAuthority))return false;
 const SID*s=reinterpret_cast<const SID*>(sid);
 return s->SubAuthorityCount<=SID_MAX_SUB_AUTHORITIES&&
  offsetof(SID,SubAuthority)+sizeof(DWORD)*s->SubAuthorityCount<=size-(p-b)&&IsValidSid(sid);
}
enum class Result{held_refusal,held_observed};
class Observer final {
 friend class hub_product_guardian_dormant::TrustedWorkerGateway;
 const Permit& permit;
 HANDLE thread=nullptr,unexpectedToken=nullptr,snapshot=nullptr,ownToken=nullptr,workerToken=nullptr;
 HANDLE worker=nullptr;DWORD threadId=0,workerPid=0,ownPid=0,session=0;
 std::uint64_t workerBirth=0,ownBirth=0;
 std::wstring workerImage,guardianImage;
 alignas(DWORD) std::array<BYTE,SECURITY_MAX_SID_SIZE> sid{};DWORD sidSize=0;
 bool attempted=false;Result state=Result::held_refusal;
 bool exactPermit()const{
  return worker==permit.inheritedWorker&&workerPid==permit.workerPid&&session==permit.session&&
   workerBirth==ticks(permit.workerBirth)&&workerImage==permit.workerImage&&guardianImage==permit.guardianImage&&
   sid==permit.sid&&sidSize==permit.sidSize;
 }
 bool noImpersonation(){
  if(unexpectedToken||!usable(thread)||!threadId||GetCurrentThreadId()!=threadId||
     GetThreadId(thread)!=threadId||WaitForSingleObject(thread,0)!=WAIT_TIMEOUT)return false;
  HANDLE observed=nullptr;
  const BOOL success=OpenThreadToken(GetCurrentThread(),TOKEN_QUERY,TRUE,&observed);
  const DWORD error=GetLastError();
  if(observed)unexpectedToken=observed;
  return !success&&!observed&&error==ERROR_NO_TOKEN;
 }
 bool standard(HANDLE token)const{
  if(!usable(token)||!sidSize||sidSize>sid.size()||
     !fitsSid(const_cast<BYTE*>(sid.data()),sid.data(),sidSize)||
     GetLengthSid(const_cast<BYTE*>(sid.data()))!=sidSize)return false;
  TOKEN_ELEVATION elevation{};TOKEN_ELEVATION_TYPE elevationType{};TOKEN_TYPE type{};
  DWORD returned=0,observedSession=0;
  if(!GetTokenInformation(token,TokenElevation,&elevation,sizeof(elevation),&returned)||
     returned!=sizeof(elevation)||elevation.TokenIsElevated||
     !GetTokenInformation(token,TokenElevationType,&elevationType,sizeof(elevationType),&returned)||
     returned!=sizeof(elevationType)||elevationType!=TokenElevationTypeDefault||
     !GetTokenInformation(token,TokenType,&type,sizeof(type),&returned)||
     returned!=sizeof(type)||type!=TokenPrimary||
     !GetTokenInformation(token,TokenSessionId,&observedSession,sizeof(observedSession),&returned)||
     returned!=sizeof(observedSession)||observedSession!=session)return false;
  alignas(void*) std::array<BYTE,65536> user{},groups{};
  if(!GetTokenInformation(token,TokenUser,user.data(),static_cast<DWORD>(user.size()),&returned)||
     returned<sizeof(TOKEN_USER)||returned>user.size())return false;
  const auto* u=reinterpret_cast<const TOKEN_USER*>(user.data());
  if(!fitsSid(u->User.Sid,user.data(),returned)||!EqualSid(u->User.Sid,const_cast<BYTE*>(sid.data())))return false;
  if(!GetTokenInformation(token,TokenGroups,groups.data(),static_cast<DWORD>(groups.size()),&returned)||
     returned<offsetof(TOKEN_GROUPS,Groups)||returned>groups.size())return false;
  const auto*g=reinterpret_cast<const TOKEN_GROUPS*>(groups.data());
  if(g->GroupCount>(returned - offsetof(TOKEN_GROUPS,Groups))/sizeof(SID_AND_ATTRIBUTES))return false;
  alignas(DWORD) std::array<BYTE,SECURITY_MAX_SID_SIZE>admin{};DWORD adminSize=static_cast<DWORD>(admin.size());
  if(!CreateWellKnownSid(WinBuiltinAdministratorsSid,nullptr,admin.data(),&adminSize))return false;
  for(DWORD i=0;i<g->GroupCount;++i)
   if(!fitsSid(g->Groups[i].Sid,groups.data(),returned)||EqualSid(g->Groups[i].Sid,admin.data()))return false;
  return true;
 }
 bool imageAndBirth(HANDLE process,DWORD expectedPid,std::wstring_view expectedImage,std::uint64_t expectedBirth)const{
  FILETIME start{},end{},kernel{},user{};
  std::array<wchar_t,32768> image{};DWORD n=static_cast<DWORD>(image.size());
  return expectedPid&&expectedBirth&&GetProcessId(process)==expectedPid&&
   WaitForSingleObject(process,0)==WAIT_TIMEOUT&&GetProcessTimes(process,&start,&end,&kernel,&user)&&
   ticks(start)==expectedBirth&&QueryFullProcessImageNameW(process,0,image.data(),&n)&&
   n>0&&n<image.size()&&image[n]==0&&std::wstring_view(image.data(),n).find(L'\0')==std::wstring_view::npos&&
   std::wstring_view(image.data(),n)==expectedImage&&WaitForSingleObject(process,0)==WAIT_TIMEOUT;
 }
 // Recorded parent is corroboration only. Windows permits selecting a
 // parent at process creation via PROC_THREAD_ATTRIBUTE_PARENT_PROCESS;
 // the independently authenticated launcher/handle/challenge is mandatory.
 bool recordedParent(){
  if(snapshot||!noImpersonation())return false;
  snapshot=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);
  if(!usable(snapshot))return false;
  PROCESSENTRY32W row{};row.dwSize=sizeof(row);
  if(!Process32FirstW(snapshot,&row))return false;
  DWORD count=0,ownRows=0,recorded=0;
  for(;;){
   if(++count>65536)return false;
   // No unrelated row/name is copied or reported.
   if(row.th32ProcessID==ownPid){
    ++ownRows;recorded=row.th32ParentProcessID;
    if(ownRows!=1)return false;
   }
   row.dwSize=sizeof(row);
   if(!Process32NextW(snapshot,&row)){
    if(GetLastError()!=ERROR_NO_MORE_FILES)return false;
    break;
   }
  }
  if(ownRows!=1||recorded!=workerPid||!CloseHandle(snapshot))return false;
  snapshot=nullptr;
  return noImpersonation();
 }
 bool stable(){
  return exactPermit()&&noImpersonation()&&workerPid!=ownPid&&workerBirth<ownBirth&&
   imageAndBirth(worker,workerPid,workerImage,workerBirth)&&
   imageAndBirth(GetCurrentProcess(),ownPid,guardianImage,ownBirth)&&
   standard(ownToken)&&standard(workerToken)&&recordedParent()&&
   imageAndBirth(worker,workerPid,workerImage,workerBirth)&&exactPermit()&&noImpersonation();
 }
 public:
 explicit Observer(const Permit&p):permit(p){}
 Observer(const Observer&)=delete;Observer&operator=(const Observer&)=delete;
 // Read-only. Unexpected acquired handles remain retained on uncertainty;
 // no implicit close, process termination, impersonation or retry.
 Result observe(){
  if(attempted){state=Result::held_refusal;return state;}
  attempted=true;state=Result::held_refusal;
  try{
   if(!usable(permit.inheritedWorker)||!permit.workerPid||!ticks(permit.workerBirth)||
      permit.workerImage.empty()||permit.workerImage.size()>32767||
      permit.guardianImage.empty()||permit.guardianImage.size()>32767||
      !permit.sidSize||permit.sidSize>permit.sid.size())return state;
   worker=permit.inheritedWorker;workerPid=permit.workerPid;workerBirth=ticks(permit.workerBirth);
   workerImage=permit.workerImage;guardianImage=permit.guardianImage;session=permit.session;
   sid=permit.sid;sidSize=permit.sidSize;
   threadId=GetCurrentThreadId();if(!threadId)return state;
   thread=OpenThread(THREAD_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,FALSE,threadId);
   if(!noImpersonation())return state;
   ownPid=GetCurrentProcessId();FILETIME start{},end{},kernel{},user{};
   if(!ownPid||!GetProcessTimes(GetCurrentProcess(),&start,&end,&kernel,&user))return state;
   ownBirth=ticks(start);
   if(!ownBirth||workerBirth>=ownBirth||workerPid==ownPid||!noImpersonation()||
      !OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&ownToken)||
      !OpenProcessToken(worker,TOKEN_QUERY,&workerToken)||!stable())return state;
   state=Result::held_observed;return state;
  }catch(...){return state;}
 }
 bool stillObserved(){
  if(state!=Result::held_observed){attempted=true;state=Result::held_refusal;return false;}
  state=Result::held_refusal;
  try{
   if(!stable())return false;
   state=Result::held_observed;return true;
  }catch(...){return false;}
 }
 // No public raw handle accessor. Same trusted guardian issuer may inspect
 // held object only through private friend; exact lifecycle/retirement and
 // original request/authenticated package/pipe admission are separate.
};
}
