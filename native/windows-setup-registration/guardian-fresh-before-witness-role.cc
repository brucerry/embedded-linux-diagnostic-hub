// Dormant actual ordinary first-before child role, separate from writer.
// No executable entrypoint, registration, public API, generic path, new
// authority or activation. Exact independent native child issuer remains
// undefined. Positive private record needs actual independently admitted
// ingress, ordinary absence and all exact acknowledged child-side closes.
#include "guardian-child-ingress-core.cc"
#include "public-readback-witness.cc"
#include "registry-key-name-observer.h"
#include "guardian-fresh-before-reply.h"
#include "guardian-missing-uninstall-before-reply.h"
#include <memory>

namespace diagnostic_hub::windows_registration {
namespace child=guardian_child_ingress;
namespace reply=guardian_fresh_before_reply;
namespace missing_reply=guardian_missing_uninstall_before_reply;
class FutureStockWitnessEntrypoint; // deliberately undefined actual packaged entry.
class FutureMissingBeforeEmissionIssuer; // undefined exact independent diagnostic issuer.
class FutureMissingBeforeWitnessEntrypoint; // undefined separate actual entry.
class FreshBeforeWitnessRole;
// No caller-controlled constructor, generic boolean, token or serialized
// admission. Actual future issuer must bind its independently authorized
// missing-only protocol, real same original ingress/owner and scope before
// constructing the capability. It must outlive the exact retained role.
// Structural identity checks below alone do not mint issuer authority.
class AdmittedMissingBeforeEmission final {
 friend class FutureMissingBeforeEmissionIssuer;
 friend class FreshBeforeWitnessRole;
 const child::ChildIngress* const ingress_;
 const child::ExpectedChildIngress* const expected_;
 const child::AdmittedMissingOnlyChannel* const channel_;
 const DWORD thread_;
 const std::uint64_t deadline_;
 const reply::Digest challenge_;
 AdmittedMissingBeforeEmission(const child::ChildIngress& ingress,
     const child::ExpectedChildIngress& expected,const child::AdmittedMissingOnlyChannel& channel,
     DWORD thread,std::uint64_t deadline,
     const reply::Digest& challenge):ingress_(&ingress),expected_(&expected),channel_(&channel),thread_(thread),
     deadline_(deadline),challenge_(challenge){}
 AdmittedMissingBeforeEmission(const AdmittedMissingBeforeEmission&)=delete;
 AdmittedMissingBeforeEmission&operator=(const AdmittedMissingBeforeEmission&)=delete;
};
class FreshBeforeWitnessRole final {
 friend class FutureStockWitnessEntrypoint;
 friend class FutureMissingBeforeWitnessEntrypoint;
 enum class Phase { untouched,retained_unknown,reply_written_closed_unqualified,
                    missing_reply_written_closed_unqualified };
 enum class MissingEmissionResult { retained_refused,missing_reply_written_closed_unqualified };
 enum class Opened { present,absent,refused };
 // Missing shared parent is NOT the ordinary present-parent fresh receipt.
 // A separate parent-issued scope and wire/fence policy remain unavailable.
 enum class UninstallParent { unobserved,present,missing_local_unqualified };
 enum class Anchor:std::size_t { account,software,microsoft,windows,version,uninstall,prefix,scope,count };
 static constexpr std::size_t anchor_count=static_cast<std::size_t>(Anchor::count);
 child::ChildIngress& ingress_;
 Phase phase_=Phase::untouched;
 bool poisoned_=false;
 UninstallParent uninstall_parent_=UninstallParent::unobserved;
 bool missing_parent_and_private_absent_closed_=false;
 std::array<HKEY,anchor_count> keys_{};
 OrdinaryGenerationKeys ordinary_;
 std::unique_ptr<AdmittedOrdinaryPublicWitness> public_;
 std::unique_ptr<AdmittedOrdinaryPrivateGeneration> private_;
 std::wstring account_,root_,installation_;
 reply::Binding binding_{};
 std::optional<reply::Record> record_;
 std::optional<missing_reply::Record> missing_record_;
 const AdmittedMissingBeforeEmission* missing_admission_=nullptr;
 explicit FreshBeforeWitnessRole(child::ChildIngress& i):ingress_(i){}
 FreshBeforeWitnessRole(const FreshBeforeWitnessRole&)=delete;
 FreshBeforeWitnessRole&operator=(const FreshBeforeWitnessRole&)=delete;
 bool refuse(){
  poisoned_=true;phase_=Phase::retained_unknown;
  // Poison the same underlying original ingress across different local
  // role objects, not just this role's private ledger. Never reactivate.
  ingress_.before_role_refused_=true;
  ingress_.phase_=child::IngressResult::retained_unknown;
  return false;
 }
 bool live()const{
  return !poisoned_&&!ingress_.before_role_refused_&&phase_==Phase::retained_unknown&&
    child::before(ingress_.deadline_)&&ingress_.calling_thread_&&
    ingress_.calling_thread_==GetCurrentThreadId();
 }
 static constexpr std::size_t ix(Anchor x){return static_cast<std::size_t>(x);}
 HKEY& key(Anchor a){return keys_[ix(a)];}
 HKEY key(Anchor a)const{return keys_[ix(a)];}
 static RegistryNameSlot slot(Anchor a){
  switch(a){
   case Anchor::account:return RegistryNameSlot::account_root;
   case Anchor::software:return RegistryNameSlot::software;
   case Anchor::microsoft:return RegistryNameSlot::microsoft;
   case Anchor::windows:return RegistryNameSlot::windows;
   case Anchor::version:return RegistryNameSlot::current_version;
   case Anchor::uninstall:return RegistryNameSlot::uninstall_parent;
   case Anchor::prefix:return RegistryNameSlot::private_prefix;
   case Anchor::scope:return RegistryNameSlot::private_scope;
   case Anchor::count:break;
  }
  return RegistryNameSlot::private_receipt; // not reachable for valid anchors.
 }
 bool ingress_reference(HANDLE h)const{
  const auto& i=ingress_;
  if(!h)return false;
  for(const auto& s:i.slots_)if(h==s.inherited_handle||h==s.reader)return true;
  for(const auto x:i.unexpected_fence_)if(h==x)return true;
  for(const auto& f:i.package_read_.files)if(h==f.first||h==f.second)return true;
  return h==i.input_||h==i.output_||h==i.error_||h==i.guardian_||
    h==i.snapshot_first_||h==i.snapshot_last_||h==i.self_token_||h==i.guardian_token_||
    h==i.unexpected_thread_token_||h==i.directory_||h==i.source_root_handle_||h==i.active_root_handle_||
    h==i.original_journal_.inherited_handle||h==i.original_journal_.first||h==i.original_journal_.second||
    h==i.own_image_.file||h==i.guardian_image_.file;
 }
 bool retained_keys()const{
  for(std::size_t n=0;n<keys_.size();++n){
   const auto h=keys_[n];if(!h)continue;
   if(h==reinterpret_cast<HKEY>(INVALID_HANDLE_VALUE)||predefined_key(h)||
      ingress_reference(reinterpret_cast<HANDLE>(h)))return false;
   for(std::size_t j=0;j<n;++j)if(h==keys_[j])return false;
  }
  return live();
 }
 bool exact_name(Anchor a)const{
  if(a==Anchor::count||!key(a)||!live()||!retained_keys())return false;
  return observe_fixed_held_registry_name(key(a),{slot(a),account_,{}, {}})==RegistryNameObservation::matched&&
    exact_ordinary_nonlink(key(a))&&live();
 }
 bool all_names()const{
  if(!retained_keys())return false;
  if(uninstall_parent_==UninstallParent::unobserved)return false;
  for(std::size_t n=0;n<ix(Anchor::uninstall);++n)if(!exact_name(static_cast<Anchor>(n)))return false;
  if(uninstall_parent_==UninstallParent::present){
   if(!exact_name(Anchor::uninstall))return false;
  }else if(key(Anchor::uninstall))return false;
  if(key(Anchor::prefix)&&!exact_name(Anchor::prefix))return false;
  return (!key(Anchor::scope)||(key(Anchor::prefix)&&exact_name(Anchor::scope)))&&live();
 }
 bool open_account(){
  if(key(Anchor::account)||!live()||!ingress_.no_impersonation())return false;
  // Actual ordinary standard user, existing read-only handle; not a
  // predefined HKCU alias and not a registry/path passed through a frame.
  const auto rc=RegOpenCurrentUser(kOrdinaryAccess,&key(Anchor::account));
  return rc==ERROR_SUCCESS&&key(Anchor::account)&&retained_keys()&&exact_name(Anchor::account)&&
    ingress_.no_impersonation()&&live();
 }
 Opened open_child(Anchor a){
  Anchor parent=Anchor::count;const wchar_t* name=nullptr;
  switch(a){
   case Anchor::software:parent=Anchor::account;name=L"Software";break;
   case Anchor::microsoft:parent=Anchor::software;name=L"Microsoft";break;
   case Anchor::windows:parent=Anchor::microsoft;name=L"Windows";break;
   case Anchor::version:parent=Anchor::windows;name=L"CurrentVersion";break;
   case Anchor::uninstall:parent=Anchor::version;name=L"Uninstall";break;
   case Anchor::prefix:parent=Anchor::software;name=L"DiagnosticHub";break;
   case Anchor::scope:parent=Anchor::prefix;name=kPrivateScopeName.data();break;
   case Anchor::account:case Anchor::count:return Opened::refused;
  }
  if(!name||parent==Anchor::count||key(a)||!live()||!exact_name(parent))return Opened::refused;
  // Actual fixed single relative component, no following registry links.
  // Status and acquired handle recorded directly into the retained owner.
  const auto rc=RegOpenKeyExW(key(parent),name,REG_OPTION_OPEN_LINK,kOrdinaryAccess,&key(a));
  if(!live()||!retained_keys()||!exact_name(parent))return Opened::refused;
  if(rc==ERROR_FILE_NOT_FOUND&&!key(a))return Opened::absent;
  return rc==ERROR_SUCCESS&&key(a)&&exact_name(a)?Opened::present:Opened::refused;
 }
 bool open_fixed_ordinary(){
  if(!open_account())return false;
  for(std::size_t n=ix(Anchor::software);n<=ix(Anchor::version);++n)
   if(open_child(static_cast<Anchor>(n))!=Opened::present)return false;
  const auto observed_parent=open_child(Anchor::uninstall);
  if(observed_parent==Opened::refused)return false;
  uninstall_parent_=observed_parent==Opened::present?UninstallParent::present:
   UninstallParent::missing_local_unqualified;
  // Actual missing shared Uninstall is a distinct local-only observation.
  // No ordinary creation, no parent authority or DHR1 positive inference.
  const auto prefix=open_child(Anchor::prefix);
  if(prefix==Opened::refused)return false;
  if(prefix==Opened::present&&open_child(Anchor::scope)==Opened::refused)return false;
  // The selected private installation itself must be absent, not an
  // existing bare key adopted as fresh. Existing comparator proves this
  // at the exact nearest ordinary named, held, no-link ancestor.
  return all_names()&&ingress_.no_impersonation();
 }
 bool actual_fresh_scope(){
  const auto& i=ingress_;
  if(!live()||i.phase_!=child::IngressResult::observed_unqualified||!i.expected_||
    (missing_admission_?!child::wire::missing_before(i.frame_.header.role):
      i.frame_.header.role!=child::wire::Role::before_witness)||!i.missing_channel_exact()||i.recheck_attempted_||!i.before_role_started_||
    !i.intent_||!i.projection_||!i.original_fresh_||!i.package_read_.correlated||
    !valid_generation_projection(*i.intent_)||i.intent_->public_plan.action!=PublicAction::fresh||
    i.intent_->public_plan.pre||!i.intent_->public_plan.post||i.intent_->prior||i.intent_->inverse_of||
    i.intent_->next_generation!=1||i.projection_->kind!=RegistrationJournalKind::install||
    i.projection_->direction!=RegistrationJournalDirection::forward||
    i.projection_->old_digest||i.projection_->old_version||
    i.projection_->account!=i.intent_->account||i.projection_->root!=i.intent_->public_plan.root||
    i.projection_->installation_id!=i.intent_->public_plan.installation||
    i.projection_->transaction_id!=i.intent_->transaction||!i.all_distinct())return false;
  account_=i.intent_->account;root_=i.intent_->public_plan.root;
  installation_=i.intent_->public_plan.installation;
  return generation_account(account_)&&lexical_root(root_)&&uuid_v4(installation_)&&
    ingress_.all_physical(*i.expected_)&&ingress_.check_process_pair(*i.expected_,false)&&
    ingress_.recheck_tokens(*i.expected_)&&live();
 }
 bool ordinary_once(){
  if(uninstall_parent_!=UninstallParent::present||!all_names()||public_||private_||ordinary_.bound)return false;
  PrivateOrdinaryExpected expected{};expected.root=root_;expected.installation=installation_;
  expected.prefix_present=key(Anchor::prefix)!=nullptr;expected.scope_present=key(Anchor::scope)!=nullptr;
  // Actual selected fresh preimage: no public image, head, installation
  // key or receipt rows. Do not infer from an empty supplied list.
  PrivateOrdinaryAnchors anchors{key(Anchor::software),key(Anchor::prefix),key(Anchor::scope),nullptr,{},0};
  public_.reset(new AdmittedOrdinaryPublicWitness(installation_,root_,std::nullopt,key(Anchor::uninstall)));
  private_.reset(new AdmittedOrdinaryPrivateGeneration(std::move(expected),std::move(anchors)));
  return live()&&observe_generation_ordinary_once(*private_,*public_,ordinary_)==
    OrdinaryGenerationWitnessResult::exact_checked&&ordinary_.closed&&!ordinary_.uncertain&&
    !ordinary_.public_child&&!ordinary_.private_absence_child&&!ordinary_.emergency&&all_names();
 }
 // This separate missing-parent path never constructs the existing public
 // witness (which requires a held real Uninstall key), never emits DHR1,
 // and never authorizes an actual writer. Same original private witness
 // remains exact, including selected namespace/head/history absence.
 bool missing_parent_ordinary_once(){
  if(uninstall_parent_!=UninstallParent::missing_local_unqualified||
     key(Anchor::uninstall)||!all_names()||public_||private_||ordinary_.bound||
     !ingress_.no_impersonation()||!live())return false;
  PrivateOrdinaryExpected expected{};expected.root=root_;expected.installation=installation_;
  expected.prefix_present=key(Anchor::prefix)!=nullptr;expected.scope_present=key(Anchor::scope)!=nullptr;
  PrivateOrdinaryAnchors anchors{key(Anchor::software),key(Anchor::prefix),key(Anchor::scope),nullptr,{},0};
  // All private evidence uses the same independently admitted fixed ancestor
  // and original exact absence comparator. No public-parent substitute.
  // Bind every actual held ordinary ancestor, including the public
  // CurrentVersion and all other fixed roots, to reject handle aliases.
  if(!ordinary_.bind(keys_.data(),keys_.size()))return false;
  private_.reset(new AdmittedOrdinaryPrivateGeneration(std::move(expected),std::move(anchors)));
  if(!live()||observe_private_ordinary_once(*private_,ordinary_)!=OrdinaryGenerationWitnessResult::exact_checked||
     !ordinary_.ready()||ordinary_.public_child||ordinary_.private_absence_child||ordinary_.emergency||
     !all_names()||!ingress_.no_impersonation()||!live())return false;
  // Exact second ordinary absence (same held CurrentVersion, exact literal
  // name/nofollow, ERROR_FILE_NOT_FOUND and null). A later present or unknown
  // handle is retained as before and refuses; no retry or creation.
  if(open_child(Anchor::uninstall)!=Opened::absent||key(Anchor::uninstall)||
     !all_names()||!ingress_.no_impersonation()||!live())return false;
  return ordinary_.close_known_acquired_once()&&ordinary_.closed&&!ordinary_.uncertain&&all_names();
 }
 bool close_keys_once(){
  if(!ordinary_.closed||ordinary_.uncertain||!all_names())return false;
  for(std::size_t n=keys_.size();n>0;--n){
   auto& h=keys_[n-1];if(!h)continue;if(!live())return false;
   if(RegCloseKey(h)!=ERROR_SUCCESS)return false;
   h=nullptr; // acknowledge actual successful close before any late refusal.
   if(!live())return false;
  }
  for(auto h:keys_)if(h)return false;
  return live();
 }
 static bool digest(std::wstring_view text,reply::Digest& out){
  if(!generation_digest(text))return false;
  const auto value=[](wchar_t n){return static_cast<unsigned char>(n<=L'9'?n-L'0':n-L'a'+10);};
  for(std::size_t n=0;n<out.size();++n)
   out[n]=static_cast<unsigned char>((value(text[2*n])<<4)|value(text[2*n+1]));
  return child::wire::nonzero(out);
 }
 bool capture_reply_binding_after_observation(){
  auto& i=ingress_;
  // Consume actual prior ingress role's one-shot fresh raw/physical/source
  // recheck including its two exact final fence-absence probes. Never
  // reuse/reconstruct the frame to bypass the independent expected scope.
  if(!live()||!ordinary_.closed||ordinary_.uncertain||
     !i.recheck_retained_unqualified()||!live()||!i.recheck_attempted_||
     i.phase_!=child::IngressResult::observed_unqualified)return false;
  auto& b=binding_;const auto& h=i.frame_.header;
  b.guardian_pid=h.parent_pid;b.guardian_low=static_cast<std::uint32_t>(i.guardian_birth_.dwLowDateTime);
  b.guardian_high=static_cast<std::uint32_t>(i.guardian_birth_.dwHighDateTime);b.witness_pid=static_cast<std::uint32_t>(i.own_pid_);
  b.witness_low=static_cast<std::uint32_t>(i.own_birth_.dwLowDateTime);b.witness_high=static_cast<std::uint32_t>(i.own_birth_.dwHighDateTime);
  b.session=h.session;b.deadline=i.deadline_;b.activated_at=i.original_fresh_->exact_original.activated_at;
  b.source_commit=h.source_commit;b.challenge=h.challenge;b.original_descriptor=h.original_descriptor_sha256;
  b.descriptor_bytes=i.package_read_.correlated->exact_members[
      static_cast<std::size_t>(guardian_package_selection::Member::descriptor)].bytes;
  b.witness_image=i.own_image_.digest;b.guardian_image=i.guardian_image_.digest;
  if(!digest(generation_hex_view(i.projection_sha_),b.canonical_journal)||
     !digest(generation_hex_view(i.original_journal_sha_),b.original_journal)||
     !digest(generation_hex_view(i.intent_sha_),b.intent)||
     !digest(i.original_fresh_->exact_original.candidate_digest,b.candidate)||
     !digest(generation_hex_view(i.lock_sha_),b.lock)||
     b.canonical_journal!=h.journal_sha256||b.original_journal!=h.original_journal_sha256||
     b.activated_at!=h.original_activated_at||b.descriptor_bytes!=h.original_descriptor_bytes||
     b.witness_image!=h.image_sha256||b.guardian_image!=h.guardian_image_sha256||!live())return false;
  return reply::valid(b)&&live();
 }
 bool missing_admission_exact(const AdmittedMissingBeforeEmission& a)const{
  const auto& i=ingress_;
  return live()&&a.ingress_==&i&&a.expected_&&a.expected_==i.expected_&&
   a.channel_&&a.channel_==i.missing_only_&&i.missing_channel_exact()&&a.thread_&&a.thread_==i.calling_thread_&&a.thread_==GetCurrentThreadId()&&
   a.deadline_&&a.deadline_==i.deadline_&&
   child::wire::nonzero(a.challenge_)&&a.challenge_==i.frame_.header.challenge&&
   i.frame_.header.role==child::wire::Role::missing_before_witness;
 }
 bool exact_reply_after_observation(){
  if(uninstall_parent_!=UninstallParent::present||missing_admission_||missing_record_||record_||
     !capture_reply_binding_after_observation())return false;
  record_=reply::encode_structural_unqualified(binding_);
  return record_.has_value()&&live();
 }
 bool exact_missing_reply_after_observation(){
  if(uninstall_parent_!=UninstallParent::missing_local_unqualified||
     !missing_parent_and_private_absent_closed_||!missing_admission_||record_||missing_record_||
     !missing_admission_exact(*missing_admission_)||!capture_reply_binding_after_observation()||
     !missing_admission_exact(*missing_admission_))return false;
  missing_record_=missing_reply::encode_structural_unqualified(binding_);
  return missing_record_.has_value()&&live();
 }
 bool selected_reply_exact()const{
  if(!live())return false;
  if(uninstall_parent_==UninstallParent::present)
   return record_.has_value()&&!missing_record_&&!missing_admission_;
  if(uninstall_parent_!=UninstallParent::missing_local_unqualified)return false;
  return missing_parent_and_private_absent_closed_&&!record_&&missing_record_.has_value()&&
   missing_admission_&&missing_admission_exact(*missing_admission_);
 }
 bool close_known_child_before_output(){
  auto& i=ingress_;
  if(!selected_reply_exact()||!ordinary_.closed||ordinary_.uncertain||
    i.phase_!=child::IngressResult::observed_unqualified||!i.recheck_attempted_||!i.all_distinct()||
    i.unexpected_thread_token_||!i.metadata_crypto_.closed||i.metadata_crypto_.uncertain||
    i.metadata_crypto_.algorithm||i.metadata_crypto_.hash||!i.package_read_.crypto.closed||
    i.package_read_.crypto.uncertain||i.package_read_.crypto.algorithm||i.package_read_.crypto.hash||
    i.own_image_.algorithm||i.own_image_.hash||i.guardian_image_.algorithm||i.guardian_image_.hash||
    i.slots_[2].inherited_handle||i.slots_[2].reader)return false;
  for(const auto h:i.unexpected_fence_)if(h)return false;
  for(const auto h:keys_)if(h)return false;
  // Latch ingress before changing any exact acquired/captured handles;
  // independent actual issuer cannot reuse it after partial retirement.
  i.phase_=child::IngressResult::retained_unknown;
  const auto close=[&](HANDLE& h){
   if(!h||!live()||h==i.output_)return false;
   if(!CloseHandle(h))return false;
   h=nullptr;return live();
  };
  // Entire known v3 before-only ledger. Read-only borrowed source and
  // active references inside ExpectedChildIngress alias these same
  // captured actual inherited handles; they are not independently closed.
  for(auto& f:i.package_read_.files)if(!close(f.second)||!close(f.first))return false;
  if(!close(i.original_journal_.second)||!close(i.original_journal_.first)||
     !close(i.original_journal_.inherited_handle))return false;
  for(std::size_t n=2;n>0;--n)
   if(!close(i.slots_[n-1].reader)||!close(i.slots_[n-1].inherited_handle))return false;
  if(!close(i.own_image_.file)||!close(i.guardian_image_.file)||
     !close(i.active_root_handle_)||!close(i.source_root_handle_)||!close(i.directory_)||
     !close(i.snapshot_last_)||!close(i.snapshot_first_)||
     !close(i.guardian_token_)||!close(i.self_token_)||!close(i.guardian_)||
     !close(i.input_)||!close(i.error_))return false;
  // One exact selected private structural observation only. Actual parent
  // independently determines terminal custody. No dynamic or caller buffer.
  // If write/close fails or goes late, retain and refuse.
  if(!selected_reply_exact()||!child::valid(i.output_)||!i.all_distinct())return false;
  const auto* const bytes=record_?record_->data():missing_record_->bytes.data();
  const auto count=record_?reply::Bytes:missing_reply::Bytes;
  DWORD wrote=0;
  if(!WriteFile(i.output_,bytes,static_cast<DWORD>(count),&wrote,nullptr)||
     wrote!=count||!live())return false;
  if(!CloseHandle(i.output_))return false;
  i.output_=nullptr;
  return live()&&i.all_distinct();
 }
 bool observe_close_and_reply_once(){
  if(phase_!=Phase::untouched||missing_admission_||missing_record_||
     ingress_.phase_!=child::IngressResult::observed_unqualified||
     ingress_.before_role_started_||ingress_.recheck_attempted_||ingress_.before_role_refused_||
     ingress_.frame_.header.role!=child::wire::Role::before_witness)return refuse();
  // The exact original ingress consumes this role before any ordinary
  // registry action/acquisition. A fresh role object cannot retry it.
  ingress_.before_role_started_=true;phase_=Phase::retained_unknown;
  try{
   if(!actual_fresh_scope()||!open_fixed_ordinary())return refuse();
   if(uninstall_parent_==UninstallParent::missing_local_unqualified){
    if(!missing_parent_ordinary_once()||!close_keys_once()||!live())return refuse();
    missing_parent_and_private_absent_closed_=true;
    // Only a local ordinary registry observation with known local HKEY
    // closure. No positive before result, no original ingress/pipe exit
    // inference, no new receipt and no transaction. Retain original role
    // and ingress exactly as any existing refused unqualified role.
    return refuse();
   }
   if(!ordinary_once()||!close_keys_once()||!exact_reply_after_observation()||
      !close_known_child_before_output()||!live())return refuse();
   phase_=Phase::reply_written_closed_unqualified;return true;
  }catch(...){return refuse();}
 }
 // Separate missing-only path. The admission cannot currently be minted
 // or activated. Existing stock default above remains missing-refused.
 MissingEmissionResult refuse_missing(){
  refuse();return MissingEmissionResult::retained_refused;
 }
 MissingEmissionResult observe_missing_and_reply_once(const AdmittedMissingBeforeEmission& admitted){
  if(phase_!=Phase::untouched||missing_admission_||record_||missing_record_||
     ingress_.phase_!=child::IngressResult::observed_unqualified||
     ingress_.before_role_started_||ingress_.recheck_attempted_||ingress_.before_role_refused_||
     ingress_.frame_.header.role!=child::wire::Role::missing_before_witness||
     !ingress_.missing_only_||!ingress_.missing_channel_exact())return refuse_missing();
  // Consume the same original ingress and exact retained capability before
  // any native acquisition; no second role can use either class.
  ingress_.before_role_started_=true;phase_=Phase::retained_unknown;missing_admission_=&admitted;
  try{
   if(!missing_admission_exact(admitted)||!actual_fresh_scope()||!open_fixed_ordinary()||
      uninstall_parent_!=UninstallParent::missing_local_unqualified||
      !missing_parent_ordinary_once()||!close_keys_once()||!missing_admission_exact(admitted))
      return refuse_missing();
   missing_parent_and_private_absent_closed_=true;
   if(!exact_missing_reply_after_observation()||!close_known_child_before_output()||
      !missing_admission_exact(admitted))return refuse_missing();
   phase_=Phase::missing_reply_written_closed_unqualified;
   return MissingEmissionResult::missing_reply_written_closed_unqualified;
  }catch(...){return refuse_missing();}
 }
 // Future distinct stock entrypoints must retain this role, capability and
 // original independent ingress on every refusal. Exact local class is not
 // normal terminal evidence: parent separately verifies normal process,
 // streams, physical role proof and distinct missing-parent policy. No main,
 // shutdown/force/fallback/retry, registry writer, fence or public result.
};
} // namespace diagnostic_hub::windows_registration
