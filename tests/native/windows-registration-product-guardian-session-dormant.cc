// Dormant same-owner guardian handoff. No launcher, entrypoint, product
// import, external raw path/handle endpoint, registry call or retirement.
#include "windows-registration-product-root-bootstrap-dormant.cc"
#include "windows-registration-product-held-provider-dormant.cc"
#include "windows-registration-original-lock-decoder.h"
#include "../../native/windows-setup-registration/registration-binding-v1.h"
#include <vector>
namespace hub_product_guardian_dormant {
namespace boot=hub_product_root_bootstrap_dormant;
namespace held=hub_product_held_provider_dormant;
namespace fid=hub_intent_native_id_dormant;
namespace generation=diagnostic_hub::windows_registration;
namespace encoding_v1=generation::registration_binding_v1;
using View=std::wstring_view;
class TrustedWorkerGateway;
class Session;
struct Ancestor {
 HANDLE retained=nullptr;FILE_ID_INFO id{};std::wstring name;
};
class WorkerAdmission final {
 friend class TrustedWorkerGateway;friend class Session;
 friend class diagnostic_hub::windows_registration::GuardianTransportBridge;
 WorkerAdmission()=default;WorkerAdmission(const WorkerAdmission&)=delete;
 WorkerAdmission&operator=(const WorkerAdmission&)=delete;
 const boot::ReviewedRoot* root=nullptr;
 // Actual direct setup worker process held by independent pinned caller
 // admission, plus exact original issued root/token and worker identity
 // snapshots (not wire assertions). Native decode below is local-only.
 HANDLE worker=nullptr;DWORD workerPid=0;FILETIME birth{};
 std::wstring product,originalRoot,lockToken,workerImage;
 std::array<BYTE,16384> lock{};DWORD lockLength=0;
 std::vector<Ancestor> ancestors; // after actual profile, through selected parent
};
class PlanAdmission final {
 friend class TrustedWorkerGateway;friend class Session;
 friend class diagnostic_hub::windows_registration::GuardianTransportBridge;
 PlanAdmission()=default;PlanAdmission(const PlanAdmission&)=delete;
 PlanAdmission&operator=(const PlanAdmission&)=delete;
 const WorkerAdmission* owner=nullptr;
 held::IntentBinding binding{};
 std::array<BYTE,held::slot::MaxBytes> raw{};DWORD length=0;
};
// Deliberately undefined, no stubs or externally callable factory: exact
// original worker/caller/loaded-image/standard SID/selected root and ancestor
// custody; original issued root/token and lock raw association; actual lexical
// lock decode lives locally below, not in externally returned metadata.
// Original durable journal and intent generation evidence must be selected
// by the actual trusted original issuer with explicit new v1 binding. The
// same Session independently checks the structural projection below; neither
// that projection nor a caller boolean or mere postimage supplies authority.
class TrustedWorkerGateway {
 public:
 static bool recheckOriginalLockRaw(const WorkerAdmission&);
 static bool noUnresolvedJournal(const WorkerAdmission&);
 static bool recheckBoundIntent(const WorkerAdmission&,const PlanAdmission&);
};
bool sameTime(const FILETIME&a,const FILETIME&b){
 return a.dwHighDateTime==b.dwHighDateTime&&a.dwLowDateTime==b.dwLowDateTime;
}
bool uuid4(View v){
 if(v.size()!=36||v[14]!=L'4'||View(L"89ab").find(v[19])==View::npos)return false;
 for(size_t i=0;i<v.size();++i){
  if(i==8||i==13||i==18||i==23){if(v[i]!=L'-')return false;}
  else if(!((v[i]>=L'0'&&v[i]<=L'9')||(v[i]>=L'a'&&v[i]<=L'f')))return false;
 }
 return true;
}
enum class Stage { held_refusal,parent_held,lock_held,intent_held };
enum class Operation { none,parent,acquire,prepare,observe };
class Session final {
 friend class held::ProductRootAuthority;friend class held::ProductIntentAuthority;friend class boot::Bootstrap;
 friend class diagnostic_hub::windows_registration::GuardianTransportBridge;
 friend class diagnostic_hub::windows_registration::NativeDispatchFenceHolder;
 const WorkerAdmission& input;const boot::ReviewedRoot& reviewed;
 boot::Bootstrap bootstrap;
 held::AdmittedRoot root;
 held::AdmittedIntent plan;
 held::Lease lease;
 // OWNED references never close implicitly on uncertainty. Caller must
 // retain this entire session and source objects, including on exceptions.
 HANDLE nativeProfile=nullptr,pendingObserved=nullptr;
 std::array<HANDLE,64> chain{};
 std::vector<Ancestor> rows; // private immutable snapshot
 HANDLE worker=nullptr;DWORD pid=0;FILETIME born{};
 std::wstring originalRoot,lockToken,workerImage;
 const PlanAdmission* planInput=nullptr;
 // One local CNG structural derivation of the copied original raw plan.
 // Keep the exact ledger and result with this owner even on uncertainty.
 generation::GenerationDigestLedger bindingProjectionCrypto;
 std::optional<encoding_v1::StructuralBinding> bindingProjection;
 bool started=false,lockAttempted=false,planStarted=false,handedOff=false,active=false,failed=false,pendingChecked=false;
 Stage state=Stage::held_refusal;
 Operation operation=Operation::none;
 bool trustedActive=false;
 bool beforeTransportStarted=false,beforeTransportRefused=false;
 bool executionLive()const noexcept{
  return active&&!failed&&!trustedActive&&state==Stage::held_refusal&&operation!=Operation::none;
 }
 bool begin(Operation op,Stage expected){
  if(active||trustedActive||failed||operation!=Operation::none||state!=expected){refuse();return false;}
  active=true;operation=op;state=Stage::held_refusal;return true;
 }
 bool samePlanInput()const noexcept{
  return planInput&&planInput->owner==&input&&plan.root==&root&&
   plan.binding.encoding==held::IntentBindingEncoding::v1&&plan.binding==planInput->binding&&
   plan.length>0&&plan.length<=plan.bytes.size()&&plan.length==planInput->length&&
   std::memcmp(plan.bytes.data(),planInput->raw.data(),plan.length)==0;
 }
 // Compare the canonical account text against the actual already retained
 // bootstrap binary SID. The original rootCheck verifies the same selected
 // profile/token SID and no impersonation; this is only a byte correlation.
 bool selectedAccountExact(View account)const{
  if(!generation::generation_account(account))return false;
  const auto& sid=bootstrap.selectedSid;
  constexpr std::array<BYTE,8> header{1,5,0,0,0,0,0,5};
  constexpr std::size_t sidBytes=header.size()+5*4;
  static_assert(SECURITY_MAX_SID_SIZE>=sidBytes);
  if(bootstrap.selectedSidLength!=sidBytes||std::memcmp(sid.data(),header.data(),header.size())!=0)return false;
  const auto sub=[&](std::size_t n){
   std::uint32_t value=0;
   for(unsigned b=0;b<4;++b)value|=static_cast<std::uint32_t>(sid[header.size()+n*4+b])<<(8U*b);
   return value;
  };
  if(sub(0)!=21)return false;
  constexpr View prefix=L"S-1-5-21-";
  std::size_t at=prefix.size();
  for(std::size_t n=1;n<=4;++n){
   std::uint64_t value=0;
   while(at<account.size()&&account[at]!=L'-'){
    value=value*10+static_cast<unsigned>(account[at]-L'0');++at;
   }
   if(value!=sub(n))return false;
   if(n<4){if(at>=account.size()||account[at]!=L'-')return false;++at;}
  }
  return at==account.size();
 }
 bool bindingProjectionExact()const noexcept{
  if(!samePlanInput()||!bindingProjection||!bindingProjectionCrypto.used||
     !bindingProjectionCrypto.closed||bindingProjectionCrypto.uncertain||
     bindingProjectionCrypto.algorithm||bindingProjectionCrypto.hash)return false;
  const auto& actual=plan.binding;
  const auto& expected=*bindingProjection;
  return actual.installation==expected.installation&&actual.transaction==expected.transaction&&
     actual.operation==expected.operation&&actual.scopeDigest==expected.scopeDigest&&
     actual.canonicalDigest==expected.canonicalDigest;
 }
 bool projectBindingOnce(){
  if(!executionLive()||operation!=Operation::prepare||!samePlanInput()||bindingProjection||
     bindingProjectionCrypto.used||bindingProjectionCrypto.closed||bindingProjectionCrypto.uncertain||
     bindingProjectionCrypto.algorithm||bindingProjectionCrypto.hash)return false;
  const std::string_view actual(reinterpret_cast<const char*>(plan.bytes.data()),plan.length);
  const auto decoded=generation::decode_held_generation_intent(actual);
  if(!decoded||decoded->public_plan.root!=originalRoot||!selectedAccountExact(decoded->account)||
     !executionLive()||!samePlanInput())return false;
  // No authority from structural success. Actual same-root/worker/token
  // proof, exact issued raw plan and subsequent held-slot readback remain.
  return encoding_v1::project_structural_binding_once(actual,bindingProjectionCrypto,bindingProjection)==
     generation::GenerationByteCheck::checked&&executionLive()&&bindingProjectionExact();
 }
 bool exactPhaseInput()const{
  return exactRootInput()&&bootstrap.contextMatches()&&
   ((operation!=Operation::prepare&&operation!=Operation::observe)||samePlanInput())&&
   (operation!=Operation::observe||bindingProjectionExact());
 }
 bool publish(Operation expected,Stage next){
  if(!executionLive()||operation!=expected||!exactPhaseInput()||
     (next==Stage::parent_held&&bootstrap.state!=boot::Outcome::parent_held)||
     (next==Stage::lock_held&&(bootstrap.state!=boot::Outcome::sibling_held||lease.state!=held::Phase::lock_held))||
     (next==Stage::intent_held&&(bootstrap.state!=boot::Outcome::sibling_held||
       lease.state!=held::Phase::intent_held||!bindingProjectionExact()))){refuse();return false;}
  active=false;operation=Operation::none;state=next;return true;
 }
 // Exact original authority calls may eventually execute external code.
 // Any reentry while this boundary is active poisons the complete session;
 // a returned true cannot restore a refused operation or publish a result.
 template<class F> bool trusted(F call){
  if(!executionLive()||!exactPhaseInput()){refuse();return false;}
  const Operation expected=operation;
  trustedActive=true;bool okay=false;
  try{okay=call();}catch(...){okay=false;}
  trustedActive=false;
  if(!okay||!executionLive()||operation!=expected||!exactPhaseInput()){refuse();return false;}
  return true;
 }
 bool setupAuthority(const boot::Bootstrap&b){
  if(&b!=&bootstrap||b.guardian!=this||&b.root!=&reviewed||!b.contextMatches()){
   refuse();return false;
  }
  return trusted([&](){return boot::TrustedSetupAdmission::recheck(reviewed);});
 }
 bool exactRootInput()const{
  if(input.root!=&reviewed||input.worker!=worker||input.workerPid!=pid||
    !sameTime(input.birth,born)||input.product!=L"dev.diagnostichub.desktop"||
    input.originalRoot!=originalRoot||input.lockToken!=lockToken||input.workerImage!=workerImage||
    input.lockLength!=root.lockSize||!root.lockSize||root.lockSize>root.lockBytes.size()||
    std::memcmp(input.lock.data(),root.lockBytes.data(),root.lockSize)!=0||
    rows.size()!=input.ancestors.size())return false;
  for(size_t i=0;i<rows.size();++i){
   if(rows[i].retained!=input.ancestors[i].retained||rows[i].name!=input.ancestors[i].name||
      !boot::equalId(rows[i].id,input.ancestors[i].id))return false;
  }
  return true;
 }
 struct ActualWorker {
  DWORD pid=0;std::uint64_t birth=0;std::wstring image;
 };
 bool observeWorker(ActualWorker&out)const{
  if(!executionLive()||!boot::valid(worker)||!pid||!bootstrap.noImpersonation())return false;
  const DWORD observedPid=GetProcessId(worker);
  if(observedPid!=pid||WaitForSingleObject(worker,0)!=WAIT_TIMEOUT)return false;
  FILETIME start{},exit{},kernel{},user{};
  std::array<wchar_t,32768> image{};DWORD n=static_cast<DWORD>(image.size());
  if(!GetProcessTimes(worker,&start,&exit,&kernel,&user)||!sameTime(start,born)||
     !QueryFullProcessImageNameW(worker,0,image.data(),&n)||!n||n>=image.size()||image[n]||
     View(image.data(),n).find(L'\0')!=View::npos||View(image.data(),n)!=workerImage||
     WaitForSingleObject(worker,0)!=WAIT_TIMEOUT||!bootstrap.noImpersonation())return false;
  out.pid=observedPid;out.birth=(static_cast<std::uint64_t>(start.dwHighDateTime)<<32)|start.dwLowDateTime;
  out.image.assign(image.data(),n);
  return out.birth!=0&&executionLive();
 }
 bool exactOriginalLock()const{
  ActualWorker actual{};
  if(!executionLive()||!exactRootInput()||!observeWorker(actual))return false;
  const std::string_view raw(reinterpret_cast<const char*>(root.lockBytes.data()),root.lockSize);
  // The parsed object comes only from this exact local retained raw view.
  // No externally supplied decoded object, timestamp or HWND capability.
  const auto decoded=hub_original_setup_lock::decodeExactOriginalLock(raw);
  return decoded&&hub_original_setup_lock::matchesIndependentOriginalLock(
   *decoded,raw,originalRoot,lockToken,static_cast<std::uint32_t>(actual.pid),actual.image,actual.birth)&&
   exactRootInput()&&executionLive()&&bootstrap.noImpersonation();
 }
 bool lockSource(){
  // The remaining trusted original worker gateway validates independently
  // issued original root/token, actual direct loaded caller, SID and ancestor
  // authority. It is not replaced by a successful raw lexical decoder.
  return executionLive()&&exactRootInput()&&uuid4(lockToken)&&exactOriginalLock()&&
   trusted([&](){return TrustedWorkerGateway::recheckOriginalLockRaw(input);})&&
   executionLive()&&exactRootInput()&&exactOriginalLock();
 }
 bool snapshot(){
  if(input.root!=&reviewed||!input.lockLength||input.lockLength>input.lock.size()||
     input.ancestors.size()>chain.size()||input.originalRoot.empty()||input.originalRoot.size()>240||
     input.workerImage.empty()||input.workerImage.size()>32767||!uuid4(input.lockToken)||
     input.product!=L"dev.diagnostichub.desktop")return false;
  for(const auto&row:input.ancestors)
   if(!boot::valid(row.retained)||row.name.empty()||row.name.size()>32767)return false;
  worker=input.worker;pid=input.workerPid;born=input.birth;originalRoot=input.originalRoot;
  lockToken=input.lockToken;workerImage=input.workerImage;rows=input.ancestors;
  root.lockSize=input.lockLength;std::memcpy(root.lockBytes.data(),input.lock.data(),root.lockSize);
  return exactRootInput();
 }
 bool observe(HANDLE h,View name,const FILE_ID_INFO&id,fid::Observation&v)const{
  return bootstrap.directory(h,name,id,v);
 }
 bool currentParent(){
  return executionLive()&&(operation==Operation::parent||operation==Operation::acquire)&&
   bootstrap.state==boot::Outcome::parent_held&&bootstrap.parentStable()&&
   lockSource()&&executionLive()&&bootstrap.state==boot::Outcome::parent_held&&bootstrap.noImpersonation();
 }
 // Reopen only exact actual profile, from documented same held legacy ID.
 // Independent full physical ID and profile path already admitted. No
 // externally selected target, no generic native path API.
 bool reopenProfile(){
  fid::Observation a{},b{},again{};size_t prefix=0;
  if(nativeProfile||!currentParent()||
     !observe(bootstrap.selectedProfile,bootstrap.profileGuid,bootstrap.selectedProfileId,a)||
     !boot::ordinaryScope(a,bootstrap.profileGuid,prefix))return false;
  const ULONGLONG ref=(static_cast<ULONGLONG>(a.legacy.nFileIndexHigh)<<32)|a.legacy.nFileIndexLow;
  std::array<wchar_t,64> binary{};const size_t chars=prefix+1+sizeof(ref)/sizeof(wchar_t);
  if(chars>binary.size())return false;
  std::memcpy(binary.data(),a.native.data(),(prefix+1)*sizeof(wchar_t));
  std::memcpy(binary.data()+prefix+1,&ref,sizeof(ref));
  UNICODE_STRING name{};name.Buffer=binary.data();
  name.Length=static_cast<USHORT>(chars*sizeof(wchar_t));name.MaximumLength=name.Length;
  OBJECT_ATTRIBUTES attrs{};attrs.Length=sizeof(attrs);attrs.ObjectName=&name;IO_STATUS_BLOCK io{};
  constexpr ACCESS_MASK access=FILE_LIST_DIRECTORY|FILE_TRAVERSE|FILE_READ_ATTRIBUTES|READ_CONTROL|SYNCHRONIZE;
  if(!executionLive()||!bootstrap.noImpersonation())return false;
  const NTSTATUS s=NtCreateFile(&nativeProfile,access,&attrs,&io,nullptr,FILE_ATTRIBUTE_NORMAL,
   FILE_SHARE_READ,fid::OpenExisting,fid::Directory|fid::SyncNonAlert|fid::ById,nullptr,0);
  return s==0&&io.Status==0&&io.Information==fid::Opened&&boot::valid(nativeProfile)&&
   nativeProfile!=bootstrap.selectedProfile&&nativeProfile!=bootstrap.profileNamed&&
   nativeProfile!=bootstrap.parentNative&&nativeProfile!=bootstrap.selectedParent&&
   observe(nativeProfile,bootstrap.profileGuid,bootstrap.selectedProfileId,b)&&
   observe(bootstrap.selectedProfile,bootstrap.profileGuid,bootstrap.selectedProfileId,again)&&
   boot::sameView(a,b)&&boot::sameView(a,again)&&currentParent();
 }
 bool chainPrefix(size_t count)const{
  if(count>rows.size()||!bootstrap.noImpersonation())return false;
  fid::Observation prior{},profile{};
  if(!observe(nativeProfile,bootstrap.profileGuid,bootstrap.selectedProfileId,prior)||
     !observe(bootstrap.selectedProfile,bootstrap.profileGuid,bootstrap.selectedProfileId,profile)||
     !boot::sameView(prior,profile))return false;
  View last=bootstrap.profileGuid;
  for(size_t i=0;i<count;++i){
   const auto&row=rows[i];fid::Observation a{},b{};
   const std::wstring head=std::wstring(last)+L"\\";
   if(row.name.rfind(head,0)!=0||!fid::component(View(row.name).substr(head.size()))||
      !observe(row.retained,row.name,row.id,a)||!observe(chain[i],row.name,row.id,b)||
      !boot::sameView(a,b)||chain[i]==row.retained||boot::equalId(a.id,prior.id)||
      a.id.VolumeSerialNumber!=profile.id.VolumeSerialNumber||boot::equalId(a.id,profile.id))return false;
   for(size_t j=0;j<i;++j)
    if(chain[i]==chain[j]||boot::equalId(a.id,rows[j].id))return false;
   prior=a;last=row.name;
  }
  return bootstrap.noImpersonation();
 }
 bool openNext(size_t i){
  if(i>=rows.size()||chain[i]||!currentParent()||!chainPrefix(i))return false;
  const View previous=i?View(rows[i-1].name):View(bootstrap.profileGuid);
  const std::wstring head=std::wstring(previous)+L"\\";
  const auto&row=rows[i];
  if(row.name.rfind(head,0)!=0)return false;
  const View component=View(row.name).substr(head.size());
  if(!fid::component(component))return false;
  // Type-neutral nofollow OPEN, then inspect ordinary directory through
  // returned handle. Neither DIRECTORY_FILE nor NON_DIRECTORY_FILE is set.
  // No create/overwrite/write/delete, no unsupported OBJ or flags/fallback.
  UNICODE_STRING name{};name.Buffer=const_cast<PWSTR>(component.data());
  name.Length=static_cast<USHORT>(component.size()*sizeof(wchar_t));name.MaximumLength=name.Length;
  OBJECT_ATTRIBUTES attrs{};attrs.Length=sizeof(attrs);attrs.ObjectName=&name;
  attrs.RootDirectory=i?chain[i-1]:nativeProfile;IO_STATUS_BLOCK io{};
  constexpr ACCESS_MASK access=FILE_LIST_DIRECTORY|FILE_TRAVERSE|FILE_READ_ATTRIBUTES|READ_CONTROL|SYNCHRONIZE;
  if(!executionLive()||!bootstrap.noImpersonation())return false;
  const NTSTATUS s=NtCreateFile(&chain[i],access,&attrs,&io,nullptr,FILE_ATTRIBUTE_NORMAL,
   FILE_SHARE_READ,fid::OpenExisting,fid::SyncNonAlert|0x00200000,nullptr,0);
  return s==0&&io.Status==0&&io.Information==fid::Opened&&boot::valid(chain[i])&&
   chainPrefix(i+1)&&currentParent();
 }
 bool chainExact()const{
  if(!chainPrefix(rows.size()))return false;
  const HANDLE end=rows.empty()?nativeProfile:chain[rows.size()-1];
  const View endName=rows.empty()?View(bootstrap.profileGuid):View(rows.back().name);
  const FILE_ID_INFO&id=rows.empty()?bootstrap.selectedProfileId:rows.back().id;
  fid::Observation a{},b{};
  return endName==bootstrap.parentGuid&&boot::equalId(id,bootstrap.selectedParentId)&&
   observe(end,bootstrap.parentGuid,bootstrap.selectedParentId,a)&&
   observe(bootstrap.parentNative,bootstrap.parentGuid,bootstrap.selectedParentId,b)&&
   boot::sameView(a,b)&&bootstrap.noImpersonation();
 }
 bool rootCheck(const held::AdmittedRoot&a){
  if(!executionLive()){refuse();return false;}
  return handedOff&&(operation==Operation::acquire||operation==Operation::prepare||operation==Operation::observe)&&
   &a==&root&&a.guardian==this&&a.parent==bootstrap.parentNative&&a.maintenance==bootstrap.sibling&&
   boot::equalId(a.parentId,bootstrap.selectedParentId)&&boot::equalId(a.maintenanceId,bootstrap.actualSiblingId)&&
   a.parentName==bootstrap.parentGuid&&a.maintenanceName==bootstrap.siblingName()&&
   lockSource()&&bootstrap.stillHeldForGuardian()&&chainExact()&&lockSource()&&executionLive();
 }
 bool lockOwner(const held::AdmittedRoot&a,HANDLE h){
  return rootCheck(a)&&bootstrap.exactNewOwner(h)&&rootCheck(a);
 }
 bool noPending(const held::AdmittedRoot&a,HANDLE lockReader){
  if(!executionLive()||pendingChecked){refuse();return false;}
  pendingChecked=true;
  if(!rootCheck(a)||lockReader!=lease.reader||pendingObserved){refuse();return false;}
  // Independent read-only relative nofollow exact slot absence, not
  // proof of journal/registry outcome. No error other than exact missing
  // name is absence. Any returned handle remains held.
  constexpr wchar_t leaf[]=L"registration-intent.json";
  UNICODE_STRING name{};name.Buffer=const_cast<PWSTR>(leaf);
  name.Length=static_cast<USHORT>(sizeof(leaf)-sizeof(wchar_t));name.MaximumLength=name.Length;
  OBJECT_ATTRIBUTES attrs{};attrs.Length=sizeof(attrs);attrs.ObjectName=&name;attrs.RootDirectory=a.maintenance;
  IO_STATUS_BLOCK io{};
  if(!executionLive()||!bootstrap.noImpersonation())return false;
  const NTSTATUS s=NtCreateFile(&pendingObserved,FILE_READ_ATTRIBUTES|SYNCHRONIZE,&attrs,&io,
   nullptr,FILE_ATTRIBUTE_NORMAL,FILE_SHARE_READ|FILE_SHARE_WRITE,fid::OpenExisting,
   fid::SyncNonAlert|0x00200000,nullptr,0);
  if(s!=static_cast<NTSTATUS>(0xC0000034UL)||pendingObserved)return false; // STATUS_OBJECT_NAME_NOT_FOUND
  return rootCheck(a)&&trusted([&](){return TrustedWorkerGateway::noUnresolvedJournal(input);})&&rootCheck(a)&&executionLive();
 }
 bool intentCheck(const held::AdmittedRoot&a,const held::AdmittedIntent&v){
  return rootCheck(a)&&&v==&plan&&v.root==&root&&planInput&&
   planInput->owner==&input&&v.binding==planInput->binding&&v.length==planInput->length&&
   v.length>0&&v.length<=v.bytes.size()&&std::memcmp(v.bytes.data(),planInput->raw.data(),v.length)==0&&
   bindingProjectionExact()&&trusted([&](){return TrustedWorkerGateway::recheckBoundIntent(input,*planInput);})&&
   rootCheck(a)&&executionLive()&&planInput->owner==&input&&v.binding==planInput->binding&&
   v.length==planInput->length&&std::memcmp(v.bytes.data(),planInput->raw.data(),v.length)==0&&bindingProjectionExact();
 }
 Stage refuse(){active=false;failed=true;operation=Operation::none;state=Stage::held_refusal;return state;}
 public:
 Session(const WorkerAdmission&i,const boot::ReviewedRoot&r):input(i),reviewed(r),bootstrap(r),lease(root){bootstrap.guardian=this;}
 Session(const Session&)=delete;Session&operator=(const Session&)=delete;
 // First distinct future actual product-context proof: read-only native
 // profile/parent/ancestor acquisition. No sibling, lock or intent create.
 Stage prepareParent(){
  if(started||!begin(Operation::parent,Stage::held_refusal))return refuse();
  started=true;
  try{
   if(!snapshot()||bootstrap.acquireParent()!=boot::Outcome::parent_held||
      !lockSource()||!reopenProfile())return refuse();
   for(size_t i=0;i<rows.size();++i)if(!openNext(i))return refuse();
   if(!chainExact()||!currentParent())return refuse();
   if(!publish(Operation::parent,Stage::parent_held))return refuse();
   return state;
  }catch(...){return refuse();}
 }
 Stage acquire(){
  if(lockAttempted||!begin(Operation::acquire,Stage::parent_held))return refuse();
  lockAttempted=true;
  try{
   if(!chainExact()||!currentParent()||
      bootstrap.acquireSelectedSibling()!=boot::Outcome::sibling_held||
      !bootstrap.stillHeldForGuardian()||!chainExact()||!lockSource())return refuse();
   // Same owner, same physical object, private handoff; no new root lookup,
   // no adoption of closed lock and no raw handle export.
   root.guardian=this;root.parent=bootstrap.parentNative;root.maintenance=bootstrap.sibling;
   root.parentId=bootstrap.selectedParentId;root.maintenanceId=bootstrap.actualSiblingId;
   root.parentName=bootstrap.parentGuid;root.maintenanceName=bootstrap.siblingName();
   handedOff=true;
   if(!rootCheck(root)||lease.acquire()!=held::Phase::lock_held||!rootCheck(root))return refuse();
   if(!publish(Operation::acquire,Stage::lock_held))return refuse();
   return state;
  }catch(...){return refuse();}
 }
 Stage prepare(const PlanAdmission&p){
  if(planStarted||!begin(Operation::prepare,Stage::lock_held))return refuse();
  planStarted=true;
  try{
   if(p.owner!=&input||p.binding.encoding!=held::IntentBindingEncoding::v1||
      !p.length||p.length>p.raw.size())return refuse();
   planInput=&p;plan.root=&root;plan.binding=p.binding;plan.length=p.length;
   std::memcpy(plan.bytes.data(),p.raw.data(),plan.length);
   // Exact original root/worker and actual supplied v1 fields must match a
   // local canonical projection before any registration-intent slot write.
   if(!rootCheck(root)||!projectBindingOnce()||!intentCheck(root,plan)||
      lease.prepare(plan)!=held::Phase::intent_held||!intentCheck(root,plan))return refuse();
   if(!publish(Operation::prepare,Stage::intent_held))return refuse();
   return state;
  }catch(...){return refuse();}
 }
 bool stillHeld(){
  if(!begin(Operation::observe,Stage::intent_held)){refuse();return false;}
  try{
   if(!intentCheck(root,plan)||!lease.stillHeld(plan)||!intentCheck(root,plan)){refuse();return false;}
   if(!publish(Operation::observe,Stage::intent_held)){refuse();return false;}
   return true;
  }catch(...){refuse();return false;}
 }
 // No release, transaction, launch or witness authority here.
};
}
namespace hub_product_root_bootstrap_dormant {
bool Bootstrap::guardianLive()const{
 if(!guardian)return false;
 if(!guardian->executionLive()){guardian->refuse();return false;}
 return true;
}
bool Bootstrap::trustedRecheck()const{
 return guardian&&guardian->setupAuthority(*this);
}
void Bootstrap::poisonGuardian()const{
 if(guardian)guardian->refuse();
}
}
namespace hub_product_held_provider_dormant {
bool ProductRootAuthority::liveSession(const AdmittedRoot&a){
 if(!a.guardian)return false;
 if(&a!=&a.guardian->root||!a.guardian->executionLive()){a.guardian->refuse();return false;}
 return true;
}
void ProductRootAuthority::poisonSession(const AdmittedRoot&a){
 if(a.guardian)a.guardian->refuse();
}
bool ProductRootAuthority::recheckHeldRoot(const AdmittedRoot&a){
 return a.guardian&&a.guardian->rootCheck(a);
}
bool ProductRootAuthority::lockOwnerMatches(const AdmittedRoot&a,HANDLE h){
 return a.guardian&&a.guardian->lockOwner(a,h);
}
bool ProductRootAuthority::noPendingIntentUnderNewLock(const AdmittedRoot&a,HANDLE h){
 return a.guardian&&a.guardian->noPending(a,h);
}
bool ProductIntentAuthority::recheckExactIntent(const AdmittedRoot&a,const AdmittedIntent&v){
 return a.guardian&&a.guardian->intentCheck(a,v);
}
}
