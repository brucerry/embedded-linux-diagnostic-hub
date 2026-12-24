// Dormant fixed native registration-dispatch.json holder, same actual
// original session and immutable plan; no entrypoint/registry/product launch.
// Only the named internal guardian bridge and canonical authority may use it.
#ifndef HUB_PRODUCT_GUARDIAN_SESSION_CORE_INCLUDED
#define HUB_PRODUCT_GUARDIAN_SESSION_CORE_INCLUDED
#include "windows-registration-product-guardian-session-dormant.cc"
#endif
namespace diagnostic_hub::windows_registration {
namespace guardian=hub_product_guardian_dormant;
namespace held=hub_product_held_provider_dormant;
namespace fid=hub_intent_native_id_dormant;
namespace slot=hub_intent_slot_dormant;
class GuardianTransportBridge;
class ConfirmedFreshBefore; // future actual verified ordinary before witness
class CanonicalDispatchFenceAuthority;
class NativeDispatchFenceHolder;
constexpr DWORD DispatchFenceMax=8192;
constexpr wchar_t DispatchFenceLeaf[]=L"registration-dispatch.json";
enum class FenceRequest { publish, writer_pre, writer_retired_after_pre, after_retired };
enum class FencePhase { held_refusal,published,writer_prepared,after_prepared,terminal_held };
class DispatchFenceAdmission final {
 friend class GuardianTransportBridge;
 friend class CanonicalDispatchFenceAuthority;
 friend class NativeDispatchFenceHolder;
 DispatchFenceAdmission()=default;
 DispatchFenceAdmission(const DispatchFenceAdmission&)=delete;
 DispatchFenceAdmission&operator=(const DispatchFenceAdmission&)=delete;
 guardian::Session* owner=nullptr;
 const guardian::WorkerAdmission* originalWorker=nullptr;
 const guardian::PlanAdmission* originalPlan=nullptr;
 const held::AdmittedIntent* heldPlan=nullptr;
 const ConfirmedFreshBefore* before=nullptr;
 // Actual private original accepted session/typed ordinary before witness
 // and native canonical fence issuer must supply exact derived bytes,
 // binding all 16 original fence fields and original actual journal,
 // complete before state/head/history, next generation/receipt/record.
 // Not a raw caller byte authority or expected-only witness.
 held::IntentBinding binding{};
 std::array<BYTE,DispatchFenceMax> raw{};DWORD length=0;
 std::array<BYTE,32> sha{};
 std::uint64_t deadline=0;
};
// Declared here; only independently reviewed composed same-owner bridge
// may define the actual publish-only canonical authority. Must
// verify actual ConfirmedFreshBefore normal retired direct child/typed reply,
// actual public state absent and complete private head/history absent (fresh
// only), original same session/current plan/physical original journal source,
// and original canonical native expected_fence derivation + digest (all
// 16 fields). roleAdmitted verifies actual one-shot live/retired role ledger
// without touching any inherited file position; later retired means known
// child terminal normal closure/EOF (not commit/abort/no mutation evidence).
// exactCanonical is the immutable original verified expected byte/digest
// contract; do not use it to infer file absence or a mutable disk state.
// It may not infer missing witness, create a generic path/byte capability or
// allow a writer retry. Unknown/live child parks, never calls later stages.
class CanonicalDispatchFenceAuthority {
 public:
 static bool roleAdmitted(const DispatchFenceAdmission&,FenceRequest);
 static bool exactCanonical(const DispatchFenceAdmission&,FenceRequest);
};
bool fenceHandle(HANDLE h){DWORD v=0;return h&&h!=INVALID_HANDLE_VALUE&&GetHandleInformation(h,&v)&&!(v&HANDLE_FLAG_INHERIT);}
bool fenceDigestPresent(const std::array<BYTE,32>&v){BYTE b=0;for(auto x:v)b=static_cast<BYTE>(b|x);return b!=0;}
class NativeDispatchFenceHolder final {
 friend class GuardianTransportBridge;
 friend class CanonicalDispatchFenceAuthority;
 explicit NativeDispatchFenceHolder(guardian::Session&v,const DispatchFenceAdmission&a):session(v),admission(a){}
 NativeDispatchFenceHolder(const NativeDispatchFenceHolder&)=delete;
 NativeDispatchFenceHolder&operator=(const NativeDispatchFenceHolder&)=delete;
 guardian::Session&session;const DispatchFenceAdmission&admission;
 const guardian::WorkerAdmission* worker=nullptr;
 const guardian::PlanAdmission* plan=nullptr;
 const held::AdmittedIntent* actualPlan=nullptr;
 const ConfirmedFreshBefore* before=nullptr;
 held::IntentBinding binding{};
 std::uint64_t deadline=0;
 std::array<BYTE,DispatchFenceMax> sealed{};DWORD length=0;
 // Actual observed publication bytes, never populated from expected input.
 // The already required initial independent reader captures its bytes;
 // the existing final read must independently match that actual capture.
 std::array<BYTE,DispatchFenceMax> observedPublishRaw{};
 DWORD observedPublishLength=0;bool publishRawCaptured=false;
 std::array<BYTE,32> digest{};
 HANDLE directory=nullptr,lockReader=nullptr,intentReader=nullptr;
 slot::Identity directoryId{},lockId{},intentId{},written{};
 std::wstring expectedGuid,expectedNative;
 fid::Observation dirObservation{};
 HANDLE absenceObserved=nullptr,writer=nullptr,reader=nullptr;
 HANDLE writerReader=nullptr,afterReader=nullptr,terminalReader=nullptr;
 // Separate native acquisition ledger, never replaced by later callbacks.
 // Preserve the exact returned reference even if a later slot check refuses.
 std::array<HANDLE,5> openedPins{};size_t openedCount=0;
 bool started=false,busy=false,poisoned=false,trustedActive=false;
 FencePhase phase=FencePhase::held_refusal;
 FenceRequest request=FenceRequest::publish;
 bool refuse(){poisoned=true;busy=false;phase=FencePhase::held_refusal;session.refuse();return false;}
 bool live()const noexcept{return busy&&!poisoned&&!trustedActive&&phase==FencePhase::held_refusal&&deadline&&GetTickCount64()<deadline;}
 bool bound()const{
  return live()&&admission.owner==&session&&worker==&session.input&&admission.originalWorker==worker&&
   plan&&plan==session.planInput&&admission.originalPlan==plan&&
   actualPlan==&session.plan&&admission.heldPlan==actualPlan&&before&&admission.before==before&&
   admission.binding==binding&&session.plan.binding==binding&&session.samePlanInput()&&
   length&&length<=sealed.size()&&admission.length==length&&
   std::memcmp(admission.raw.data(),sealed.data(),length)==0&&admission.sha==digest&&
   admission.deadline==deadline&&session.state==guardian::Stage::intent_held&&
   !session.active&&!session.failed&&!session.trustedActive&&
   session.operation==guardian::Operation::none&&session.lease.state==held::Phase::intent_held&&
   session.root.guardian==&session&&&session.lease.root==&session.root&&
   session.lease.samePreparedSlot(session.plan)&&
   directory==session.lease.anchors.directory&&lockReader==session.lease.anchors.lock&&
   lockReader==session.lease.reader&&intentReader==session.lease.intent.reader&&
   slot::same(directoryId,session.lease.anchors.directoryId)&&
   slot::sameFile(lockId,session.lease.lockId)&&slot::sameFile(intentId,session.lease.intent.written)&&
   fenceHandle(directory)&&fenceHandle(lockReader)&&fenceHandle(intentReader);
 }
 bool sameRequest(FenceRequest expected)const noexcept{return live()&&request==expected;}
 // Check private actual child-role ledger BEFORE touching session/lease
 // read offsets (in particular after previous child, never infer closure).
 bool admitRole(){
  if(!bound())return false;const auto current=request;
  trustedActive=true;bool okay=false;
  try{okay=CanonicalDispatchFenceAuthority::roleAdmitted(admission,current);}catch(...){okay=false;}
  trustedActive=false;
  return okay&&sameRequest(current)&&bound();
 }
 bool stable(){
  if(!bound()||!session.stillHeld()||!bound())return false;
  return fid::snapshot(directory,dirObservation)&&held::idEqual(dirObservation.id,directoryId.id)&&
   std::wstring_view(dirObservation.guid.data(),dirObservation.guidLen)==session.root.maintenanceName&&
   expectedGuid==session.root.maintenanceName+L"\\"+DispatchFenceLeaf&&
   expectedNative==std::wstring(dirObservation.native.data(),dirObservation.nativeLen)+L"\\"+DispatchFenceLeaf&&
   slot::anchorsStable(session.lease.anchors)&&bound();
 }
 bool canonical(){
  if(!stable())return false;const auto current=request;
  trustedActive=true;bool okay=false;
  try{okay=CanonicalDispatchFenceAuthority::exactCanonical(admission,current);}catch(...){okay=false;}
  trustedActive=false;
  return okay&&sameRequest(current)&&stable();
 }
 size_t pinIndex(const HANDLE&h)const noexcept{
  if(&h==&writer)return 0;if(&h==&reader)return 1;if(&h==&writerReader)return 2;
  if(&h==&afterReader)return 3;if(&h==&terminalReader)return 4;return openedPins.size();
 }
 bool unique(const HANDLE&h)const{
  const size_t index=pinIndex(h);
  if(index>=openedPins.size()||index>=openedCount||openedPins[index]!=h||!fenceHandle(h))return false;
  for(size_t i=0;i<openedPins.size();++i)if(i!=index&&openedPins[i]==h)return false;
  const HANDLE*const known[]={&directory,&lockReader,&intentReader,
   &session.lease.native.reopened,&session.lease.writer,&session.lease.reader,
   &session.lease.intent.writer,&session.lease.intent.reader,
   &session.root.parent,&session.root.maintenance,
   &absenceObserved,&writer,&reader,&writerReader,&afterReader,&terminalReader};
  for(auto p:known)if(p!=&h&&*p==h)return false;
  return true;
 }
 // Existing named fence or any ambiguous missing indication refuses. Fixed
 // literal nofollow read-only probe only, no adoption/cleanup. A subsequent
 // FILE_CREATE is exclusive; race collision still refuses.
 bool absent(){
  if(!stable()||absenceObserved)return false;
  UNICODE_STRING n{};n.Buffer=const_cast<PWSTR>(DispatchFenceLeaf);
  n.Length=static_cast<USHORT>(sizeof(DispatchFenceLeaf)-sizeof(wchar_t));n.MaximumLength=n.Length;
  OBJECT_ATTRIBUTES oa{};oa.Length=sizeof(oa);oa.ObjectName=&n;oa.RootDirectory=directory;
  IO_STATUS_BLOCK io{};
  const NTSTATUS s=NtCreateFile(&absenceObserved,FILE_READ_ATTRIBUTES|SYNCHRONIZE,&oa,&io,nullptr,
   FILE_ATTRIBUTE_NORMAL,FILE_SHARE_READ|FILE_SHARE_WRITE,slot::OpenExisting,
   slot::SyncNonAlert|slot::NonDirectory|slot::OpenReparse,nullptr,0);
  return s==static_cast<NTSTATUS>(0xC0000034UL)&&!absenceObserved&&stable()&&!absenceObserved&&bound(); // STATUS_OBJECT_NAME_NOT_FOUND only
 }
 bool openFence(bool create,HANDLE&out){
  if(!stable()||out)return false;
  const size_t index=pinIndex(out);
  if(index>=openedPins.size()||index!=openedCount||openedPins[index]||create!=(index==0))return false;
  UNICODE_STRING n{};n.Buffer=const_cast<PWSTR>(DispatchFenceLeaf);
  n.Length=static_cast<USHORT>(sizeof(DispatchFenceLeaf)-sizeof(wchar_t));n.MaximumLength=n.Length;
  OBJECT_ATTRIBUTES oa{};oa.Length=sizeof(oa);oa.RootDirectory=directory;oa.ObjectName=&n;
  IO_STATUS_BLOCK io{};
  const ACCESS_MASK access=FILE_READ_DATA|FILE_READ_ATTRIBUTES|SYNCHRONIZE|(create?FILE_WRITE_DATA:0);
  const ULONG sharing=create?FILE_SHARE_READ:(FILE_SHARE_READ|FILE_SHARE_WRITE);
  ++openedCount; // reserve exact retained acquisition slot before calling native
  const NTSTATUS s=NtCreateFile(&openedPins[index],access,&oa,&io,nullptr,FILE_ATTRIBUTE_NORMAL,sharing,
   create?slot::CreateFresh:slot::OpenExisting,slot::SyncNonAlert|slot::NonDirectory|slot::OpenReparse,nullptr,0);
  const HANDLE pinned=openedPins[index];out=pinned;
  return s==0&&io.Status==0&&io.Information==(create?slot::Created:slot::Opened)&&unique(out)&&stable()&&
   openedCount==index+1&&out==pinned&&openedPins[index]==pinned&&unique(out)&&bound();
 }
 bool exactName(HANDLE h)const{
  if(!fenceHandle(h))return false;
  std::array<wchar_t,32768>native{};
  const DWORD n=GetFinalPathNameByHandleW(h,native.data(),static_cast<DWORD>(native.size()),VOLUME_NAME_NT|FILE_NAME_NORMALIZED);
  return held::named(h,expectedGuid)&&n&&n<native.size()&&!native[n]&&
   std::wstring_view(native.data(),n)==expectedNative;
 }
 bool observeFence(HANDLE h,slot::Identity&v,DWORD size){
  return bound()&&fenceHandle(h)&&slot::observe(h,false,v)&&
   !(v.tags.FileAttributes&FILE_ATTRIBUTE_OFFLINE)&&
   v.standard.EndOfFile.QuadPart==static_cast<LONGLONG>(size)&&
   v.id.VolumeSerialNumber==directoryId.id.VolumeSerialNumber&&
   !slot::same(v,directoryId)&&!slot::same(v,lockId)&&!slot::same(v,intentId)&&
   exactName(h)&&bound();
 }
 bool publicationReadExact(const HANDLE& h){
  if(request!=FenceRequest::publish||&h!=&reader||!bound()||!unique(h)||
     !length||length>observedPublishRaw.size()||
     (publishRawCaptured?observedPublishLength!=length:observedPublishLength!=0))return false;
  LARGE_INTEGER zero{},position{};
  if(!SetFilePointerEx(h,zero,&position,FILE_BEGIN)||position.QuadPart!=0||!bound())return false;
  std::array<BYTE,4096> actual{};DWORD done=0;
  while(done<length){
   if(!bound())return false;
   const DWORD requestBytes=std::min(length-done,static_cast<DWORD>(actual.size()));
   DWORD got=0;
   if(!ReadFile(h,actual.data(),requestBytes,&got,nullptr)||!got||got>requestBytes||!bound()||
      std::memcmp(actual.data(),sealed.data()+done,got)!=0)return false;
   if(publishRawCaptured){
    if(std::memcmp(actual.data(),observedPublishRaw.data()+done,got)!=0)return false;
   }else{
    std::memcpy(observedPublishRaw.data()+done,actual.data(),got);
    observedPublishLength+=got;
   }
   done+=got;
  }
  BYTE extra=0;DWORD got=0;
  if(!ReadFile(h,&extra,1,&got,nullptr)||got||!bound()||observedPublishLength!=length)return false;
  publishRawCaptured=true;return true;
 }
 bool localFenceReader(const HANDLE&h){
  slot::Identity first{},last{},writerNow{};
  const HANDLE pinned=h,pinnedWriter=writer;
  return bound()&&unique(h)&&unique(writer)&&observeFence(h,first,length)&&slot::sameFile(first,written)&&
   // Newly opened independent file object, never a previously inherited
   // shared file offset; exact bounded bytes and extra EOF read.
   ((request==FenceRequest::publish&&&h==&reader)?publicationReadExact(h):slot::readExact(h,sealed.data(),length))&&bound()&&
   observeFence(h,last,length)&&slot::sameFile(first,last)&&
   observeFence(writer,writerNow,length)&&slot::sameFile(last,writerNow)&&
   h==pinned&&writer==pinnedWriter&&unique(h)&&unique(writer)&&bound();
 }
 bool rawFenceReader(const HANDLE&h){return stable()&&localFenceReader(h)&&stable();}
 bool start(FenceRequest step,FencePhase required){
  if(busy||poisoned||trustedActive||phase!=required)return refuse();
  busy=true;phase=FencePhase::held_refusal;request=step;return true;
 }
 bool finish(FenceRequest step,FencePhase next){
  if(!sameRequest(step)||!bound())return refuse();
  busy=false;phase=next;return true;
 }
 bool publish(){
  if(started||!start(FenceRequest::publish,FencePhase::held_refusal))return refuse();
  started=true;
  try{
   worker=admission.originalWorker;plan=admission.originalPlan;actualPlan=admission.heldPlan;
   before=admission.before;binding=admission.binding;deadline=admission.deadline;length=admission.length;digest=admission.sha;
   if(!length||length>sealed.size()||!fenceDigestPresent(digest))return refuse();
   std::memcpy(sealed.data(),admission.raw.data(),length);
   directory=session.lease.anchors.directory;lockReader=session.lease.anchors.lock;intentReader=session.lease.intent.reader;
   directoryId=session.lease.anchors.directoryId;lockId=session.lease.lockId;intentId=session.lease.intent.written;
   if(!admitRole()||!fid::snapshot(directory,dirObservation)||
      !held::idEqual(dirObservation.id,directoryId.id)||
      std::wstring_view(dirObservation.guid.data(),dirObservation.guidLen)!=session.root.maintenanceName)return refuse();
   expectedGuid=session.root.maintenanceName+L"\\"+DispatchFenceLeaf;
   expectedNative=std::wstring(dirObservation.native.data(),dirObservation.nativeLen)+L"\\"+DispatchFenceLeaf;
   if(!canonical()||!absent()||!canonical()||!openFence(true,writer))return refuse();
   slot::Identity initial{},beforeWrite{},after{};
   const HANDLE pinnedWriter=writer;
   if(!unique(writer)||!observeFence(writer,initial,0)||!canonical()||
      // Last external callback has returned. Immediately recheck the exact
      // original retained numeric handle and named full zero-length identity;
      // no external callback between this local check and actual write.
      openedCount!=1||writer!=pinnedWriter||!unique(writer)||!observeFence(writer,beforeWrite,0)||
      !slot::sameFile(initial,beforeWrite)||openedCount!=1||writer!=pinnedWriter||!unique(writer)||
      // Same held original writer throughout. FlushFileBuffers is inside
      // writeExact; no assertion of power-loss or directory-entry flush.
      !slot::writeExact(pinnedWriter,sealed.data(),length)||writer!=pinnedWriter||!unique(writer)||!bound()||
      !observeFence(writer,after,length)||!slot::same(initial,after)||!stable())return refuse();
   written=after;
   if(!openFence(false,reader)||!rawFenceReader(reader)||!canonical()||!localFenceReader(reader)||
      !publishRawCaptured||observedPublishLength!=length||
      std::memcmp(observedPublishRaw.data(),sealed.data(),length)!=0)return refuse();
   return finish(FenceRequest::publish,FencePhase::published);
  }catch(...){return refuse();}
 }
 // One fresh independent read object in each subsequent fixed bracket.
 // Never reuse prior reader offset; source/session/typed role and normal
 // closure verified by canonical authority independently. No launch here.
 bool role(FenceRequest step,FencePhase required,FencePhase next,HANDLE&out){
  if(!start(step,required))return false;
  try{
   if(!admitRole()||!canonical()||!openFence(false,out)||!rawFenceReader(out)||!canonical()||!localFenceReader(out))return refuse();
   return finish(step,next);
  }catch(...){return refuse();}
 }
 bool forWriter(){return role(FenceRequest::writer_pre,FencePhase::published,FencePhase::writer_prepared,writerReader);}
 bool forAfterWitness(){return role(FenceRequest::writer_retired_after_pre,FencePhase::writer_prepared,FencePhase::after_prepared,afterReader);}
 bool afterWitness(){return role(FenceRequest::after_retired,FencePhase::after_prepared,FencePhase::terminal_held,terminalReader);}
 // Canonical authority and actual role ledger are required before each
 // bracket. Future bridge may borrow only exact writerReader/afterReader
 // read-only handles for associated role, never writer or public getter.
 // No retry, deletion, cleanup, overwrite, retirement or persistent outcome
 // claim. Any created fence remains, including unknown write/flush/role.
};
}
