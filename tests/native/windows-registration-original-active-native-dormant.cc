// Dormant actual original fresh candidate source evidence. No entrypoint,
// package/SDK issuer, effect, generic path endpoint, activation or retirement.
#ifndef HUB_PRODUCT_FILEID_CORE_INCLUDED
#define HUB_PRODUCT_FILEID_CORE_INCLUDED
#include "windows-registration-directory-fileid-dormant.cc"
#endif
#include <bcrypt.h>
#include <string>
namespace diagnostic_hub::windows_registration {class GuardianTransportBridge;}
namespace hub_product_guardian_dormant {class Session;class WorkerAdmission;}
namespace hub_original_active_source_dormant {
namespace fid=hub_intent_native_id_dormant;
using View=std::wstring_view;
constexpr size_t MaxJournal=16384,MaxDescriptor=4*1024*1024;
class OriginalNativeIssuer; // still undefined: actual private in-worker native issuer
class Evidence;
struct RootNames {std::wstring guid,native;};
struct HeldDirectory {
 HANDLE handle=nullptr;
 FILE_ID_INFO id{};
 RootNames names;
};
struct JournalExpectation {
 std::array<BYTE,MaxJournal> raw{};DWORD length=0;
 std::array<BYTE,32> rawSha{},sourceDescriptorSha{},candidateDigest{};
 DWORD sourceDescriptorBytes=0;
 std::uint64_t activatedAt=0;
 std::wstring transaction,installation,version,sourceCommit;
};
class FreshScope final {
 friend class OriginalNativeIssuer;friend class Evidence;friend class diagnostic_hub::windows_registration::GuardianTransportBridge;
 FreshScope()=default;FreshScope(const FreshScope&)=delete;
 FreshScope&operator=(const FreshScope&)=delete;
 // Must derive from one native admitted original worker session; neither JS
 // projection nor a frame mints these retained objects. Source root admitted
 // and kept before its original raw descriptor read, package authority held.
 const hub_product_guardian_dormant::Session* originalOwner=nullptr;
 const hub_product_guardian_dormant::WorkerAdmission* originalWorker=nullptr;
 HeldDirectory source,parent,maintenance,originalStage;
 std::wstring rootLeaf,transaction,installation;
 std::uint64_t deadline=0;
};
class SavedScope final {
 friend class OriginalNativeIssuer;friend class Evidence;friend class diagnostic_hub::windows_registration::GuardianTransportBridge;
 SavedScope()=default;SavedScope(const SavedScope&)=delete;
 SavedScope&operator=(const SavedScope&)=delete;
 const FreshScope* owner=nullptr;
 // Independently captured exact original private worker expected snapshot
 // after successful original candidate-active save, before integration.
 JournalExpectation expected;
};
// No stubs: must bind actual same-owner worker, ordinary SID/profile,
// original singleton/review/consent + verified source package, actual
// retained maintenance lock and actual source/profile/parent ancestor
// pins. Must prove exclusive ordinary fixture writers, no impersonation,
// exact current original phase and actual sourceBytes/activation context.
// It does not attest observed journal bytes or replace physical checks.
class OriginalNativeIssuer {
 public:
 static bool recheckPreMove(const FreshScope&);
 static bool recheckSaved(const FreshScope&,const SavedScope&);
};
bool valid(HANDLE h){return h&&h!=INVALID_HANDLE_VALUE;}
bool notInherited(HANDLE h){DWORD flags=0;return valid(h)&&GetHandleInformation(h,&flags)&&!(flags&HANDLE_FLAG_INHERIT);}
bool validCng(PVOID h){return h&&h!=INVALID_HANDLE_VALUE;}
bool sameId(const FILE_ID_INFO&a,const FILE_ID_INFO&b){
 return a.VolumeSerialNumber==b.VolumeSerialNumber&&
  std::memcmp(a.FileId.Identifier,b.FileId.Identifier,sizeof(a.FileId.Identifier))==0;
}
bool named(const fid::Observation&o,const RootNames&n){
 return View(o.guid.data(),o.guidLen)==n.guid&&View(o.native.data(),o.nativeLen)==n.native;
}
bool namesMatch(const RootNames&a,const RootNames&b){return a.guid==b.guid&&a.native==b.native;}
bool uuid4(View v){
 if(v.size()!=36||v[14]!=L'4'||View(L"89ab").find(v[19])==View::npos)return false;
 for(size_t i=0;i<v.size();++i){
  if(i==8||i==13||i==18||i==23){if(v[i]!=L'-')return false;}
  else if(!((v[i]>=L'0'&&v[i]<=L'9')||(v[i]>=L'a'&&v[i]<=L'f')))return false;
 }
 return true;
}
bool hexCommit(View v){
 if(v.size()!=40)return false;
 for(auto c:v)if(!((c>=L'0'&&c<=L'9')||(c>=L'a'&&c<=L'f')))return false;
 return true;
}
bool notZero(const std::array<BYTE,32>&v){BYTE b=0;for(auto x:v)b=static_cast<BYTE>(b|x);return b!=0;}
RootNames childNames(const RootNames&base,View leaf){
 RootNames out=base;out.guid+=L'\\';out.guid+=leaf;out.native+=L'\\';out.native+=leaf;return out;
}
struct FileSnapshot {
 FILE_ID_INFO id{};FILE_STANDARD_INFO standard{};FILE_ATTRIBUTE_TAG_INFO tag{};
 std::array<wchar_t,32768>guid{},native{};DWORD guidLen=0,nativeLen=0;
};
enum class State {held_refusal,stage_held,observed_unqualified};
class Evidence final {
 friend class OriginalNativeIssuer;friend class diagnostic_hub::windows_registration::GuardianTransportBridge;
 explicit Evidence(const FreshScope&v):input(v){}
 Evidence(const Evidence&)=delete;Evidence&operator=(const Evidence&)=delete;
 const FreshScope&input;
 const hub_product_guardian_dormant::Session* owner=nullptr;
 const hub_product_guardian_dormant::WorkerAdmission* worker=nullptr;
 HeldDirectory source,parent,maintenance,originalStage;
 std::wstring rootLeaf,transaction,installation,stageLeaf;
 RootNames activeNames,stageNames,journalNames;
 std::uint64_t deadline=0;
 // All acquired references stay in this same retained heap owner, including
 // refusal. Actual source/parent/maintenance remain held by original owner.
 // Both pre-move stage handles are read-only share-delete before original
 // rename; new active and all independent journal readers deny delete/write.
 HANDLE stage=nullptr,active=nullptr,journalA=nullptr,journalB=nullptr,journalFinal=nullptr,impersonating=nullptr;
 std::array<HANDLE,3> bridgeJournal{},afterJournal{};size_t nextBridgeRole=0,completedBridgeRoles=0;
 fid::Observation stageBefore{},originalStageBefore{},stageNow{},originalStageNow{},activeNow{},scratch{};
 FileSnapshot fileA{},fileB{},againA{},againB{},finalFile{},bridgeFile{};
 std::array<BYTE,MaxJournal> rawA{},rawB{},rawFinal{},bridgeRaw{};
 std::array<BYTE,32> actualRawSha{};
 BCRYPT_ALG_HANDLE alg=nullptr;BCRYPT_HASH_HANDLE hash=nullptr;
 std::array<BYTE,65536> hashObject{};
 JournalExpectation expected{};
 const SavedScope* saved=nullptr;
 bool began=false,postBegan=false,busy=false,poisoned=false,inTrusted=false;
 State state=State::held_refusal;
 bool refuse(){poisoned=true;busy=false;state=State::held_refusal;return false;}
 bool live()const{return busy&&!poisoned&&!inTrusted&&state==State::held_refusal&&
  deadline&&GetTickCount64()<deadline;}
 bool ownThread(){
  if(!live()||impersonating)return false;
  if(OpenThreadToken(GetCurrentThread(),TOKEN_QUERY,TRUE,&impersonating))return false;
  return !impersonating&&GetLastError()==ERROR_NO_TOKEN&&live();
 }
 bool exactInput()const{
  return owner&&worker&&input.originalOwner==owner&&input.originalWorker==worker&&deadline==input.deadline&&
   rootLeaf==input.rootLeaf&&transaction==input.transaction&&installation==input.installation&&
   input.source.handle==source.handle&&sameId(input.source.id,source.id)&&namesMatch(input.source.names,source.names)&&
   input.parent.handle==parent.handle&&sameId(input.parent.id,parent.id)&&namesMatch(input.parent.names,parent.names)&&
   input.maintenance.handle==maintenance.handle&&sameId(input.maintenance.id,maintenance.id)&&namesMatch(input.maintenance.names,maintenance.names)&&
   input.originalStage.handle==originalStage.handle&&sameId(input.originalStage.id,originalStage.id)&&namesMatch(input.originalStage.names,originalStage.names);
 }
 bool exactSaved()const{
  if(!saved)return false;const auto&v=saved->expected;
  return saved->owner==&input&&v.length==expected.length&&v.length&&v.length<=MaxJournal&&
   std::memcmp(v.raw.data(),expected.raw.data(),v.length)==0&&v.rawSha==expected.rawSha&&
   v.sourceDescriptorSha==expected.sourceDescriptorSha&&v.sourceDescriptorBytes==expected.sourceDescriptorBytes&&
   v.candidateDigest==expected.candidateDigest&&v.activatedAt==expected.activatedAt&&
   v.transaction==expected.transaction&&v.installation==expected.installation&&
   v.version==expected.version&&v.sourceCommit==expected.sourceCommit;
 }
 bool stableDir(const HeldDirectory&d){
  return live()&&notInherited(d.handle)&&fid::snapshot(d.handle,scratch)&&sameId(scratch.id,d.id)&&named(scratch,d.names)&&live();
 }
 bool originalDirs(){
  return live()&&exactInput()&&ownThread()&&stableDir(source)&&stableDir(parent)&&stableDir(maintenance)&&
   parent.id.VolumeSerialNumber==maintenance.id.VolumeSerialNumber&&
   !sameId(source.id,parent.id)&&!sameId(source.id,maintenance.id)&&!sameId(parent.id,maintenance.id)&&
   live();
 }
 template<class Call> bool trusted(Call call,bool post){
  if(!originalDirs()||(post&&!exactSaved()))return false;
  inTrusted=true;bool okay=false;try{okay=call();}catch(...){okay=false;}inTrusted=false;
  return okay&&originalDirs()&&(!post||exactSaved())&&live();
 }
 bool newHandleDistinct(const HANDLE&h)const{
  if(!valid(h))return false;
  const HANDLE*const known[]={&source.handle,&parent.handle,&maintenance.handle,&originalStage.handle,
   &stage,&active,&journalA,&journalB,&journalFinal,&impersonating};
  for(auto k:known)if(k!=&h&&*k==h)return false;
  for(const auto&k:bridgeJournal)if(&k!=&h&&k==h)return false;
  for(const auto&k:afterJournal)if(&k!=&h&&k==h)return false;
  return notInherited(h);
 }
 // Exactly one private selected component relative to previous native-held
 // directory; type-neutral open+postvalidate, no unsupported flag combo.
 // All opens FILE_OPEN, no create/retry or arbitrary pathname.
 bool relative(HANDLE directory,View leaf,ACCESS_MASK access,ULONG sharing,HANDLE&out){
  if(!originalDirs()||out||!fid::component(leaf)||!valid(directory))return false;
  UNICODE_STRING name{};name.Buffer=const_cast<PWSTR>(leaf.data());
  name.Length=static_cast<USHORT>(leaf.size()*sizeof(wchar_t));name.MaximumLength=name.Length;
  OBJECT_ATTRIBUTES oa{};oa.Length=sizeof(oa);oa.RootDirectory=directory;oa.ObjectName=&name;
  IO_STATUS_BLOCK io{};
  const NTSTATUS s=NtCreateFile(&out,access,&oa,&io,nullptr,FILE_ATTRIBUTE_NORMAL,
   sharing,fid::OpenExisting,fid::SyncNonAlert|0x00200000,nullptr,0);
  return s==0&&io.Status==0&&io.Information==fid::Opened&&newHandleDistinct(out)&&originalDirs();
 }
 bool snapshotFile(HANDLE h,FileSnapshot&v){
  if(!originalDirs()||!notInherited(h)||GetFileType(h)!=FILE_TYPE_DISK)return false;
  if(!GetFileInformationByHandleEx(h,FileIdInfo,&v.id,static_cast<DWORD>(sizeof(v.id)))||
     !GetFileInformationByHandleEx(h,FileStandardInfo,&v.standard,static_cast<DWORD>(sizeof(v.standard)))||
     !GetFileInformationByHandleEx(h,FileAttributeTagInfo,&v.tag,static_cast<DWORD>(sizeof(v.tag))))return false;
  if(v.id.VolumeSerialNumber!=maintenance.id.VolumeSerialNumber||!fid::nonzero(v.id.FileId)||
     v.standard.Directory||v.standard.DeletePending||v.standard.NumberOfLinks!=1||
     v.standard.EndOfFile.QuadPart!=static_cast<LONGLONG>(expected.length)||
     (v.tag.FileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT|FILE_ATTRIBUTE_OFFLINE)))return false;
  v.guidLen=GetFinalPathNameByHandleW(h,v.guid.data(),static_cast<DWORD>(v.guid.size()),VOLUME_NAME_GUID|FILE_NAME_NORMALIZED);
  v.nativeLen=GetFinalPathNameByHandleW(h,v.native.data(),static_cast<DWORD>(v.native.size()),VOLUME_NAME_NT|FILE_NAME_NORMALIZED);
  return v.guidLen&&v.guidLen<v.guid.size()&&v.nativeLen&&v.nativeLen<v.native.size()&&
   !v.guid[v.guidLen]&&!v.native[v.nativeLen]&&View(v.guid.data(),v.guidLen)==journalNames.guid&&
   View(v.native.data(),v.nativeLen)==journalNames.native&&originalDirs();
 }
 bool readExact(HANDLE file,std::array<BYTE,MaxJournal>&out){
  // New independently opened file objects; no inherited/shared file offset.
  if(!originalDirs()||!exactSaved()||!expected.length||expected.length>out.size())return false;
  DWORD got=0;
  if(!ReadFile(file,out.data(),expected.length,&got,nullptr)||got!=expected.length||!live())return false;
  BYTE extra=0;got=1;
  if(!ReadFile(file,&extra,1,&got,nullptr)||got!=0||!originalDirs()||!exactSaved())return false;
  return std::memcmp(out.data(),expected.raw.data(),expected.length)==0;
 }
 bool hashActual(){
  if(!originalDirs()||!exactSaved()||alg||hash)return false;
  if(BCryptOpenAlgorithmProvider(&alg,BCRYPT_SHA256_ALGORITHM,MS_PRIMITIVE_PROVIDER,0)!=0||!validCng(alg)||!live())return false;
  DWORD objectLength=0,hashLength=0,got=0;
  if(BCryptGetProperty(alg,BCRYPT_OBJECT_LENGTH,reinterpret_cast<PUCHAR>(&objectLength),static_cast<ULONG>(sizeof(objectLength)),&got,0)!=0||
     got!=sizeof(objectLength)||!objectLength||objectLength>hashObject.size()||
     BCryptGetProperty(alg,BCRYPT_HASH_LENGTH,reinterpret_cast<PUCHAR>(&hashLength),static_cast<ULONG>(sizeof(hashLength)),&got,0)!=0||
     got!=sizeof(hashLength)||hashLength!=actualRawSha.size()||!live())return false;
  if(BCryptCreateHash(alg,&hash,hashObject.data(),objectLength,nullptr,0,0)!=0||!validCng(hash)||hash==alg||!live()||
     BCryptHashData(hash,rawA.data(),expected.length,0)!=0||!live()||
     BCryptFinishHash(hash,actualRawSha.data(),static_cast<ULONG>(actualRawSha.size()),0)!=0||!live())return false;
  if(BCryptDestroyHash(hash)!=0)return false;hash=nullptr;
  if(BCryptCloseAlgorithmProvider(alg,0)!=0)return false;alg=nullptr;
  return actualRawSha==expected.rawSha&&originalDirs()&&exactSaved();
 }
 bool activeExact(){
  return originalDirs()&&notInherited(stage)&&notInherited(originalStage.handle)&&notInherited(active)&&
   fid::snapshot(stage,stageNow)&&fid::snapshot(originalStage.handle,originalStageNow)&&fid::snapshot(active,activeNow)&&
   fid::same(stageBefore,stageNow)&&fid::same(originalStageBefore,originalStageNow)&&
   fid::same(stageBefore,originalStageNow)&&fid::same(stageBefore,activeNow)&&
   named(stageNow,activeNames)&&named(originalStageNow,activeNames)&&named(activeNow,activeNames)&&
   stage!=active&&originalStage.handle!=active&&originalStage.handle!=stage&&
   activeNow.id.VolumeSerialNumber==parent.id.VolumeSerialNumber&&originalDirs();
 }
 // Called only after verified original stage prepared and immediately before
 // original move. Source/package roots held by earlier original owner.
 bool beforeMove(){
  if(began||busy||poisoned)return refuse();began=true;busy=true;
  try{
   owner=input.originalOwner;worker=input.originalWorker;deadline=input.deadline;source=input.source;parent=input.parent;maintenance=input.maintenance;originalStage=input.originalStage;
   rootLeaf=input.rootLeaf;transaction=input.transaction;installation=input.installation;
   if(!originalDirs()||!uuid4(transaction)||!uuid4(installation)||transaction==installation||
      !fid::component(rootLeaf))return refuse();
   stageLeaf=L"stage-"+transaction;stageNames=childNames(maintenance.names,stageLeaf);
   activeNames=childNames(parent.names,rootLeaf);journalNames=childNames(maintenance.names,L"journal.json");
   // Original stage handle is independently retained from actual original
   // stage creation under same owner, not inferred from a name observed now.
   if(!trusted([&](){return OriginalNativeIssuer::recheckPreMove(input);},false)||
      !namesMatch(originalStage.names,stageNames)||!notInherited(originalStage.handle)||!fid::snapshot(originalStage.handle,originalStageBefore)||
      !sameId(originalStageBefore.id,originalStage.id)||!named(originalStageBefore,stageNames)||
      !relative(maintenance.handle,stageLeaf,FILE_READ_ATTRIBUTES|SYNCHRONIZE,
       FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,stage)||
      !fid::snapshot(stage,stageBefore)||stage==originalStage.handle||
      !fid::same(stageBefore,originalStageBefore)||!named(stageBefore,stageNames)||
      stageBefore.id.VolumeSerialNumber!=parent.id.VolumeSerialNumber||
      sameId(stageBefore.id,parent.id)||sameId(stageBefore.id,maintenance.id)||sameId(stageBefore.id,source.id)||
      !trusted([&](){return OriginalNativeIssuer::recheckPreMove(input);},false)||
      !notInherited(stage)||!notInherited(originalStage.handle)||
      !fid::snapshot(stage,stageNow)||!fid::snapshot(originalStage.handle,originalStageNow)||
      !fid::same(stageBefore,stageNow)||!fid::same(originalStageBefore,originalStageNow)||
      !named(stageNow,stageNames)||!named(originalStageNow,stageNames)||!live())return refuse();
   busy=false;state=State::stage_held;return true;
  }catch(...){return refuse();}
 }
 // Immediate original post-candidate-active save, before integration. Only
 // the same actual native owner can issue SavedScope. No original move/save
 // performed here. No emitted proof is license to mutate registry.
 bool afterSave(const SavedScope&v){
  if(!began||postBegan||busy||poisoned||state!=State::stage_held)return refuse();
  postBegan=true;busy=true;state=State::held_refusal;
  try{
   saved=&v;expected=v.expected;
   if(!originalDirs()||!exactSaved()||expected.transaction!=transaction||expected.installation!=installation||
      !expected.activatedAt||expected.activatedAt>9007199254740991ULL||
      !expected.sourceDescriptorBytes||expected.sourceDescriptorBytes>MaxDescriptor||
      !notZero(expected.rawSha)||!notZero(expected.sourceDescriptorSha)||!notZero(expected.candidateDigest)||
      !hexCommit(expected.sourceCommit)||expected.version.empty()||expected.version.size()>128||
      !trusted([&](){return OriginalNativeIssuer::recheckSaved(input,v);},true)||
      !relative(parent.handle,rootLeaf,FILE_LIST_DIRECTORY|FILE_TRAVERSE|FILE_READ_ATTRIBUTES|SYNCHRONIZE,FILE_SHARE_READ,active)||!activeExact()||
      !relative(maintenance.handle,L"journal.json",FILE_READ_DATA|FILE_READ_ATTRIBUTES|SYNCHRONIZE,FILE_SHARE_READ,journalA)||
      !relative(maintenance.handle,L"journal.json",FILE_READ_DATA|FILE_READ_ATTRIBUTES|SYNCHRONIZE,FILE_SHARE_READ,journalB)||
      journalA==journalB||!snapshotFile(journalA,fileA)||!snapshotFile(journalB,fileB)||
      !sameId(fileA.id,fileB.id)||!readExact(journalA,rawA)||!readExact(journalB,rawB)||rawA!=rawB||
      !hashActual()||!snapshotFile(journalA,againA)||!snapshotFile(journalB,againB)||
      !sameId(fileA.id,againA.id)||!sameId(fileB.id,againB.id)||!activeExact()||
      !trusted([&](){return OriginalNativeIssuer::recheckSaved(input,v);},true)||!activeExact()||
      !relative(maintenance.handle,L"journal.json",FILE_READ_DATA|FILE_READ_ATTRIBUTES|SYNCHRONIZE,FILE_SHARE_READ,journalFinal)||
      journalFinal==journalA||journalFinal==journalB||!snapshotFile(journalFinal,finalFile)||
      !sameId(fileA.id,finalFile.id)||!readExact(journalFinal,rawFinal)||rawFinal!=rawA||
      !snapshotFile(journalFinal,finalFile)||!sameId(fileA.id,finalFile.id)||
      !activeExact()||!originalDirs()||!exactSaved())return refuse();
   busy=false;state=State::observed_unqualified;return true;
  }catch(...){return refuse();}
 }
 // One fresh independent named read per phase bracket; never seek/read
 // inherited or duplicated file offsets. Both role arrays retained.
 bool recheckRoleJournal(HANDLE&reader){
  if(!saved||!activeExact()||!exactSaved()||
     !trusted([&](){return OriginalNativeIssuer::recheckSaved(input,*saved);},true)||!activeExact()||
     !relative(maintenance.handle,L"journal.json",FILE_READ_DATA|FILE_READ_ATTRIBUTES|SYNCHRONIZE,FILE_SHARE_READ,reader)||
     reader==journalA||reader==journalB||reader==journalFinal)return false;
  for(const auto&h:bridgeJournal)if(&h!=&reader&&h==reader)return false;
  for(const auto&h:afterJournal)if(&h!=&reader&&h==reader)return false;
  return snapshotFile(reader,bridgeFile)&&sameId(fileA.id,bridgeFile.id)&&
   readExact(reader,bridgeRaw)&&bridgeRaw==rawA&&
   snapshotFile(reader,bridgeFile)&&sameId(fileA.id,bridgeFile.id)&&
   activeExact()&&exactSaved()&&live();
 }
 // Only the named internal same-TU bridge may call these; fixed three
 // paired role sequence, no externally selectable role or generic accessor.
 // The bridge separately proves actual trusted role, child package and
 // prior normal child closure. These methods alone cannot issue a launch
 // or prove child retirement. Never call after on a live/uncertain child.
 bool recheckForBridge(size_t ordinal){
  if(!saved||busy||poisoned||state!=State::observed_unqualified||
     ordinal!=nextBridgeRole||ordinal!=completedBridgeRoles||ordinal>=bridgeJournal.size())return refuse();
  ++nextBridgeRole;busy=true;state=State::held_refusal;
  try{
   if(!recheckRoleJournal(bridgeJournal[ordinal]))return refuse();
   busy=false;state=State::observed_unqualified;return true;
  }catch(...){return refuse();}
 }
 bool recheckAfterBridge(size_t ordinal){
  if(!saved||busy||poisoned||state!=State::observed_unqualified||
     ordinal!=completedBridgeRoles||ordinal>=afterJournal.size()||nextBridgeRole!=ordinal+1||
     !valid(bridgeJournal[ordinal]))return refuse();
  busy=true;state=State::held_refusal;
  try{
   if(!recheckRoleJournal(afterJournal[ordinal]))return refuse();
   ++completedBridgeRoles;busy=false;state=State::observed_unqualified;return true;
  }catch(...){return refuse();}
 }
 // No public accessor, launch, release or writer/registry authority. Future actual
 // native issuer must retain every object, recheck all actual raw source/
 // active package data and journal/physical identities during fixed child
 // inheritance, provide separate normal closure and retirement proof.
};
}
