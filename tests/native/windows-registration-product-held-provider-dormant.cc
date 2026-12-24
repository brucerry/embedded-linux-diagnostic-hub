// Unregistered product-provider composition draft; no main, caller or
// admission implementation. No execution, release or cleanup authority.
#ifndef HUB_PRODUCT_FILEID_CORE_INCLUDED
#define HUB_PRODUCT_FILEID_CORE_INCLUDED
#include "windows-registration-directory-fileid-dormant.cc"
#endif
namespace hub_product_guardian_dormant { class Session; }
namespace diagnostic_hub::windows_registration { class GuardianTransportBridge; class NativeDispatchFenceHolder; }
#include "windows-registration-intent-physical-core.cc"
#include <string>
namespace hub_product_held_provider_dormant {
namespace fid=hub_intent_native_id_dormant;
namespace slot=hub_intent_slot_dormant;
class ProductRootAuthority;
class ProductIntentAuthority;
class Lease;
class AdmittedRoot final {
 friend class ProductRootAuthority;friend class ProductIntentAuthority; friend class Lease;friend class hub_product_guardian_dormant::Session;
 friend class diagnostic_hub::windows_registration::GuardianTransportBridge;
 friend class diagnostic_hub::windows_registration::NativeDispatchFenceHolder;
 AdmittedRoot()=default;
 AdmittedRoot(const AdmittedRoot&)=delete;
 AdmittedRoot& operator=(const AdmittedRoot&)=delete;
 hub_product_guardian_dormant::Session* guardian=nullptr;
 HANDLE parent=nullptr,maintenance=nullptr;
 FILE_ID_INFO parentId{},maintenanceId{};
 std::wstring parentName,maintenanceName;
 // The actual canonical reviewed root, SID, original lock token, ownership,
 // full ancestor chain, application/worker and review binding are held by
 // unimplemented authority. No pathname or externally asserted bool issuer.
 std::array<BYTE,16384> lockBytes{}; DWORD lockSize=0;
};
// These immutable private bytes are supplied only by the future trusted
// canonical intent authority, not wire claims or substitute proof. Encoding
// is an internal typed admission, never a persisted or wire field.
enum class IntentBindingEncoding : unsigned char { unavailable, v1 };
struct IntentBinding {
 std::array<BYTE,16> installation{},transaction{},operation{};
 std::array<BYTE,32> scopeDigest{},canonicalDigest{};
 IntentBindingEncoding encoding=IntentBindingEncoding::unavailable;
 bool operator==(const IntentBinding&x)const noexcept{
  return encoding==x.encoding&&installation==x.installation&&transaction==x.transaction&&
   operation==x.operation&&scopeDigest==x.scopeDigest&&canonicalDigest==x.canonicalDigest;
 }
};
class AdmittedIntent final {
 friend class ProductIntentAuthority; friend class Lease;friend class hub_product_guardian_dormant::Session;
 friend class diagnostic_hub::windows_registration::GuardianTransportBridge;
 friend class diagnostic_hub::windows_registration::NativeDispatchFenceHolder;
 AdmittedIntent()=default;
 AdmittedIntent(const AdmittedIntent&)=delete;
 AdmittedIntent& operator=(const AdmittedIntent&)=delete;
 const AdmittedRoot* root=nullptr;
 IntentBinding binding{};
 std::array<BYTE,slot::MaxBytes> bytes{}; DWORD length=0;
};
// Deliberately undefined, not stubs returning true. Provider must originate
// and retain qualified native/physical roots and exact canonical lock bytes;
// verify real owner, same account, trusted process, full named ancestry and
// independent reviewed root association each time. No raw path API.
class ProductRootAuthority {
 public:
 static bool recheckHeldRoot(const AdmittedRoot&);
 static bool liveSession(const AdmittedRoot&);
 static void poisonSession(const AdmittedRoot&);
 static bool lockOwnerMatches(const AdmittedRoot&,HANDLE);
 // Called only under a freshly held lock. Must independently admit journal,
 // intent slot absence, old ownership and operation scope; no cleanup.
 static bool noPendingIntentUnderNewLock(const AdmittedRoot&,HANDLE);
};
class ProductIntentAuthority {
 public:
 // Must bind canonical encoded intent/digest, exact active install and
 // operation identity and expected prior/next state to this held lease.
 static bool recheckExactIntent(const AdmittedRoot&,const AdmittedIntent&);
};
enum class Phase { untouched,held_refusal,lock_held,intent_held };
constexpr wchar_t LockLeaf[]=L"lock.json";
bool openFixedLock(HANDLE parent,bool create,HANDLE&out){
 if(out||!parent||parent==INVALID_HANDLE_VALUE)return false;
 UNICODE_STRING leaf{};leaf.Buffer=const_cast<PWSTR>(LockLeaf);
 leaf.Length=static_cast<USHORT>(sizeof(LockLeaf)-sizeof(wchar_t));
 leaf.MaximumLength=static_cast<USHORT>(sizeof(LockLeaf));
 OBJECT_ATTRIBUTES attrs{};attrs.Length=sizeof(attrs);
 attrs.RootDirectory=parent;attrs.ObjectName=&leaf;
 IO_STATUS_BLOCK io{};
 const ACCESS_MASK access=FILE_READ_DATA|FILE_READ_ATTRIBUTES|READ_CONTROL|SYNCHRONIZE|
  (create?FILE_WRITE_DATA:0);
 const ULONG share=create?FILE_SHARE_READ:(FILE_SHARE_READ|FILE_SHARE_WRITE);
 const NTSTATUS s=NtCreateFile(&out,access,&attrs,&io,nullptr,FILE_ATTRIBUTE_NORMAL,
  share,create?slot::CreateFresh:slot::OpenExisting,
  slot::SyncNonAlert|slot::NonDirectory|slot::OpenReparse,nullptr,0);
 return s==0&&io.Status==0&&io.Information==(create?slot::Created:slot::Opened)&&
  out&&out!=INVALID_HANDLE_VALUE&&out!=parent;
}
bool named(HANDLE h,const std::wstring&expected){
 std::array<wchar_t,32768> data{};
 const DWORD n=GetFinalPathNameByHandleW(h,data.data(),static_cast<DWORD>(data.size()),
  VOLUME_NAME_GUID|FILE_NAME_NORMALIZED);
 return n!=0&&n<data.size()&&data[n]==0&&
  std::wstring_view(data.data(),n)==expected;
}
bool idEqual(const FILE_ID_INFO&a,const FILE_ID_INFO&b){
 return a.VolumeSerialNumber==b.VolumeSerialNumber&&
  std::memcmp(a.FileId.Identifier,b.FileId.Identifier,sizeof(a.FileId.Identifier))==0;
}
class Lease final {
 friend class hub_product_guardian_dormant::Session;
 friend class diagnostic_hub::windows_registration::GuardianTransportBridge;
 friend class diagnostic_hub::windows_registration::NativeDispatchFenceHolder;
 const AdmittedRoot& root;
 fid::Custody native{};
 HANDLE writer=nullptr,reader=nullptr;
 slot::Identity lockId{};
 slot::Anchors anchors{};
 slot::Custody intent{};
 Phase state=Phase::untouched;
 // Authority must retain both immutable objects for this lease's entire
 // lifetime, including sticky refusal; never replace or reissue either.
 const AdmittedIntent* preparedPlan=nullptr;
 IntentBinding preparedBinding{};
 std::array<BYTE,slot::MaxBytes> preparedBytes{};DWORD preparedLength=0;
 bool samePlan(const AdmittedIntent&plan)const noexcept{
  return preparedPlan==&plan&&plan.root==&root&&
   plan.binding.encoding==IntentBindingEncoding::v1&&plan.binding==preparedBinding&&
   preparedLength>0&&preparedLength<=preparedBytes.size()&&
   plan.length==preparedLength&&
   std::memcmp(plan.bytes.data(),preparedBytes.data(),preparedLength)==0;
 }
 bool samePreparedSlot(const AdmittedIntent&plan)const noexcept{
  return samePlan(plan)&&intent.sealedLength==preparedLength&&
   std::memcmp(intent.sealed.data(),preparedBytes.data(),preparedLength)==0;
 }
 bool rootStable()const{
  fid::Observation a{},b{};slot::Identity parent{};
  size_t i=0,j=0;
  return ProductRootAuthority::recheckHeldRoot(root)&&
   slot::observe(root.parent,true,parent)&&idEqual(parent.id,root.parentId)&&
   named(root.parent,root.parentName)&&
   fid::snapshot(root.maintenance,a)&&fid::expectedScope(a,root.maintenanceName,i)&&
   fid::snapshot(native.reopened,b)&&fid::expectedScope(b,root.maintenanceName,j)&&
   i==j&&fid::same(a,b)&&idEqual(a.id,root.maintenanceId)&&
   parent.id.VolumeSerialNumber==a.id.VolumeSerialNumber&&
   !idEqual(parent.id,a.id)&&root.maintenanceName.rfind(root.parentName+L"\\",0)==0&&
   root.maintenanceName.find(L'\\',root.parentName.size()+1)==std::wstring::npos;
 }
 bool exactLock(HANDLE h)const{
  slot::Identity a{},b{};
  return slot::observe(h,false,a)&&slot::sameFile(a,lockId)&&
   a.standard.EndOfFile.QuadPart==static_cast<LONGLONG>(root.lockSize)&&
   named(h,root.maintenanceName+L"\\lock.json")&&
   ProductRootAuthority::lockOwnerMatches(root,h)&&
   slot::readExact(h,root.lockBytes.data(),root.lockSize)&&
   slot::observe(h,false,b)&&slot::sameFile(a,b)&&
   named(h,root.maintenanceName+L"\\lock.json");
 }
 bool exactSlot(HANDLE h)const{
  slot::Identity a{},b{};
  return slot::observe(h,false,a)&&slot::sameFile(a,intent.written)&&
   named(h,root.maintenanceName+L"\\registration-intent.json")&&
   slot::readExact(h,intent.sealed.data(),intent.sealedLength)&&
   slot::observe(h,false,b)&&slot::sameFile(a,b)&&
   named(h,root.maintenanceName+L"\\registration-intent.json");
 }
 public:
 explicit Lease(const AdmittedRoot&r):root(r){}
 Lease(const Lease&)=delete; Lease&operator=(const Lease&)=delete;
 // No destructor closes handles on uncertainty. Caller must retain this
 // object and all authority ownership; normal retirement is not designed.
 Phase acquire(){
  if(!ProductRootAuthority::liveSession(root)||state!=Phase::untouched){ProductRootAuthority::poisonSession(root);state=Phase::held_refusal;return state;}
  state=Phase::held_refusal;
  if(root.lockSize==0||root.lockSize>root.lockBytes.size()||
     !ProductRootAuthority::recheckHeldRoot(root)||
     fid::reopenExistingMaintenanceById(root.maintenance,root.maintenanceName,
      root.maintenanceId,native)!=fid::Outcome::held_object_verified||!rootStable())return state;
  // No existing-lock adoption, unlink, retry or alternate path.
  if(!ProductRootAuthority::liveSession(root)||!openFixedLock(native.reopened,true,writer))return state;
  slot::Identity first{};
  if(!slot::observe(writer,false,first)||first.standard.EndOfFile.QuadPart!=0||
     first.id.VolumeSerialNumber!=root.maintenanceId.VolumeSerialNumber||
     !named(writer,root.maintenanceName+L"\\lock.json")||
     !ProductRootAuthority::lockOwnerMatches(root,writer)||
     !ProductRootAuthority::liveSession(root)||!slot::writeExact(writer,root.lockBytes.data(),root.lockSize)||
     !slot::observe(writer,false,lockId)||!slot::same(first,lockId)||
     !exactLock(writer)||!rootStable())return state;
  if(!ProductRootAuthority::liveSession(root)||!openFixedLock(native.reopened,false,reader)||reader==writer||
     !exactLock(reader)||!exactLock(writer)||!rootStable())return state;
  anchors.directory=native.reopened;anchors.lock=reader;
  if(!slot::observe(anchors.directory,true,anchors.directoryId)||
     !slot::observe(anchors.lock,false,anchors.lockId)||
     !idEqual(anchors.directoryId.id,root.maintenanceId)||
     !slot::sameFile(anchors.lockId,lockId)||
     !ProductRootAuthority::noPendingIntentUnderNewLock(root,reader)||
     !rootStable()||!exactLock(writer)||!exactLock(reader))return state;
  if(!ProductRootAuthority::liveSession(root))return state;
  state=Phase::lock_held;return state;
 }
 Phase prepare(const AdmittedIntent&plan){
  if(!ProductRootAuthority::liveSession(root)||state!=Phase::lock_held){ProductRootAuthority::poisonSession(root);state=Phase::held_refusal;return state;}
  state=Phase::held_refusal;
  if(plan.root!=&root||plan.binding.encoding!=IntentBindingEncoding::v1||
     plan.length==0||plan.length>plan.bytes.size())return state;
  preparedPlan=&plan;preparedBinding=plan.binding;preparedLength=plan.length;
  std::memcpy(preparedBytes.data(),plan.bytes.data(),preparedLength);
  if(!samePlan(plan)||!ProductIntentAuthority::recheckExactIntent(root,plan)||
    !rootStable()||!exactLock(writer)||!exactLock(reader)||!samePlan(plan))return state;
  if(!ProductRootAuthority::liveSession(root)||slot::prepareFixedSlot(intent,anchors,preparedBytes.data(),preparedLength)!=
     slot::Outcome::held_verified)return state;
  if(!samePreparedSlot(plan)||!exactSlot(intent.writer)||!exactSlot(intent.reader)||!rootStable()||
     !exactLock(writer)||!exactLock(reader)||
     !ProductIntentAuthority::recheckExactIntent(root,plan)||!samePreparedSlot(plan))return state;
  if(!ProductRootAuthority::liveSession(root))return state;
  state=Phase::intent_held;return state;
 }
 // Same process/session only. No mutation or receipt equivalence. Must
 // be repeated before transaction admission and after independent witness.
 bool stillHeld(const AdmittedIntent&plan){
  if(!ProductRootAuthority::liveSession(root)||state!=Phase::intent_held){ProductRootAuthority::poisonSession(root);state=Phase::held_refusal;return false;}
  // Latch before any allocating/API/authority check; exceptional failure
  // cannot leave the previously verified state reusable.
  state=Phase::held_refusal;
  try{
   if(!samePreparedSlot(plan)||!ProductIntentAuthority::recheckExactIntent(root,plan)||
     !rootStable()||!exactLock(writer)||!exactLock(reader)||!exactSlot(intent.writer)||
     !exactSlot(intent.reader)||!rootStable()||!exactLock(writer)||!exactLock(reader)||
     !ProductIntentAuthority::recheckExactIntent(root,plan)||!samePreparedSlot(plan))return false;
   if(!ProductRootAuthority::liveSession(root))return false;
   state=Phase::intent_held;return true;
  }catch(...){return false;}
 }
};
}
