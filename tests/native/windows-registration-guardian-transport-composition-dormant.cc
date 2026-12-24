// Dormant actual native same-owner first-before transport preparation.
// Exact composed source only. No main, exported endpoint, product/JS
// registration, native launch, registry operation, fixture or effect.
// The real original worker/package/root issuer and actual receipt/role
// dispatcher remain undefined. Actual Session::stillHeld is mandatory.
#include "windows-registration-product-guardian-session-dormant.cc"
#include "windows-registration-original-active-native-dormant.cc"
#include "../../native/windows-setup-registration/guardian-child-transport-core.cc"
#include "../../native/windows-setup-registration/guardian-child-ingress-core.cc"

namespace diagnostic_hub::windows_registration {
namespace original=hub_product_guardian_dormant;
namespace source_evidence=hub_original_active_source_dormant;
namespace child_data=guardian_child_ingress;
namespace package_data=guardian_package_selection;
namespace original_journal=guardian_original_fresh_journal;
class FutureOriginalGuardianRoleIssuer; // no implementation, no path/handle endpoint.

class GuardianTransportBridge final {
 friend class FutureOriginalGuardianRoleIssuer;
 enum class State { untouched,retained_unknown,prepared_before_unqualified };
 enum class SourceDir:std::size_t { resources,setup_native,count };
 enum class NativeImage:std::size_t { guardian,writer,witness,count };
 enum class SourceLeaf { resources,setup_native,guardian,writer,witness };
 static constexpr std::array<std::wstring_view,2> dirs_{L"resources",L"setup-native"};
 static constexpr std::array<std::wstring_view,3> images_{L"DiagnosticHub-RegistrationGuardian.exe",
    L"DiagnosticHub-RegistrationWriter.exe",L"DiagnosticHub-RegistrationWitness.exe"};
 static constexpr std::size_t kOrdinalBefore=0;
 original::Session& session_;
 source_evidence::Evidence& evidence_;
 State state_=State::untouched;
 bool poisoned_=false;
 ULONGLONG outer_deadline_=0;
 child_data::PackageDirectoryPin source_,active_;
 std::wstring maintenance_name_;
 child_data::FreshPackageRead package_;
 std::array<child_data::PackageDirectoryPin,dirs_.size()> package_dirs_{};
 std::array<child_data::ImageRead,images_.size()> pinned_images_{};
 std::array<child_data::ImagePin,images_.size()> image_pins_{};
 HANDLE self_token_=nullptr,worker_token_=nullptr,unexpected_thread_token_=nullptr;
 DWORD calling_thread_=0;
 child_data::TokenIdentity identity_{};
 std::optional<GenerationIntentProjection> intent_;
 std::optional<original_journal::CorrelatedFresh> journal_;
 std::string bound_intent_raw_;
 source_evidence::JournalExpectation bound_original_{};
 GenerationDigestLedger projection_crypto_;
 std::array<unsigned char,32> body_sha256_{},challenge_{};
 std::unique_ptr<AdmittedChildLaunch> before_;
 // actual role execution, typed reply, fence, later roles and terminal
 // retirement not implemented. This bridge owns no action endpoint.
 explicit GuardianTransportBridge(original::Session& session,source_evidence::Evidence& evidence)
   :session_(session),evidence_(evidence){}
 GuardianTransportBridge(const GuardianTransportBridge&)=delete;
 GuardianTransportBridge&operator=(const GuardianTransportBridge&)=delete;
 bool refuse(){poisoned_=true;state_=State::retained_unknown;return false;}
 // Reentry poisons this complete retained bridge; a later successful
 // callback cannot publish an unqualified prepared permit after refusal.
 bool clock_live()const{return !poisoned_&&state_==State::retained_unknown&&before_deadline(outer_deadline_);}
 bool original_refs_exact()const{
  const auto& e=evidence_;const auto& s=session_;
  return clock_live()&&e.state==source_evidence::State::observed_unqualified&&
    e.owner==&s&&e.worker==&s.input&&e.input.originalOwner==&s&&e.input.originalWorker==&s.input&&
    e.deadline==outer_deadline_&&s.state==original::Stage::intent_held&&s.root.guardian==&s&&
    s.planInput&&s.planInput->owner==&s.input&&s.plan.root==&s.root&&s.lease.preparedPlan==&s.plan&&
    s.lease.samePreparedSlot(s.plan)&&s.root.parent==e.parent.handle&&s.root.maintenance==e.maintenance.handle&&
    same_file(s.root.parentId,e.parent.id)&&same_file(s.root.maintenanceId,e.maintenance.id)&&
    s.root.parentName==e.parent.names.guid&&s.root.maintenanceName==e.maintenance.names.guid&&
    e.expected.length&&e.expected.length<=e.rawA.size()&&e.expected.rawSha==e.actualRawSha&&
    std::memcmp(e.expected.raw.data(),e.rawA.data(),e.expected.length)==0&&
    e.expected.transaction==e.transaction&&e.expected.installation==e.installation&&
    e.expected.sourceDescriptorBytes&&e.expected.sourceDescriptorBytes<=kDescriptorMax&&
    e.expected.activatedAt&&e.expected.activatedAt<=kActivationMax;
 }
 bool same_owner_held(){
  // Always use Session's exact existing real authority/phase boundary,
  // never call internal rootCheck/intent methods to bypass the owner.
  return original_refs_exact()&&session_.stillHeld()&&original_refs_exact();
 }
 bool original_handle(HANDLE h)const{
  if(!h)return false;
  const auto& s=session_;const auto& e=evidence_;
  // Expected alias references below are original same-owner data, not a
  // new handle. Every newly acquired package/token handle is compared to
  // all actual relevant original current Session/Evidence references.
  if(h==s.worker||h==s.input.worker||h==s.nativeProfile||h==s.pendingObserved||
     h==s.root.parent||h==s.root.maintenance||h==s.lease.native.reopened||
     h==s.lease.writer||h==s.lease.reader||h==s.lease.anchors.directory||h==s.lease.anchors.lock||
     h==s.lease.intent.writer||h==s.lease.intent.reader||
     h==e.source.handle||h==e.parent.handle||h==e.maintenance.handle||h==e.originalStage.handle||
     h==e.stage||h==e.active||h==e.journalA||h==e.journalB||h==e.journalFinal||h==e.impersonating)return true;
  for(const auto x:s.chain)if(h==x)return true;
  for(const auto x:e.bridgeJournal)if(h==x)return true;
  for(const auto x:e.afterJournal)if(h==x)return true;
  for(const auto& a:s.rows)if(h==a.retained)return true;
  return false;
 }
 bool new_distinct()const{
  std::array<HANDLE,24> owned{};std::size_t n=0;
  const auto add=[&](HANDLE h){
   if(!h)return true;
   if(!valid(h)||n==owned.size()||original_handle(h))return false;
   for(std::size_t i=0;i<n;++i)if(h==owned[i])return false;
   owned[n++]=h;return true;
  };
  if(!add(self_token_)||!add(worker_token_)||!add(unexpected_thread_token_))return false;
  for(const auto& f:package_.files)if(!add(f.first)||!add(f.second))return false;
  for(const auto& d:package_dirs_)if(!add(d.borrowed))return false;
  for(const auto& f:pinned_images_)if(!add(f.file))return false;
  return clock_live();
 }
 bool actual_directory_dos(HANDLE h,const FILE_ID_INFO& id,std::wstring& result){
  if(!clock_live()||!exact_file(h,id,true)||!result.empty())return false;
  std::array<wchar_t,32768> path{};
  const DWORD n=GetFinalPathNameByHandleW(h,path.data(),static_cast<DWORD>(path.size()),
      FILE_NAME_NORMALIZED|VOLUME_NAME_DOS);
  if(!n||n>=path.size()||n<5||!clock_live())return false;
  const std::wstring_view full(path.data(),n);
  if(full.substr(0,4)!=L"\\\\?\\"||!plain_absolute(full.substr(4)))return false;
  result.assign(full.substr(4));child_data::Observation observed{};
  return child_data::observe_file(h,id,true,result,0,observed,outer_deadline_)&&clock_live();
 }
 bool original_dos_names(){
  if(!same_owner_held())return false;
  source_.borrowed=evidence_.source.handle;source_.identity=evidence_.source.id;
  active_.borrowed=evidence_.active;active_.identity=evidence_.activeNow.id;
  if(!actual_directory_dos(source_.borrowed,source_.identity,source_.name)||
     !actual_directory_dos(active_.borrowed,active_.identity,active_.name)||
     !actual_directory_dos(session_.lease.anchors.directory,session_.root.maintenanceId,maintenance_name_)||
     !same_text(active_.name,session_.originalRoot)||
     !same_text(session_.workerImage,source_.name+L"\\Diagnostic Hub.exe")||
     !child_data::maintenance_matches_parent(active_.name,maintenance_name_)||
     !same_owner_held())return false;
  return clock_live();
 }
 bool no_impersonation(){
  if(!clock_live()||!calling_thread_||calling_thread_!=GetCurrentThreadId()||unexpected_thread_token_)return false;
  if(OpenThreadToken(GetCurrentThread(),TOKEN_QUERY,TRUE,&unexpected_thread_token_))return false;
  return !unexpected_thread_token_&&GetLastError()==ERROR_NO_TOKEN&&clock_live();
 }
 bool get_identity(){
  if(self_token_||worker_token_||!no_impersonation()||!same_owner_held())return false;
  const BOOL self=OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&self_token_);
  // Record each actual token in this same retained ledger before any
  // validation/reading. The worker handle is the original trusted Session's
  // actual retained process, never an independently selected PID.
  if(!self||!new_distinct()||!child_data::standard_token(self_token_,identity_))return false;
  const BOOL worker=OpenProcessToken(session_.worker,TOKEN_QUERY,&worker_token_);
  return worker&&new_distinct()&&recheck_identity()&&same_owner_held();
 }
 bool recheck_identity(){
  child_data::TokenIdentity now{},original_now{};
  return no_impersonation()&&child_data::standard_token(self_token_,now)&&
    child_data::standard_token(worker_token_,original_now)&&
    child_data::same_token_identity(identity_,now)&&child_data::same_token_identity(identity_,original_now)&&
    identity_.sid_size&&identity_.session&&no_impersonation();
 }
 bool to_digest(std::wstring_view hex,std::array<unsigned char,32>& out)const{
  if(!generation_digest(hex))return false;
  const auto digit=[](wchar_t c){return static_cast<unsigned char>(c<=L'9'?c-L'0':c-L'a'+10);};
  for(std::size_t i=0;i<out.size();++i)out[i]=static_cast<unsigned char>((digit(hex[2*i])<<4)|digit(hex[2*i+1]));
  return nonzero(out.data(),out.size());
 }
 bool derive_journal(){
  if(!same_owner_held()||!recheck_identity()||intent_||journal_)return false;
  const auto& expected=evidence_.expected;
  const auto account=child_data::selected_account(identity_);
  if(!generation_account(account)||!session_.plan.length||session_.plan.length>session_.plan.bytes.size())return false;
  const std::string_view intent_raw(reinterpret_cast<const char*>(session_.plan.bytes.data()),session_.plan.length);
  intent_=decode_held_generation_intent(intent_raw);
  if(!intent_||!clock_live())return false;
  original_journal::ExpectedFresh selected{account,session_.originalRoot,expected.transaction,expected.installation,
      child_data::hex_digest(expected.candidateDigest),expected.version,
      child_data::hex_digest(expected.rawSha),expected.activatedAt};
  const std::string_view actual_raw(reinterpret_cast<const char*>(evidence_.rawA.data()),expected.length);
  auto actual=original_journal::decode_observed_original(actual_raw);
  if(!actual||!clock_live())return false;
  JournalSelectionV1 projection{1,account,actual->installation,actual->transaction,actual->root,
      RegistrationJournalKind::install,RegistrationJournalDirection::forward,
      actual->candidate_digest,actual->candidate_version,std::nullopt,std::nullopt};
  const auto exact=generation_decode_detail::exact_journal_selection_bytes(projection);
  if(!exact||!clock_live())return false;
  journal_=original_journal::correlate_first_forward(actual_raw,child_data::hex_digest(evidence_.actualRawSha),
      selected,*exact,*intent_);
  // This actual native derivation reuses exact original worker expected
  // digest/activation/context and actual retained journal bytes, not a
  // canonical projection supplied through a public request or frame.
  if(!journal_||!same_owner_held())return false;
  bound_intent_raw_.assign(intent_raw);bound_original_=expected;
  return derived_still_exact();
 }
 bool derived_still_exact(){
  if(!journal_||!intent_||!same_owner_held()||bound_intent_raw_.empty()||
     !session_.plan.length||session_.plan.length>session_.plan.bytes.size())return false;
  const auto& current=evidence_.expected;
  const std::string_view actual_intent(reinterpret_cast<const char*>(session_.plan.bytes.data()),session_.plan.length);
  if(actual_intent!=bound_intent_raw_||current.length!=bound_original_.length||
     current.rawSha!=bound_original_.rawSha||current.candidateDigest!=bound_original_.candidateDigest||
     current.sourceDescriptorSha!=bound_original_.sourceDescriptorSha||
     current.sourceDescriptorBytes!=bound_original_.sourceDescriptorBytes||
     current.activatedAt!=bound_original_.activatedAt||current.transaction!=bound_original_.transaction||
     current.installation!=bound_original_.installation||current.version!=bound_original_.version||
     current.sourceCommit!=bound_original_.sourceCommit||current.raw!=bound_original_.raw||
     !clock_live())return false;
  if(!package_.correlated)return true; // only at initial actual derivation, before package reads.
  const auto& p=*package_.correlated;
  return p.descriptor_sha256==child_data::hex_digest(current.sourceDescriptorSha)&&
    p.candidate_sha256==child_data::hex_digest(current.candidateDigest)&&
    p.installation==current.installation&&p.version==current.version&&p.source_commit==current.sourceCommit&&
    p.exact_members[static_cast<std::size_t>(package_data::Member::descriptor)].bytes==current.sourceDescriptorBytes&&
    journal_->exact_original.installation==current.installation&&
    journal_->exact_original.transaction==current.transaction&&clock_live();
 }
 bool package_bytes(){
  if(!journal_||!same_owner_held()||!package_.bind_independently_held_roots_once(source_,active_,outer_deadline_)||
     !new_distinct())return false;
  for(std::size_t n=0;n<package_.files.size();++n){
   const auto which=static_cast<child_data::PackageLeaf>(n);
   if(!package_.first(which,outer_deadline_)||!new_distinct()||
      !package_.second(which,outer_deadline_)||!new_distinct()||
      !package_.raw_once(which,outer_deadline_))return false;
  }
  if(!package_.correlate_once(journal_->exact_original,evidence_.expected.sourceCommit,outer_deadline_)||
     !package_.all_raw_match(outer_deadline_)||!package_.correlated)return false;
  return derived_still_exact();
 }
 bool open_fixed_relative(HANDLE directory,SourceLeaf selected,HANDLE& out){
  std::wstring_view fixed;bool is_dir=false;
  switch(selected){
   case SourceLeaf::resources:fixed=dirs_[0];is_dir=true;break;
   case SourceLeaf::setup_native:fixed=dirs_[1];is_dir=true;break;
   case SourceLeaf::guardian:fixed=images_[0];break;
   case SourceLeaf::writer:fixed=images_[1];break;
   case SourceLeaf::witness:fixed=images_[2];break;
   default:return false;
  }
  if(!clock_live()||!valid(directory)||out)return false;
  // Closed literal relative source roles only. Never create.
  UNICODE_STRING leaf{};leaf.Buffer=const_cast<PWSTR>(fixed.data());
  leaf.Length=static_cast<USHORT>(fixed.size()*sizeof(wchar_t));
  leaf.MaximumLength=static_cast<USHORT>(leaf.Length+sizeof(wchar_t));
  OBJECT_ATTRIBUTES attr{};attr.Length=static_cast<ULONG>(sizeof(attr));attr.RootDirectory=directory;
  attr.ObjectName=&leaf;IO_STATUS_BLOCK io{};
  const ACCESS_MASK access=(is_dir?(FILE_LIST_DIRECTORY|FILE_TRAVERSE):FILE_READ_DATA)|FILE_READ_ATTRIBUTES|SYNCHRONIZE;
  const ULONG options=child_data::SyncNonAlert|child_data::OpenReparse|(is_dir?0:child_data::NonDirectory);
  const NTSTATUS rc=NtCreateFile(&out,access,&attr,&io,nullptr,FILE_ATTRIBUTE_NORMAL,FILE_SHARE_READ,
      child_data::OpenExisting,options,nullptr,0);
  return rc==0&&io.Status==0&&valid(out)&&out!=directory&&io.Information==child_data::Opened&&
     child_data::noninherited(out)&&clock_live();
 }
 bool fixed_package_dirs(){
  if(!package_.all_stable(outer_deadline_))return false;
  HANDLE previous=source_.borrowed;std::wstring path=source_.name;
  FILE_ID_INFO prev=source_.identity;
  for(std::size_t i=0;i<dirs_.size();++i){
   auto& d=package_dirs_[i];path+=L"\\"+std::wstring(dirs_[i]);d.name=path;
   if(!open_fixed_relative(previous,i==0?SourceLeaf::resources:SourceLeaf::setup_native,d.borrowed)||!new_distinct())return false;
   if(!GetFileInformationByHandleEx(d.borrowed,FileIdInfo,&d.identity,static_cast<DWORD>(sizeof(d.identity)))||
      d.identity.VolumeSerialNumber!=source_.identity.VolumeSerialNumber||same_file(d.identity,source_.identity)||
      same_file(d.identity,prev)||!clock_live())return false;
   child_data::Observation current{};
   if(!child_data::observe_file(d.borrowed,d.identity,true,d.name,0,current,outer_deadline_))return false;
   previous=d.borrowed;prev=d.identity;
  }
  return clock_live();
 }
 static package_data::Member member(NativeImage x){
  switch(x){case NativeImage::guardian:return package_data::Member::guardian;
   case NativeImage::writer:return package_data::Member::writer;
   case NativeImage::witness:return package_data::Member::witness;
   case NativeImage::count:break;}
  return package_data::Member::count;
 }
 bool image_members(){
  if(!package_.correlated||!clock_live()||!fixed_package_dirs())return false;
  auto& directory=package_dirs_[static_cast<std::size_t>(SourceDir::setup_native)];
  for(std::size_t i=0;i<images_.size();++i){
   auto& pin=image_pins_[i];auto& held=pinned_images_[i];
   const auto& row=package_.correlated->exact_members[static_cast<std::size_t>(member(static_cast<NativeImage>(i)))];
   pin.path=directory.name+L"\\"+std::wstring(images_[i]);pin.length=row.bytes;
   if(!to_digest(row.sha256,pin.sha256)||
      !open_fixed_relative(directory.borrowed,static_cast<SourceLeaf>(static_cast<std::size_t>(SourceLeaf::guardian)+i),held.file)||!new_distinct()||
      !GetFileInformationByHandleEx(held.file,FileIdInfo,&pin.identity,static_cast<DWORD>(sizeof(pin.identity)))||
      pin.identity.VolumeSerialNumber!=source_.identity.VolumeSerialNumber||
      !child_data::hash_named_image_once(pin,held,outer_deadline_))return false;
   for(std::size_t j=0;j<i;++j)if(same_file(pin.identity,image_pins_[j].identity))return false;
  }
  // Original worker/addon actual verified loaded/source custody is still
  // mandatory through original TrustedWorkerGateway. These exact helper
  // named bytes cannot stand in for that actual independent authority.
  std::array<wchar_t,32768> exe{};DWORD n=static_cast<DWORD>(exe.size());
  return QueryFullProcessImageNameW(GetCurrentProcess(),0,exe.data(),&n)&&n&&n<exe.size()&&
     same_text(std::wstring_view(exe.data(),n),image_pins_[static_cast<std::size_t>(NativeImage::guardian)].path)&&
     package_.all_raw_match(outer_deadline_)&&same_owner_held();
 }
 bool package_still_held(){
  if(!same_owner_held()||!package_.all_stable(outer_deadline_)||!new_distinct())return false;
  for(const auto& d:package_dirs_){
   child_data::Observation observed{};
   if(!child_data::observe_file(d.borrowed,d.identity,true,d.name,0,observed,outer_deadline_))return false;
  }
  for(std::size_t i=0;i<image_pins_.size();++i){
   const auto& pin=image_pins_[i];const auto& held=pinned_images_[i];child_data::Observation observed{};
   if(held.hash||held.algorithm||held.digest!=pin.sha256||
      !child_data::observe_file(held.file,pin.identity,false,pin.path,child_data::kImageMax,observed,outer_deadline_)||
      !child_data::same_observation(observed,held.observed))return false;
  }
  return package_.all_raw_match(outer_deadline_)&&same_owner_held()&&recheck_identity();
 }
 bool hash_body_and_challenge(){
  if(!journal_||!clock_live())return false;
  GenerationHex digest{};
  if(!projection_crypto_.open_once()||!clock_live()||
     !projection_crypto_.sha256(journal_->canonical_projection,digest)||!clock_live()||
     !projection_crypto_.close_known_once()||!clock_live()||
     !to_digest(generation_hex_view(digest),body_sha256_))return false;
  // A fresh actual private challenge, exactly once, no fallback or input.
  return BCryptGenRandom(nullptr,challenge_.data(),static_cast<ULONG>(challenge_.size()),BCRYPT_USE_SYSTEM_PREFERRED_RNG)==0&&
    nonzero(challenge_.data(),challenge_.size())&&clock_live();
 }
 bool prepare_first_before_once(){
  if(state_!=State::untouched||before_)return refuse();
  state_=State::retained_unknown;outer_deadline_=evidence_.deadline;calling_thread_=GetCurrentThreadId();
  try{
   if(!clock_live()||!same_owner_held()||!original_dos_names()||!get_identity()||!derive_journal()||
      !package_bytes()||!image_members()||!hash_body_and_challenge())return refuse();
   // Actual package/source prep is BEFORE exact one-shot fresh current
   // journal role observation; no consume/retry or arbitrary detached gap.
   // A future actual caller must pair the eventual launch in this same
   // private retained role path, never expose the prepared object to JS.
   if(!package_still_held()||!evidence_.recheckForBridge(kOrdinalBefore)||
      !derived_still_exact()||!clock_live())return refuse();
   const auto& g=image_pins_[static_cast<std::size_t>(NativeImage::guardian)];
   const auto& v=image_pins_[static_cast<std::size_t>(NativeImage::witness)];
   const auto& gh=pinned_images_[static_cast<std::size_t>(NativeImage::guardian)];
   const auto& vh=pinned_images_[static_cast<std::size_t>(NativeImage::witness)];
   std::array<PhysicalReader,kSlotMax> slots{};
   slots[0]={session_.lease.anchors.directory,session_.lease.anchors.directoryId.id};
   slots[1]={session_.lease.reader,session_.lease.lockId.id};
   slots[2]={session_.lease.intent.reader,session_.lease.intent.written.id};
   // slot 4 (zero-based 3) deliberately absent: only independently
   // checked before ordinary witness, never pre-mint a dispatch fence.
   slots[4]={source_.borrowed,source_.identity};slots[5]={active_.borrowed,active_.identity};
   slots[6]={evidence_.bridgeJournal[kOrdinalBefore],evidence_.bridgeFile.id};
   std::array<unsigned char,40> commit{};
   if(evidence_.expected.sourceCommit.size()!=commit.size())return refuse();
   for(std::size_t i=0;i<commit.size();++i){
    const auto ch=evidence_.expected.sourceCommit[i];
    if(ch>127)return refuse();commit[i]=static_cast<unsigned char>(ch);
   }
   if(!commit_ascii(commit)||!new_distinct()||!derived_still_exact()||!recheck_identity()||
      !clock_live())return refuse();
   // The only friend of the transport permit constructor; no public
   // getters or injection. All raw expected original context originates
   // in actual same-session source and independently retained package data.
   before_.reset(new AdmittedChildLaunch(ChildRole::before_witness,v.path,
       package_dirs_[static_cast<std::size_t>(SourceDir::setup_native)].name,
       {vh.file,v.identity},v.sha256,v.length,{gh.file,g.identity},g.sha256,g.length,
       slots,source_.name,active_.name,maintenance_name_,commit,evidence_.actualRawSha,
       evidence_.expected.activatedAt,evidence_.expected.sourceDescriptorSha,evidence_.expected.sourceDescriptorBytes,
       identity_.sid,identity_.sid_size,identity_.session,outer_deadline_,challenge_,body_sha256_,
       journal_->canonical_projection,0)); // fresh before: no prior receipt output allowance.
   if(!clock_live())return refuse();
   state_=State::prepared_before_unqualified;return true;
  }catch(...){return refuse();}
 }
 // No dispatch_once call or getter. Actual immutable original issuer,
 // the true before helper entrypoint/typed ordinary reply and normal
 // child closure, exact fixed fence publication, writer/after and
 // terminal owner/journal/native retirement remain separately required.
};
} // namespace diagnostic_hub::windows_registration
