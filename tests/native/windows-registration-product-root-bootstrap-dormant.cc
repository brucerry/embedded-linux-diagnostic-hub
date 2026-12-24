// Dormant product-context bootstrap: one already admitted profile parent,
// exactly derived maintenance sibling. No main, endpoint, caller or release.
#ifndef HUB_PRODUCT_FILEID_CORE_INCLUDED
#define HUB_PRODUCT_FILEID_CORE_INCLUDED
#include "windows-registration-directory-fileid-dormant.cc"
#endif
namespace hub_product_guardian_dormant { class Session; }
namespace diagnostic_hub::windows_registration { class GuardianTransportBridge; }
#include <userenv.h>
#include <aclapi.h>
#include <string>
#include <cstddef>
namespace hub_product_root_bootstrap_dormant {
namespace fid=hub_intent_native_id_dormant;
using View=std::wstring_view;
enum class SelectedBranch { existing, absent };
enum class Outcome { held_refusal,parent_held,sibling_held };
class Bootstrap;
class TrustedSetupAdmission;
class ReviewedRoot final {
 friend class Bootstrap;friend class TrustedSetupAdmission;friend class hub_product_guardian_dormant::Session;
 ReviewedRoot()=default;
 ReviewedRoot(const ReviewedRoot&)=delete;
 ReviewedRoot&operator=(const ReviewedRoot&)=delete;
 HANDLE profile=nullptr,parent=nullptr,existingSibling=nullptr;
 FILE_ID_INFO profileId{},parentId{},existingId{};
 std::wstring profileDos,profileGuid,parentGuid,rootLeaf,siblingLeaf;
 alignas(DWORD) std::array<BYTE,SECURITY_MAX_SID_SIZE> sid{};
 DWORD sidLength=0;
 SelectedBranch branch=SelectedBranch::existing;
};
// Undefined trusted worker authority. Independently binds exact original
// destination/review/consent/process/current account/profile + all retained
// ancestor objects, true profile DOS/GUID equivalence, root leaf and original
// Node lowercase-root SHA-256 sibling derivation, immutable reviewed branch/owner/journal scope.
// Selected absent is a reviewed action, not a perpetual absence assertion;
// actual absence and FILE_CREATED are independently checked at action time.
// Existing sibling branch also requires independently admitted owner and
// exact existing lock/journal inventory; a matching file ID is insufficient.
// No externally supplied path/file ID, positive flag or callable factory.
class TrustedSetupAdmission {
 public:
 static bool recheck(const ReviewedRoot&);
};
bool valid(HANDLE h){return h&&h!=INVALID_HANDLE_VALUE;}
bool equalId(const FILE_ID_INFO&a,const FILE_ID_INFO&b){
 return a.VolumeSerialNumber==b.VolumeSerialNumber&&
  std::memcmp(a.FileId.Identifier,b.FileId.Identifier,sizeof(a.FileId.Identifier))==0;
}
bool sameView(const fid::Observation&a,const fid::Observation&b){
 return fid::same(a,b)&&View(a.guid.data(),a.guidLen)==View(b.guid.data(),b.guidLen)&&
  View(a.native.data(),a.nativeLen)==View(b.native.data(),b.nativeLen);
}
// Role-scoped canonical existing non-root directory, not arbitrary native
// path lookup; name only checked against prior retained independent object.
bool ordinaryScope(const fid::Observation&o,View expected,size_t&nativePrefix){
 const View g(o.guid.data(),o.guidLen),n(o.native.data(),o.nativeLen);
 constexpr View gp=L"\\\\?\\Volume{",np=L"\\Device\\HarddiskVolume";
 constexpr size_t rootLength=gp.size()+38;
 if(g!=expected||g.size()<=rootLength||g.substr(0,gp.size())!=gp||
    g[rootLength-2]!=L'}'||g[rootLength-1]!=L'\\')return false;
 for(size_t i=0;i<36;++i){
  const wchar_t c=g[gp.size()+i];
  if((i==8||i==13||i==18||i==23)?c!=L'-':!fid::hex(c))return false;
 }
 std::array<wchar_t,rootLength+1>root{};
 std::memcpy(root.data(),g.data(),rootLength*sizeof(wchar_t));
 if(GetDriveTypeW(root.data())!=DRIVE_FIXED)return false;
 const View suffix=g.substr(rootLength);
 size_t begin=0;
 for(;;){
  const size_t at=suffix.find(L'\\',begin);
  if(!fid::component(suffix.substr(begin,at==View::npos?View::npos:at-begin)))return false;
  if(at==View::npos)break;
  begin=at+1;
 }
 if(n.substr(0,np.size())!=np)return false;
 nativePrefix=n.find(L'\\',np.size());
 if(nativePrefix==View::npos||nativePrefix==np.size()||nativePrefix-np.size()>10)return false;
 const View digits=n.substr(np.size(),nativePrefix-np.size());
 if(digits.front()==L'0')return false;
 for(wchar_t c:digits)if(c<L'0'||c>L'9')return false;
 return n.substr(nativePrefix+1)==suffix;
}
bool leafAllowed(View root,View sibling){
 constexpr View prefix=L".DiagnosticHub-maintenance-";
 if(!fid::component(root)||!fid::component(sibling)||
    root.substr(0,15)==L".DiagnosticHub-"||
    sibling.size()!=prefix.size()+20||sibling.substr(0,prefix.size())!=prefix)return false;
 const int cmp=CompareStringOrdinal(root.data(),static_cast<int>(root.size()),
  sibling.data(),static_cast<int>(sibling.size()),TRUE);
 if(cmp!=CSTR_LESS_THAN&&cmp!=CSTR_GREATER_THAN)return false;
 for(wchar_t c:sibling.substr(prefix.size()))
  if(!((c>=L'0'&&c<=L'9')||(c>=L'a'&&c<=L'f')))return false;
 return true;
}
bool boundSid(PSID p,const BYTE*bytes,DWORD length){
 const uintptr_t q=reinterpret_cast<uintptr_t>(p),base=reinterpret_cast<uintptr_t>(bytes);
 if(!q||q%alignof(DWORD)||q<base||q-base>length||length-(q-base)<offsetof(SID,SubAuthority))return false;
 const SID*s=reinterpret_cast<const SID*>(p);
 return s->SubAuthorityCount<=SID_MAX_SUB_AUTHORITIES&&
  offsetof(SID,SubAuthority)+sizeof(DWORD)*s->SubAuthorityCount<=length-(q-base)&&IsValidSid(p);
}
class Bootstrap final {
 friend class hub_product_guardian_dormant::Session;
 friend class diagnostic_hub::windows_registration::GuardianTransportBridge;
 const ReviewedRoot& root;
 hub_product_guardian_dormant::Session* guardian=nullptr;
 bool guardianLive()const;
 bool trustedRecheck()const;
 void poisonGuardian()const;
 HANDLE token=nullptr,parentNative=nullptr,profileNamed=nullptr,siblingNamed=nullptr,sibling=nullptr;
 HANDLE callingThread=nullptr;DWORD callingThreadId=0;
 mutable HANDLE unexpectedThreadToken=nullptr;
 fid::Custody existingNative{};
 FILE_ID_INFO actualSiblingId{};
 Outcome state=Outcome::held_refusal;
 bool started=false,branchAttempted=false;
 // The trusted owner must keep root immutable and alive through uncertainty.
 // Snapshot every selected input; native API names and branch use snapshots.
 HANDLE selectedProfile=nullptr,selectedParent=nullptr,selectedExisting=nullptr;
 FILE_ID_INFO selectedProfileId{},selectedParentId{},selectedExistingId{};
 std::wstring profileDos,profileGuid,parentGuid,rootLeaf,siblingLeaf;
 alignas(DWORD) std::array<BYTE,SECURITY_MAX_SID_SIZE> selectedSid{};DWORD selectedSidLength=0;
 SelectedBranch selectedBranch=SelectedBranch::existing;
 bool contextMatches()const{
  return root.profile==selectedProfile&&root.parent==selectedParent&&root.existingSibling==selectedExisting&&
   equalId(root.profileId,selectedProfileId)&&equalId(root.parentId,selectedParentId)&&
   equalId(root.existingId,selectedExistingId)&&root.profileDos==profileDos&&root.profileGuid==profileGuid&&
   root.parentGuid==parentGuid&&root.rootLeaf==rootLeaf&&root.siblingLeaf==siblingLeaf&&
   root.sid==selectedSid&&root.sidLength==selectedSidLength&&root.branch==selectedBranch;
 }
 bool capture(){
  if(root.profileDos.empty()||root.profileDos.size()>32767||root.profileGuid.empty()||
     root.profileGuid.size()>32767||root.parentGuid.empty()||root.parentGuid.size()>32767||
     !leafAllowed(root.rootLeaf,root.siblingLeaf)||root.sidLength==0||root.sidLength>root.sid.size())return false;
  selectedProfile=root.profile;selectedParent=root.parent;selectedExisting=root.existingSibling;
  selectedProfileId=root.profileId;selectedParentId=root.parentId;selectedExistingId=root.existingId;
  profileDos=root.profileDos;profileGuid=root.profileGuid;parentGuid=root.parentGuid;
  rootLeaf=root.rootLeaf;siblingLeaf=root.siblingLeaf;selectedSid=root.sid;selectedSidLength=root.sidLength;
  selectedBranch=root.branch;
  if(selectedBranch==SelectedBranch::absent&&(selectedExisting||selectedExistingId.VolumeSerialNumber||fid::nonzero(selectedExistingId.FileId)))return false;
  if(selectedBranch==SelectedBranch::existing&&(!valid(selectedExisting)||!selectedExistingId.VolumeSerialNumber||!fid::nonzero(selectedExistingId.FileId)))return false;
  if(selectedBranch!=SelectedBranch::absent&&selectedBranch!=SelectedBranch::existing)return false;
  return contextMatches();
 }
 // No impersonation: an unexpected token is escrowed, never reverted,
 // closed or used to proceed. The retained real thread proves the numerical
 // ID has not been recycled. Other API errors are not absence.
 bool noImpersonation()const{
  if(!guardianLive()||unexpectedThreadToken||!valid(callingThread)||!callingThreadId||
     GetCurrentThreadId()!=callingThreadId||GetThreadId(callingThread)!=callingThreadId||
     WaitForSingleObject(callingThread,0)!=WAIT_TIMEOUT)return false;
  HANDLE observed=nullptr;
  const BOOL opened=OpenThreadToken(GetCurrentThread(),TOKEN_QUERY,TRUE,&observed);
  const DWORD error=GetLastError();
  if(observed)unexpectedThreadToken=observed;
  return !opened&&!observed&&error==ERROR_NO_TOKEN;
 }
 bool account()const{
  if(!noImpersonation()||!valid(token)||selectedSidLength==0||selectedSidLength>selectedSid.size()||
     !boundSid(const_cast<BYTE*>(selectedSid.data()),selectedSid.data(),selectedSidLength)||
     GetLengthSid(const_cast<BYTE*>(selectedSid.data()))!=selectedSidLength)return false;
  TOKEN_ELEVATION elevation{};TOKEN_ELEVATION_TYPE type{};DWORD r=0;
  if(!GetTokenInformation(token,TokenElevation,&elevation,sizeof(elevation),&r)||
     r!=sizeof(elevation)||elevation.TokenIsElevated||
     !GetTokenInformation(token,TokenElevationType,&type,sizeof(type),&r)||
     r!=sizeof(type)||type!=TokenElevationTypeDefault)return false;
  alignas(void*) std::array<BYTE,65536>bytes{},groups{};
  if(!GetTokenInformation(token,TokenUser,bytes.data(),static_cast<DWORD>(bytes.size()),&r)||
     r<sizeof(TOKEN_USER)||r>bytes.size())return false;
  const auto*u=reinterpret_cast<const TOKEN_USER*>(bytes.data());
  if(!boundSid(u->User.Sid,bytes.data(),r)||
     !EqualSid(u->User.Sid,const_cast<BYTE*>(selectedSid.data())))return false;
  if(!GetTokenInformation(token,TokenGroups,groups.data(),static_cast<DWORD>(groups.size()),&r)||
     r<offsetof(TOKEN_GROUPS,Groups)||r>groups.size())return false;
  const auto*g=reinterpret_cast<const TOKEN_GROUPS*>(groups.data());
  if(g->GroupCount>(r - offsetof(TOKEN_GROUPS,Groups))/sizeof(SID_AND_ATTRIBUTES))return false;
  alignas(DWORD) std::array<BYTE,SECURITY_MAX_SID_SIZE>admin{};
  DWORD adminSize=static_cast<DWORD>(admin.size());
  if(!CreateWellKnownSid(WinBuiltinAdministratorsSid,nullptr,admin.data(),&adminSize))return false;
  for(DWORD i=0;i<g->GroupCount;++i)
   if(!boundSid(g->Groups[i].Sid,groups.data(),r)||EqualSid(g->Groups[i].Sid,admin.data()))return false;
  std::array<wchar_t,32768> path{};DWORD n=static_cast<DWORD>(path.size());
  return GetUserProfileDirectoryW(token,path.data(),&n)&&n>1&&n<=path.size()&&
   path[n-1]==0&&View(path.data(),n-1).find(L'\0')==View::npos&&
   View(path.data(),n-1)==profileDos&&noImpersonation();
 }
 bool directory(HANDLE h,View path,const FILE_ID_INFO&expected,fid::Observation&o)const{
  size_t prefix=0;
  return fid::snapshot(h,o)&&ordinaryScope(o,path,prefix)&&equalId(o.id,expected);
 }
 bool parents(fid::Observation&profile,fid::Observation&parent)const{
  if(!contextMatches()||!trustedRecheck()||!account()||
     !leafAllowed(rootLeaf,siblingLeaf)||
     !directory(selectedProfile,profileGuid,selectedProfileId,profile)||
     !directory(selectedParent,parentGuid,selectedParentId,parent)||
     profile.id.VolumeSerialNumber!=parent.id.VolumeSerialNumber)return false;
  if(parentGuid==profileGuid)return sameView(profile,parent);
  return parentGuid.rfind(profileGuid+L"\\",0)==0&&!equalId(profile.id,parent.id);
 }
 bool namedProfile()const{
  fid::Observation o{};
  return directory(profileNamed,profileGuid,selectedProfileId,o);
 }
 bool parentStable()const{
  fid::Observation p{},a{},b{};
  return parents(p,a)&&namedProfile()&&
   directory(parentNative,parentGuid,selectedParentId,b)&&sameView(a,b)&&
   trustedRecheck()&&contextMatches()&&noImpersonation();
 }
 // Copy only the documented 64-bit NTFS reference from existing
 // independently admitted retained parent; preserve original core's
 // separate 128-bit identity check and no general externally chosen target.
 bool reopenSelectedParent(){
  fid::Observation p{},a{},b{},again{};size_t prefix=0;
  if(!parents(p,a)||!namedProfile()||!ordinaryScope(a,parentGuid,prefix)||parentNative)return false;
  const ULONGLONG ref=(static_cast<ULONGLONG>(a.legacy.nFileIndexHigh)<<32)|a.legacy.nFileIndexLow;
  std::array<wchar_t,64> binary{};
  const size_t chars=prefix+1+sizeof(ref)/sizeof(wchar_t);
  if(chars>binary.size())return false;
  std::memcpy(binary.data(),a.native.data(),(prefix+1)*sizeof(wchar_t));
  std::memcpy(binary.data()+prefix+1,&ref,sizeof(ref));
  UNICODE_STRING name{};name.Buffer=binary.data();
  name.Length=static_cast<USHORT>(chars*sizeof(wchar_t));name.MaximumLength=name.Length;
  OBJECT_ATTRIBUTES attrs{};attrs.Length=sizeof(attrs);attrs.ObjectName=&name;
  IO_STATUS_BLOCK io{};
  constexpr ACCESS_MASK access=FILE_LIST_DIRECTORY|FILE_TRAVERSE|FILE_READ_ATTRIBUTES|READ_CONTROL|SYNCHRONIZE;
  if(!noImpersonation())return false;
  const NTSTATUS s=NtCreateFile(&parentNative,access,&attrs,&io,nullptr,FILE_ATTRIBUTE_NORMAL,
   FILE_SHARE_READ,fid::OpenExisting,fid::Directory|fid::SyncNonAlert|fid::ById,nullptr,0);
  return s==0&&io.Status==0&&io.Information==fid::Opened&&valid(parentNative)&&
   parentNative!=selectedParent&&parentNative!=selectedProfile&&parentNative!=profileNamed&&
   directory(parentNative,parentGuid,selectedParentId,b)&&
   directory(selectedParent,parentGuid,selectedParentId,again)&&sameView(a,b)&&sameView(a,again)&&
   parentStable();
 }
 bool exactNewOwner(HANDLE h)const{
  if(!noImpersonation())return false;
  PSID owner=nullptr;PSECURITY_DESCRIPTOR sd=nullptr;
  const DWORD s=GetSecurityInfo(h,SE_FILE_OBJECT,OWNER_SECURITY_INFORMATION,&owner,nullptr,nullptr,nullptr,&sd);
  bool okay=s==ERROR_SUCCESS&&sd&&owner&&IsValidSid(owner)&&
    EqualSid(owner,const_cast<BYTE*>(selectedSid.data()));
  if(sd&&LocalFree(sd)!=nullptr)okay=false;
  return okay&&noImpersonation();
 }
 std::wstring siblingName()const{return parentGuid+L"\\"+siblingLeaf;}
 bool inspectSibling(HANDLE h,const FILE_ID_INFO&id,fid::Observation&o)const{
  size_t p=0;
  return fid::snapshot(h,o)&&fid::expectedScope(o,siblingName(),p)&&equalId(o.id,id)&&
   o.id.VolumeSerialNumber==selectedParentId.VolumeSerialNumber&&
   !equalId(o.id,selectedParentId)&&!equalId(o.id,selectedProfileId);
 }
 bool openNamedSibling(){
  if(siblingNamed)return false;
  const std::wstring exact=siblingName();if(!noImpersonation())return false;
  siblingNamed=CreateFileW(exact.c_str(),FILE_LIST_DIRECTORY|FILE_TRAVERSE|FILE_READ_ATTRIBUTES|READ_CONTROL,
   FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
  return valid(siblingNamed)&&noImpersonation();
 }
 bool sameSibling()const{
  fid::Observation a{},b{};
  return parentStable()&&sibling!=siblingNamed&&inspectSibling(sibling,actualSiblingId,a)&&
   inspectSibling(siblingNamed,actualSiblingId,b)&&sameView(a,b)&&
   (selectedBranch==SelectedBranch::existing||exactNewOwner(sibling))&&parentStable();
 }
 bool createFixedSibling(){
  // Distinguish exact name absence from errors/path disappearance. This
  // read-only name check does not confer create authority; FILE_CREATE
  // and FILE_CREATED enforce fresh disposition. No retry/adoption.
  if(selectedExisting||sibling||siblingNamed||!parentStable())return false;
  const std::wstring exact=siblingName();if(!noImpersonation())return false;
  siblingNamed=CreateFileW(exact.c_str(),FILE_LIST_DIRECTORY|FILE_TRAVERSE|FILE_READ_ATTRIBUTES|READ_CONTROL,
   FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
  const DWORD error=GetLastError();
  if(siblingNamed!=INVALID_HANDLE_VALUE||error!=ERROR_FILE_NOT_FOUND||!noImpersonation())return false;
  siblingNamed=nullptr;
  if(!parentStable())return false;
  UNICODE_STRING leaf{};leaf.Buffer=const_cast<PWSTR>(siblingLeaf.data());
  leaf.Length=static_cast<USHORT>(siblingLeaf.size()*sizeof(wchar_t));leaf.MaximumLength=leaf.Length;
  OBJECT_ATTRIBUTES attrs{};attrs.Length=sizeof(attrs);attrs.RootDirectory=parentNative;attrs.ObjectName=&leaf;
  IO_STATUS_BLOCK io{};
  constexpr ACCESS_MASK access=FILE_LIST_DIRECTORY|FILE_TRAVERSE|FILE_READ_ATTRIBUTES|READ_CONTROL|SYNCHRONIZE;
  if(!noImpersonation())return false;
  const NTSTATUS s=NtCreateFile(&sibling,access,&attrs,&io,nullptr,FILE_ATTRIBUTE_NORMAL,
   FILE_SHARE_READ,2,fid::Directory|fid::SyncNonAlert,nullptr,0);
  // FILE_CREATE=2 and FILE_CREATED=2. No OPEN_IF and no unsupported
  // directory + OPEN_REPARSE_POINT option. Unexpected handle stays held.
  if(s!=0||io.Status!=0||io.Information!=2||!valid(sibling))return false;
  fid::Observation made{};size_t p=0;
  if(!fid::snapshot(sibling,made)||!fid::expectedScope(made,siblingName(),p))return false;
  actualSiblingId=made.id;
  return exactNewOwner(sibling)&&parentStable()&&openNamedSibling()&&sameSibling();
 }
 bool admitExistingSibling(){
  if(!valid(selectedExisting)||sibling||siblingNamed||!parentStable())return false;
  fid::Observation prior{};
  if(!inspectSibling(selectedExisting,selectedExistingId,prior)||
   !noImpersonation()||fid::reopenExistingMaintenanceById(selectedExisting,siblingName(),
    selectedExistingId,existingNative)!=fid::Outcome::held_object_verified)return false;
  sibling=existingNative.reopened;actualSiblingId=selectedExistingId;
  return openNamedSibling()&&sameSibling();
 }
 public:
 explicit Bootstrap(const ReviewedRoot&r):root(r){}
 Bootstrap(const Bootstrap&)=delete;Bootstrap&operator=(const Bootstrap&)=delete;
 // No destructor closes handle on refusal. Actual lifetime owner must retain
 // all handles/context including on exceptions. No alternate branch/retry.
 Outcome acquireParent(){
  if(!guardianLive()||started||branchAttempted){poisonGuardian();started=true;branchAttempted=true;state=Outcome::held_refusal;return state;}
  started=true;state=Outcome::held_refusal;
  try{
   callingThreadId=GetCurrentThreadId();
   if(!callingThreadId)return state;
   callingThread=OpenThread(THREAD_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,FALSE,callingThreadId);
   if(!noImpersonation()||!capture()||!trustedRecheck()||!contextMatches()||!noImpersonation()||
    !OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token)||!account())return state;
   if(!noImpersonation())return state;
   profileNamed=CreateFileW(profileDos.c_str(),FILE_LIST_DIRECTORY|FILE_TRAVERSE|FILE_READ_ATTRIBUTES|READ_CONTROL,
    FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
   if(!valid(profileNamed)||profileNamed==selectedProfile||profileNamed==selectedParent||!namedProfile()||!reopenSelectedParent())return state;
   if(!guardianLive())return state;
   state=Outcome::parent_held;return state;
  }catch(...){return state;}
 }
 Outcome acquireSelectedSibling(){
  if(!guardianLive()||state!=Outcome::parent_held||branchAttempted){poisonGuardian();started=true;branchAttempted=true;state=Outcome::held_refusal;return state;}
  branchAttempted=true;state=Outcome::held_refusal;
  try{
   if(!parentStable())return state;
   bool result=false;
   switch(selectedBranch){
    case SelectedBranch::existing:result=admitExistingSibling();break;
    case SelectedBranch::absent:result=createFixedSibling();break;
   }
   if(!result||!sameSibling()||!trustedRecheck()||!contextMatches()||!noImpersonation())return state;
   if(!guardianLive())return state;
   state=Outcome::sibling_held;return state;
  }catch(...){return state;}
 }
 private:
 bool stillHeldForGuardian(){
  if(!guardianLive()||state!=Outcome::sibling_held){poisonGuardian();started=true;branchAttempted=true;state=Outcome::held_refusal;return false;}
  state=Outcome::held_refusal;
  try{
   if(!sameSibling()||!contextMatches()||!noImpersonation())return false;
   if(!guardianLive())return false;
   state=Outcome::sibling_held;return true;
  }catch(...){return false;}
 }
 // No public raw handle or path; eventual trusted ProductRootAuthority
 // handoff must internalize live objects and exact original semantic lock
 // binding. No release or retirement implemented.
};
}
