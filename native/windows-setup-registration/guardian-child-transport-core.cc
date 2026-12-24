// Dormant native guardian child transport. No main, caller, registry,
// package or physical authority issuer, executable activation or fallback.
// Future exact admission must construct the private permit from the actual
// retained guardian Lease and verified package bytes. This source only
// owns one direct child, its limited inherited handles and finite streams.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <process.h>
#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <memory>
#include <initializer_list>
#include <string>
#include <string_view>
#include <utility>
#include <vector>
#include "guardian-missing-uninstall-before-reply.h"

namespace diagnostic_hub::windows_registration {
class GuardianTransportBridge; // exact named same-TU original native owner bridge.
class AdmittedMissingParentSelection; // actual independent parent issuer, no wire object.
namespace {
static_assert(sizeof(void*)==8 && sizeof(wchar_t)==2);
constexpr DWORD kBudgetMs=15000; // existing bounded native registration action ceiling.
constexpr std::size_t kRequestBodyMax=4096,kWriterReplyMax=4096; // exact canonical journal selection.
constexpr std::size_t kRequestHeader=356,kSlotBytes=36,kSlotMax=7;
constexpr std::uint64_t kImageMax=268435456,kActivationMax=9007199254740991ULL,kDescriptorMax=4ULL*1024*1024;
constexpr std::size_t kReceiptMax=65664,kHeadMax=2048,kStateMax=65536,kHistoryMax=256;
enum class ChildRole:unsigned char { writer=1, before_witness=2, after_witness=3, missing_before_witness=4 };
bool before_only(ChildRole role){return role==ChildRole::before_witness||role==ChildRole::missing_before_witness;}
unsigned char child_wire_version(ChildRole role){return static_cast<unsigned char>(role==ChildRole::missing_before_witness?4:3);}
static_assert(static_cast<unsigned char>(ChildRole::missing_before_witness)==
   static_cast<unsigned char>(guardian_child_wire::Role::missing_before_witness));
enum class End { untouched, retained_unknown, retired_zero, retired_nonzero };
enum class PipeEnd:unsigned { pending, complete, eof, overflow, refused };
enum class Delivery:unsigned { waiting,go,refused };
static_assert(std::atomic<Delivery>::is_always_lock_free);

struct PhysicalReader {
 HANDLE borrowed=nullptr;FILE_ID_INFO identity{};
};
constexpr std::size_t kOuterPinsMax=160;
struct RetainedOuterHandle {HANDLE borrowed=nullptr;DWORD flags=0;};
// Private immutable pointers to same original owner scalar latches. Only
// original guardian thread reads these; worker threads receive an atomic
// one-shot delivery grant, never read mutable original owner fields.
struct RetainedOwnerDispatchGuard {
 const bool *started=nullptr,*refused=nullptr,*failed=nullptr,*active=nullptr,*trusted=nullptr;
 const bool *source_poisoned=nullptr,*source_busy=nullptr,*source_trusted=nullptr;
 const bool *bridge_poisoned=nullptr,*dispatch_live=nullptr,*preinherit_done=nullptr;
 const std::size_t *next_role=nullptr,*completed_role=nullptr;
 const bool* role_selected=nullptr;
 const bool* role_authority_active=nullptr;
 const ChildRole* selected_role=nullptr;
 const AdmittedMissingParentSelection* const* missing_selection=nullptr;
 const ULONGLONG* selected_missing_deadline=nullptr;
 DWORD thread=0;
};
class AdmittedChildLaunch final {
 friend class ::diagnostic_hub::windows_registration::GuardianTransportBridge;
 friend class ChildTransport;
 // No public construction or path/handle IPC endpoint. The private real
 // issuer must itself bind the actual held product package/guardian lease,
 // current original journal/phase/session and exact fixed request bytes.
 // It must exclusively own this native guardian's only launch authority
 // throughout the temporary inheritable interval, or park the whole
 // guardian on uncertainty. No other ambient inheriting launch is allowed.
 static std::array<std::wstring,kSlotMax> exact_slot_names(
     ChildRole role,const std::wstring& source,const std::wstring& active,const std::wstring& maintenance){
  return {maintenance,maintenance+L"\\lock.json",maintenance+L"\\registration-intent.json",
    before_only(role)?std::wstring{}:maintenance+L"\\registration-dispatch.json",
    source,active,maintenance+L"\\journal.json"};
 }
 AdmittedChildLaunch(ChildRole role,const AdmittedMissingParentSelection* missing_selection,
    ULONGLONG selected_missing_deadline,std::wstring image,std::wstring directory,
    PhysicalReader pinned_image,std::array<unsigned char,32> image_sha256,std::uint64_t image_bytes,
    PhysicalReader guardian_image,std::array<unsigned char,32> guardian_sha256,std::uint64_t guardian_bytes,
    std::array<PhysicalReader,kSlotMax> slots,std::wstring source_root,std::wstring active_root,std::wstring maintenance,
    std::array<unsigned char,40> original_source_commit,std::array<unsigned char,32> original_journal_sha256,
    std::uint64_t original_activated_at,std::array<unsigned char,32> original_descriptor_sha256,
    std::uint64_t original_descriptor_bytes,
    std::array<unsigned char,SECURITY_MAX_SID_SIZE> expected_sid,DWORD expected_sid_size,DWORD expected_session,
    ULONGLONG independently_held_owner_deadline,GuardianTransportBridge& original_owner,
    RetainedOwnerDispatchGuard owner_guard,
    std::array<RetainedOuterHandle,kOuterPinsMax> outer_pins,std::size_t outer_count,
    std::array<unsigned char,32> challenge,std::array<unsigned char,32> body_sha256,
    std::string body,std::size_t expected_receipts)
   : role_(role),missing_selection_(missing_selection),selected_missing_deadline_(selected_missing_deadline),
     image_(std::move(image)),directory_(std::move(directory)),
     source_root_(std::move(source_root)),active_root_(std::move(active_root)),maintenance_(std::move(maintenance)),
     guardian_image_path_(directory_+L"\\DiagnosticHub-RegistrationGuardian.exe"),
     slot_names_(exact_slot_names(role_,source_root_,active_root_,maintenance_)),
     image_reader_(pinned_image),guardian_image_reader_(guardian_image),
     image_sha256_(image_sha256),guardian_image_sha256_(guardian_sha256),image_bytes_(image_bytes),
     guardian_image_bytes_(guardian_bytes),slots_(slots),source_commit_(original_source_commit),
     original_journal_sha256_(original_journal_sha256),original_descriptor_sha256_(original_descriptor_sha256),
     original_activated_at_(original_activated_at),original_descriptor_bytes_(original_descriptor_bytes),
     expected_sid_(expected_sid),
     expected_sid_size_(expected_sid_size),expected_session_(expected_session),
     outer_deadline_(independently_held_owner_deadline),original_owner_(&original_owner),owner_guard_(owner_guard),
     outer_pins_(outer_pins),outer_count_(outer_count),
     challenge_(challenge),body_sha256_(body_sha256),body_(std::move(body)),
     expected_receipts_(expected_receipts) {}
 const ChildRole role_;
 const AdmittedMissingParentSelection* const missing_selection_;
 const ULONGLONG selected_missing_deadline_; // v4 exact independently selected cap, v3 zero.
 const std::wstring image_,directory_,source_root_,active_root_,maintenance_,guardian_image_path_;
 const std::array<std::wstring,kSlotMax> slot_names_;
 const PhysicalReader image_reader_,guardian_image_reader_;
 const std::array<unsigned char,32> image_sha256_,guardian_image_sha256_;
 const std::uint64_t image_bytes_,guardian_image_bytes_;
 // Exact independently retained roots/slots from original current worker
 // post-candidate-active source authority. Slots are fixed indexed 1..7;
 // before witness never has a fence in slot 4.
 const std::array<PhysicalReader,kSlotMax> slots_;
 const std::array<unsigned char,40> source_commit_;
 const std::array<unsigned char,32> original_journal_sha256_,original_descriptor_sha256_;
 const std::uint64_t original_activated_at_,original_descriptor_bytes_; // actual original issued source, not frame.
 alignas(DWORD) const std::array<unsigned char,SECURITY_MAX_SID_SIZE> expected_sid_;
 const DWORD expected_sid_size_,expected_session_;
 const ULONGLONG outer_deadline_; // same original retained owner, never extended by a role.
 GuardianTransportBridge* const original_owner_;
 const RetainedOwnerDispatchGuard owner_guard_;
 // Exact known same-owner external handles, excluding the selected slot/
 // image references already checked. Borrowed only; never duplicated or
 // closed by transport. Native owner aliases are enumerated once here.
 const std::array<RetainedOuterHandle,kOuterPinsMax> outer_pins_;
 const std::size_t outer_count_;
 const std::array<unsigned char,32> challenge_,body_sha256_;
 const std::string body_;
 const std::size_t expected_receipts_;
public:
 AdmittedChildLaunch(const AdmittedChildLaunch&)=delete;
 AdmittedChildLaunch&operator=(const AdmittedChildLaunch&)=delete;
};

bool valid(HANDLE h){return h&&h!=INVALID_HANDLE_VALUE;}
bool same_text(std::wstring_view a,std::wstring_view b){
 return !a.empty()&&!b.empty()&&a.size()<=32767&&b.size()<=32767&&
   CompareStringOrdinal(a.data(),static_cast<int>(a.size()),b.data(),static_cast<int>(b.size()),TRUE)==CSTR_EQUAL;
}
bool nonzero(const unsigned char* p,std::size_t n){
 for(std::size_t i=0;i<n;++i){if(p[i])return true;}
 return false;
}
bool same_file(const FILE_ID_INFO&a,const FILE_ID_INFO&b){
 return a.VolumeSerialNumber==b.VolumeSerialNumber&&a.VolumeSerialNumber!=0&&
   nonzero(a.FileId.Identifier,sizeof(a.FileId.Identifier))&&
   std::memcmp(a.FileId.Identifier,b.FileId.Identifier,sizeof(a.FileId.Identifier))==0;
}
// Optional exact missing-only cap; zero is only the unchanged v3 path.
bool selected_cap_live(ULONGLONG cap){return !cap||GetTickCount64()<cap;}
bool exact_file(HANDLE h,const FILE_ID_INFO& expected,bool directory,ULONGLONG selected_cap=0){
 if(!valid(h)||!selected_cap_live(selected_cap)||GetFileType(h)!=FILE_TYPE_DISK||
    !selected_cap_live(selected_cap))return false;
 FILE_ID_INFO id{};FILE_ATTRIBUTE_TAG_INFO tag{};BY_HANDLE_FILE_INFORMATION legacy{};
 if(!GetFileInformationByHandleEx(h,FileIdInfo,&id,static_cast<DWORD>(sizeof(id)))||
    !selected_cap_live(selected_cap)||!GetFileInformationByHandleEx(h,FileAttributeTagInfo,&tag,static_cast<DWORD>(sizeof(tag)))||
    !selected_cap_live(selected_cap)||!same_file(id,expected)||tag.ReparseTag||
    (tag.FileAttributes&FILE_ATTRIBUTE_REPARSE_POINT)||
    (((tag.FileAttributes&FILE_ATTRIBUTE_DIRECTORY)!=0)!=directory))return false;
 if(!directory&&(!selected_cap_live(selected_cap)||!GetFileInformationByHandle(h,&legacy)||
    !selected_cap_live(selected_cap)||legacy.nNumberOfLinks!=1))return false;
 return selected_cap_live(selected_cap);
}
bool plain_absolute(std::wstring_view s){
 if(s.size()<4||s.size()>1024||s[1]!=L':'||s[2]!=L'\\'||
    !((s[0]>=L'A'&&s[0]<=L'Z')||(s[0]>=L'a'&&s[0]<=L'z')))return false;
 std::size_t part=3;
 for(std::size_t i=3;i<=s.size();++i){
  if(i==s.size()||s[i]==L'\\'){
   if(i==part)return false;
   const auto component=s.substr(part,i-part);
   if(component==L"."||component==L".."||component.back()==L'.'||component.back()==L' ')return false;
   part=i+1;continue;
  }
  const auto c=s[i];if(c<0x20||c==0x7f||c==L'"'||c==L':'||c==L'/'||c==L'?'||c==L'*'||c==L'<'||c==L'>'||c==L'|')return false;
 }
 return true;
}
std::wstring_view fixed_member(ChildRole role){
 switch(role){
 case ChildRole::writer:return L"DiagnosticHub-RegistrationWriter.exe";
 case ChildRole::before_witness:case ChildRole::after_witness:case ChildRole::missing_before_witness:
  return L"DiagnosticHub-RegistrationWitness.exe";
 }
 return {};
}
std::wstring_view fixed_switch(ChildRole role){
 switch(role){
 case ChildRole::writer:return L"--dh-reg-writer";
 case ChildRole::before_witness:return L"--dh-reg-witness-before";
 case ChildRole::missing_before_witness:return L"--dh-reg-witness-before-missing";
 case ChildRole::after_witness:return L"--dh-reg-witness-after";
 }
 return {};
}
std::size_t slot_count(ChildRole role){
 switch(role){case ChildRole::before_witness:case ChildRole::missing_before_witness:return 6;
 case ChildRole::writer:case ChildRole::after_witness:return 7;}
 return 0;
}
std::size_t slot_index(ChildRole role,std::size_t pos){return before_only(role)&&pos>=3?pos+1:pos;}
bool slot_directory(std::size_t i){return i==0||i==4||i==5;}
std::uint64_t slot_cap(std::size_t i){return i==1||i==6?16384:i==2?65536:i==3?8192:0;}
bool commit_ascii(const std::array<unsigned char,40>& c){
 for(auto b:c)if(!((b>='0'&&b<='9')||(b>='a'&&b<='f')))return false;
 return true;
}
bool named_type(HANDLE h,const FILE_ID_INFO&id,bool directory,std::wstring_view name,
                std::uint64_t cap,std::uint64_t exact_length=0,ULONGLONG selected_cap=0){
 if(!exact_file(h,id,directory,selected_cap)||!selected_cap_live(selected_cap))return false;
 FILE_STANDARD_INFO standard{};std::array<wchar_t,32768> n{};
 if(!GetFileInformationByHandleEx(h,FileStandardInfo,&standard,static_cast<DWORD>(sizeof(standard)))||
    !selected_cap_live(selected_cap)||standard.DeletePending||((standard.Directory!=FALSE)!=directory))return false;
 if(!directory&&(standard.NumberOfLinks!=1||standard.EndOfFile.QuadPart<=0||
    static_cast<std::uint64_t>(standard.EndOfFile.QuadPart)>cap||
    (exact_length&&static_cast<std::uint64_t>(standard.EndOfFile.QuadPart)!=exact_length)))return false;
 if(!selected_cap_live(selected_cap))return false;
 const DWORD size=GetFinalPathNameByHandleW(h,n.data(),static_cast<DWORD>(n.size()),FILE_NAME_NORMALIZED|VOLUME_NAME_DOS);
 if(!selected_cap_live(selected_cap)||!size||size>=n.size()||size<5)return false;
 const std::wstring_view actual(n.data(),size);
 return actual.substr(0,4)==L"\\\\?\\"&&same_text(actual.substr(4),name)&&selected_cap_live(selected_cap);
}

// Actual token verification uses only bounded full TOKEN_USER/GROUPS and
// exact fixed-size elevation/type/session reads. Never enables privileges.
struct TokenIdentity {
 alignas(DWORD) std::array<unsigned char,SECURITY_MAX_SID_SIZE> sid{};
 DWORD sid_size=0,session=0;
};
bool bounded_sid(PSID sid,const unsigned char* base,DWORD n,DWORD& length,ULONGLONG selected_cap=0){
 const auto b=reinterpret_cast<std::uintptr_t>(base),s=reinterpret_cast<std::uintptr_t>(sid);
 if(!sid||s<b||s-b>n||n-(s-b)<8)return false;
 const auto raw=reinterpret_cast<const unsigned char*>(sid);
 const auto size=8U+4U*static_cast<unsigned>(raw[1]);
 if(size>SECURITY_MAX_SID_SIZE||size>n-(s-b)||!selected_cap_live(selected_cap)||!IsValidSid(sid)||
    !selected_cap_live(selected_cap)||GetLengthSid(sid)!=size||!selected_cap_live(selected_cap))return false;
 length=static_cast<DWORD>(size);return true;
}
bool standard_token(HANDLE token,TokenIdentity& out,ULONGLONG selected_cap=0){
 if(!valid(token)||!selected_cap_live(selected_cap))return false;
 DWORD n=0;TOKEN_ELEVATION elevation{};TOKEN_ELEVATION_TYPE type{};TOKEN_TYPE kind{};DWORD session=0;
 if(!selected_cap_live(selected_cap)||!GetTokenInformation(token,TokenElevation,&elevation,static_cast<DWORD>(sizeof(elevation)),&n)||
    !selected_cap_live(selected_cap)||n!=sizeof(elevation)||elevation.TokenIsElevated)return false;
 if(!selected_cap_live(selected_cap)||!GetTokenInformation(token,TokenElevationType,&type,static_cast<DWORD>(sizeof(type)),&n)||
    !selected_cap_live(selected_cap)||n!=sizeof(type)||type!=TokenElevationTypeDefault)return false;
 if(!selected_cap_live(selected_cap)||!GetTokenInformation(token,TokenType,&kind,static_cast<DWORD>(sizeof(kind)),&n)||!selected_cap_live(selected_cap)||n!=sizeof(kind)||kind!=TokenPrimary)return false;
 if(!selected_cap_live(selected_cap)||!GetTokenInformation(token,TokenSessionId,&session,static_cast<DWORD>(sizeof(session)),&n)||!selected_cap_live(selected_cap)||n!=sizeof(session)||!session)return false;
 alignas(TOKEN_USER) std::array<unsigned char,1024> user{};
 if(!selected_cap_live(selected_cap)||!GetTokenInformation(token,TokenUser,user.data(),static_cast<DWORD>(user.size()),&n)||
    !selected_cap_live(selected_cap)||n<sizeof(TOKEN_USER)||n>user.size())return false;
 const auto u=reinterpret_cast<const TOKEN_USER*>(user.data());
 DWORD sid_len=0;
 if(!bounded_sid(u->User.Sid,user.data(),n,sid_len,selected_cap))return false;
 std::memcpy(out.sid.data(),u->User.Sid,sid_len);out.sid_size=sid_len;out.session=session;
 alignas(DWORD) std::array<unsigned char,SECURITY_MAX_SID_SIZE> admin{};
 DWORD an=static_cast<DWORD>(admin.size());
 if(!selected_cap_live(selected_cap)||!CreateWellKnownSid(WinBuiltinAdministratorsSid,nullptr,admin.data(),&an)||!selected_cap_live(selected_cap)||!an||an>admin.size()||
    !IsValidSid(admin.data())||!selected_cap_live(selected_cap)||GetLengthSid(admin.data())!=an||
    !selected_cap_live(selected_cap))return false;
 alignas(TOKEN_GROUPS) std::array<unsigned char,65536> groups{};
 if(!selected_cap_live(selected_cap)||!GetTokenInformation(token,TokenGroups,groups.data(),static_cast<DWORD>(groups.size()),&n)||
    !selected_cap_live(selected_cap)||n<offsetof(TOKEN_GROUPS,Groups)||n>groups.size())return false;
 const auto g=reinterpret_cast<const TOKEN_GROUPS*>(groups.data());
 if(g->GroupCount>512||g->GroupCount>(n-static_cast<DWORD>(offsetof(TOKEN_GROUPS,Groups)))/sizeof(SID_AND_ATTRIBUTES))return false;
 for(DWORD i=0;i<g->GroupCount;++i){
  DWORD len=0;if(!bounded_sid(g->Groups[i].Sid,groups.data(),n,len,selected_cap)||!selected_cap_live(selected_cap)||
     EqualSid(g->Groups[i].Sid,admin.data())||!selected_cap_live(selected_cap))return false;
 }
 return selected_cap_live(selected_cap);
}
bool same_token_identity(const TokenIdentity&a,const TokenIdentity&b){
 return a.session==b.session&&a.sid_size==b.sid_size&&a.sid_size&&
    std::memcmp(a.sid.data(),b.sid.data(),a.sid_size)==0;
}
bool close_ack(HANDLE& h){
 if(!valid(h)||!CloseHandle(h))return false;h=nullptr;return true;
}
bool before_deadline(ULONGLONG deadline){return deadline&&GetTickCount64()<deadline;}
bool close_before_deadline(HANDLE& h,ULONGLONG deadline){
 // A close acknowledged before a later clock observation is never undone,
 // retried, or represented as still held merely because the deadline passed.
 return before_deadline(deadline)&&close_ack(h)&&before_deadline(deadline);
}
// This only frees the caller-owned opaque Win32 attribute-list memory;
// it does not close, control or retire any real inherited/child HANDLE,
// even on unknown. The original process/pipe/physical ledger stays held.
struct PreparedAttributes {
 std::unique_ptr<std::max_align_t[]> storage;
 LPPROC_THREAD_ATTRIBUTE_LIST list=nullptr;
 bool initialized=false;
 void release() noexcept {
  if(initialized){DeleteProcThreadAttributeList(list);initialized=false;list=nullptr;}
 }
 ~PreparedAttributes(){release();}
};
struct PipePair {HANDLE read=nullptr,write=nullptr;};
bool checked_pipe(PipePair& p,bool child_reads){
 if(p.read||p.write)return false;
 SECURITY_ATTRIBUTES sa{static_cast<DWORD>(sizeof(SECURITY_ATTRIBUTES)),nullptr,TRUE};
 const BOOL made=CreatePipe(&p.read,&p.write,&sa,0);
 if(!made||!valid(p.read)||!valid(p.write)||p.read==p.write)return false;
 const HANDLE parent=child_reads?p.write:p.read,child=child_reads?p.read:p.write;
 DWORD pf=0,cf=0;
 return SetHandleInformation(parent,HANDLE_FLAG_INHERIT,0)&&GetHandleInformation(parent,&pf)&&
    GetHandleInformation(child,&cf)&&!(pf&HANDLE_FLAG_INHERIT)&&(cf&HANDLE_FLAG_INHERIT);
}
struct Reader {
 HANDLE pipe=nullptr;std::vector<unsigned char> bytes;std::size_t used=0;
 std::atomic<PipeEnd> state{PipeEnd::pending};
 static unsigned __stdcall start(void* raw){
  auto& x=*static_cast<Reader*>(raw);
  std::array<unsigned char,4096> chunk{};bool overflow=false;
  for(;;){
   DWORD n=0;const BOOL ok=ReadFile(x.pipe,chunk.data(),static_cast<DWORD>(chunk.size()),&n,nullptr);
   if(!ok){
    const DWORD err=GetLastError();
    x.state.store(err==ERROR_BROKEN_PIPE&&!n?(overflow?PipeEnd::overflow:PipeEnd::eof):PipeEnd::refused,
        std::memory_order_release);return 0;
   }
   if(!n||n>chunk.size()){x.state.store(PipeEnd::refused,std::memory_order_release);return 0;}
   if(x.used<=x.bytes.size()&&n<=x.bytes.size()-x.used&&!overflow){
    std::memcpy(x.bytes.data()+x.used,chunk.data(),n);x.used+=n;
   }else overflow=true; // drain bounded chunk and discard all excess, no raw output.
  }
 }
};
struct Writer {
 HANDLE pipe=nullptr;std::vector<unsigned char> bytes;ULONGLONG deadline=0;
 std::atomic<PipeEnd> state{PipeEnd::pending};
 std::atomic<Delivery> delivery{Delivery::waiting};
 static unsigned __stdcall start(void* raw){
  auto& x=*static_cast<Writer*>(raw);
  // No request byte may be delivered until sole original guardian thread
  // has verified actual writer-thread creation and sticky same-owner state.
  // Deadline is the original existing role deadline, no added time.
  while(x.delivery.load(std::memory_order_acquire)==Delivery::waiting){
   if(!before_deadline(x.deadline)){x.state.store(PipeEnd::refused,std::memory_order_release);return 0;}
   Sleep(1);
  }
  if(x.delivery.load(std::memory_order_acquire)!=Delivery::go||!before_deadline(x.deadline)){
   x.state.store(PipeEnd::refused,std::memory_order_release);return 0;
  }
  std::size_t at=0;
  while(at<x.bytes.size()){
   if(!before_deadline(x.deadline)){x.state.store(PipeEnd::refused,std::memory_order_release);return 0;}
   const auto remain=x.bytes.size()-at;
   const auto want=static_cast<DWORD>(remain>4096?4096:remain);
   DWORD n=0;
   if(!WriteFile(x.pipe,x.bytes.data()+at,want,&n,nullptr)||!n||n>want){
    x.state.store(PipeEnd::refused,std::memory_order_release);return 0;
   }
   at+=n;
  }
  if(!close_before_deadline(x.pipe,x.deadline)){
   x.state.store(PipeEnd::refused,std::memory_order_release);return 0;
  }
  x.state.store(PipeEnd::complete,std::memory_order_release);return 0;
 }
};
bool duplicate_reader(const PhysicalReader& source,bool directory,HANDLE& duplicate,ULONGLONG deadline){
 if(duplicate||!before_deadline(deadline)||!exact_file(source.borrowed,source.identity,directory)||
    !before_deadline(deadline))return false;
 const DWORD access=(directory?(FILE_LIST_DIRECTORY|FILE_TRAVERSE):FILE_READ_DATA)|FILE_READ_ATTRIBUTES|SYNCHRONIZE;
 const BOOL ok=DuplicateHandle(GetCurrentProcess(),source.borrowed,GetCurrentProcess(),&duplicate,access,TRUE,0);
 DWORD flags=0;
 return ok&&valid(duplicate)&&duplicate!=source.borrowed&&exact_file(duplicate,source.identity,directory)&&
    GetHandleInformation(duplicate,&flags)&&(flags&HANDLE_FLAG_INHERIT)&&before_deadline(deadline);
}

class ChildTransport final {
 friend class ::diagnostic_hub::windows_registration::GuardianTransportBridge;
 End phase_=End::untouched;
 bool refused_=false; // same original native guardian thread, sticky across reentry.
 HANDLE process_=nullptr,primary_thread_=nullptr,self_token_=nullptr,child_token_=nullptr,unexpected_thread_token_=nullptr;
 HANDLE guardian_process_duplicate_=nullptr; // selected actual self, limited child observation only.
 DWORD pid_=0,calling_thread_=0,guardian_pid_=0;
 ULONGLONG role_deadline_=0;
 FILETIME birth_{},guardian_birth_{};
 PipePair input_,output_,error_;
 std::array<HANDLE,kSlotMax> duplicate_{};
 Writer writer_;
 Reader reader_,err_reader_;
 HANDLE in_thread_=nullptr,out_thread_=nullptr,err_thread_=nullptr;

 End refusal(){
  refused_=true;phase_=End::retained_unknown;
  auto waiting=Delivery::waiting;
  // Cancel only an unissued delivery grant. Never revoke a granted request,
  // signal the child, force/retry or close its unproved retained resources.
  writer_.delivery.compare_exchange_strong(waiting,Delivery::refused,std::memory_order_acq_rel);
  return phase_;
 }
 bool owner_guard_live(const AdmittedChildLaunch& a,bool after_preinherit=true)const noexcept{
  const auto& g=a.owner_guard_;
  return !refused_&&phase_==End::retained_unknown&&before_only(a.role_)&&a.original_owner_&&g.thread&&
    g.thread==GetCurrentThreadId()&&(!calling_thread_||calling_thread_==g.thread)&&
    g.started&&g.refused&&g.failed&&g.active&&g.trusted&&g.source_poisoned&&g.source_busy&&g.source_trusted&&
    g.bridge_poisoned&&g.dispatch_live&&g.preinherit_done&&g.next_role&&g.completed_role&&
    g.role_selected&&g.role_authority_active&&g.selected_role&&g.missing_selection&&
    *g.role_selected&&!*g.role_authority_active&&*g.selected_role==a.role_&&
    *g.missing_selection==a.missing_selection_&&
    (a.role_==ChildRole::missing_before_witness?
     a.missing_selection_&&g.selected_missing_deadline&&*g.selected_missing_deadline==a.selected_missing_deadline_&&
     a.selected_missing_deadline_<=a.outer_deadline_&&before_deadline(a.selected_missing_deadline_):
     !a.missing_selection_&&!g.selected_missing_deadline&&!a.selected_missing_deadline_)&&
    *g.started&&!*g.refused&&!*g.failed&&!*g.active&&!*g.trusted&&!*g.source_poisoned&&
    !*g.source_busy&&!*g.source_trusted&&!*g.bridge_poisoned&&*g.dispatch_live&&
    (!after_preinherit||*g.preinherit_done)&&*g.next_role==1&&*g.completed_role==0&&
    before_deadline(a.outer_deadline_);
 }
 // Exact named same-TU original owner bridge implementation follows after
 // its complete type. Sole recheck outside the inheritable interval.
 bool recheck_before_inheritance(const AdmittedChildLaunch&);
 ULONGLONG missing_cap(const AdmittedChildLaunch& a)const noexcept{
  return a.role_==ChildRole::missing_before_witness?a.selected_missing_deadline_:0;
 }
 bool all_distinct_at_cap(const AdmittedChildLaunch& a,HANDLE writer_snapshot,ULONGLONG cap)const{
  if(!selected_cap_live(cap))return false;
  std::array<HANDLE,kOuterPinsMax+48> known{};std::size_t n=0;
  const auto add=[&](HANDLE h){
   if(!h)return true;if(!valid(h)||n==known.size())return false;
   for(std::size_t i=0;i<n;++i)if(known[i]==h)return false;
   known[n++]=h;return true;
  };
  if(!a.outer_count_||a.outer_count_>a.outer_pins_.size())return false;
  for(std::size_t i=0;i<a.outer_pins_.size();++i){
   const auto& pin=a.outer_pins_[i];
   if(i>=a.outer_count_){if(pin.borrowed||pin.flags)return false;continue;}
   DWORD actual=0;
   if(!valid(pin.borrowed)||!selected_cap_live(cap)||!GetHandleInformation(pin.borrowed,&actual)||
      !selected_cap_live(cap)||actual!=pin.flags||!add(pin.borrowed))return false;
  }
  if(!add(a.image_reader_.borrowed)||!add(a.guardian_image_reader_.borrowed))return false;
  for(const auto& s:a.slots_)if(!add(s.borrowed))return false;
  for(const auto h:duplicate_)if(!add(h))return false;
  return add(input_.read)&&add(input_.write)&&add(output_.read)&&add(output_.write)&&
    add(error_.read)&&add(error_.write)&&add(writer_snapshot?writer_snapshot:writer_.pipe)&&add(reader_.pipe)&&add(err_reader_.pipe)&&
    add(process_)&&add(primary_thread_)&&add(self_token_)&&add(child_token_)&&add(unexpected_thread_token_)&&
    add(guardian_process_duplicate_)&&
    add(in_thread_)&&add(out_thread_)&&add(err_thread_)&&selected_cap_live(cap);
 }
 bool all_distinct(const AdmittedChildLaunch& a,HANDLE writer_snapshot=nullptr)const{
  return all_distinct_at_cap(a,writer_snapshot,missing_cap(a));
 }
 // Only the parent already-confirmed missing-role retained observation
 // may use its original outer deadline; the exhausted role cap never grants
 // a new native action. No such exception in launch/active retirement.
 bool retired_missing_distinct(const AdmittedChildLaunch& a)const{
  return a.role_==ChildRole::missing_before_witness&&a.missing_selection_&&a.selected_missing_deadline_&&
    phase_==End::retired_zero&&!refused_&&before_deadline(a.outer_deadline_)&&
    all_distinct_at_cap(a,nullptr,a.outer_deadline_)&&before_deadline(a.outer_deadline_);
 }
 bool recheck_physical(const AdmittedChildLaunch& a) const{
  const auto cap=missing_cap(a);
  if(!selected_cap_live(cap)||!a.image_bytes_||!a.guardian_image_bytes_||
     !named_type(a.image_reader_.borrowed,a.image_reader_.identity,false,a.image_,kImageMax,a.image_bytes_,cap)||
     !named_type(a.guardian_image_reader_.borrowed,a.guardian_image_reader_.identity,false,
         a.guardian_image_path_,kImageMax,a.guardian_image_bytes_,cap)||
     same_file(a.image_reader_.identity,a.guardian_image_reader_.identity)||
     a.image_reader_.identity.VolumeSerialNumber!=a.guardian_image_reader_.identity.VolumeSerialNumber)return false;
  std::array<wchar_t,32768> parent_name{};DWORD size=static_cast<DWORD>(parent_name.size());
  if(!selected_cap_live(cap)||!QueryFullProcessImageNameW(GetCurrentProcess(),0,parent_name.data(),&size)||
     !selected_cap_live(cap)||!size||
     size>=parent_name.size()||!same_text(std::wstring_view(parent_name.data(),size),a.guardian_image_path_))return false;
  for(std::size_t p=0;p<slot_count(a.role_);++p){
   const auto i=slot_index(a.role_,p);const auto& slot=a.slots_[i];
   const auto volume=i==4?a.image_reader_.identity.VolumeSerialNumber:a.slots_[0].identity.VolumeSerialNumber;
   if(!selected_cap_live(cap)||slot.identity.VolumeSerialNumber!=volume||!named_type(slot.borrowed,slot.identity,
      slot_directory(i),a.slot_names_[i],slot_cap(i),0,cap)||
      same_file(slot.identity,a.image_reader_.identity)||same_file(slot.identity,a.guardian_image_reader_.identity))
    return false;
   for(std::size_t q=0;q<p;++q)
    if(same_file(slot.identity,a.slots_[slot_index(a.role_,q)].identity))return false;
  }
  return selected_cap_live(cap);
 }
 bool no_impersonation(ULONGLONG selected_cap=0){
  if(unexpected_thread_token_||!selected_cap_live(selected_cap))return false;
  const BOOL opened=OpenThreadToken(GetCurrentThread(),TOKEN_QUERY,TRUE,&unexpected_thread_token_);
  const DWORD err=opened?ERROR_SUCCESS:GetLastError();
  return !opened&&!unexpected_thread_token_&&err==ERROR_NO_TOKEN&&selected_cap_live(selected_cap);
 }
 bool recheck_guardian_duplicate(ULONGLONG deadline) const{
  if(!before_deadline(deadline)||!valid(guardian_process_duplicate_)||
     GetProcessId(guardian_process_duplicate_)!=GetCurrentProcessId())return false;
  FILETIME born{},exited{},kernel{},user{};DWORD flags=0;
  return GetProcessTimes(guardian_process_duplicate_,&born,&exited,&kernel,&user)&&
     CompareFileTime(&born,&guardian_birth_)==0&&
     GetHandleInformation(guardian_process_duplicate_,&flags)&&(flags&HANDLE_FLAG_INHERIT)&&
     WaitForSingleObject(guardian_process_duplicate_,0)==WAIT_TIMEOUT&&before_deadline(deadline);
 }
 bool duplicate_guardian(ULONGLONG deadline){
  if(guardian_process_duplicate_||!before_deadline(deadline))return false;
  // Duplicate the actual current-process pseudo handle, never OpenProcess
  // on an arbitrary PID and never pass WRITE/TERMINATE/DUP_HANDLE rights.
  const BOOL ok=DuplicateHandle(GetCurrentProcess(),GetCurrentProcess(),GetCurrentProcess(),
      &guardian_process_duplicate_,PROCESS_QUERY_LIMITED_INFORMATION|SYNCHRONIZE,TRUE,0);
  return ok&&recheck_guardian_duplicate(deadline);
 }
 bool prepare_request(const AdmittedChildLaunch& a,ULONGLONG deadline){
  const auto count=slot_count(a.role_);
  if(!recheck_guardian_duplicate(deadline))return false;
  std::vector<unsigned char>& frame=writer_.bytes;
  // Private child ingress only: fixed magic/version/role/slot count/body
  // v3 extends only the independently issued fresh source/package/journal
  // context and actual source/active/journal retained fixed slot roles.
  // Actual limited self-process duplicate and all fixed file/dir handles
  // are private explicit inherited handle-list members only. Real original
  // worker source/issuer and returned-child custody remain mandatory.
  const auto exact_size=kRequestHeader+count*kSlotBytes+a.body_.size();
  // Storage is exactly sized before ANY temporary inheritable handle.
  // The following direct bounded byte writes cannot allocate or reallocate.
  if(frame.size()!=exact_size||frame.size()>kRequestHeader+kSlotMax*kSlotBytes+kRequestBodyMax)return false;
  std::size_t at=0;
  const auto put=[&](const unsigned char* data,std::size_t n){
   if(!data||at>frame.size()||n>frame.size()-at)return false;
   std::memcpy(frame.data()+at,data,n);at+=n;return true;
  };
  const auto little=[&](std::uint64_t x,unsigned n){
   if(!n||n>8||at>frame.size()||n>frame.size()-at)return false;
   for(unsigned i=0;i<n;++i)frame[at++]=static_cast<unsigned char>((x>>(8*i))&0xffU);
   return true;
  };
  const unsigned char header[]={'D','H','C','1',child_wire_version(a.role_),static_cast<unsigned char>(a.role_),
      static_cast<unsigned char>(count),0};
  if(!put(header,sizeof(header))||!little(a.body_.size(),4)||!little(deadline,8)||
     !guardian_pid_||guardian_pid_!=GetCurrentProcessId()||!little(guardian_pid_,4)||!little(guardian_birth_.dwLowDateTime,4)||
     !little(guardian_birth_.dwHighDateTime,4)||!little(a.expected_session_,4)||
     !put(a.challenge_.data(),a.challenge_.size())||
     !put(a.body_sha256_.data(),a.body_sha256_.size())||
     !put(a.image_sha256_.data(),a.image_sha256_.size())||
     !little(a.image_reader_.identity.VolumeSerialNumber,8)||
     !put(a.image_reader_.identity.FileId.Identifier,sizeof(a.image_reader_.identity.FileId.Identifier))||
     !little(reinterpret_cast<std::uintptr_t>(guardian_process_duplicate_),8)||
     !put(a.guardian_image_sha256_.data(),a.guardian_image_sha256_.size())||
     !little(a.guardian_image_reader_.identity.VolumeSerialNumber,8)||
     !put(a.guardian_image_reader_.identity.FileId.Identifier,sizeof(a.guardian_image_reader_.identity.FileId.Identifier))||
     !little(a.guardian_image_bytes_,8)||!little(a.image_bytes_,8)||
     !put(a.source_commit_.data(),a.source_commit_.size())||
     !put(a.original_journal_sha256_.data(),a.original_journal_sha256_.size())||
     !little(a.original_activated_at_,8)||
     !put(a.original_descriptor_sha256_.data(),a.original_descriptor_sha256_.size())||
     !little(a.original_descriptor_bytes_,8)||at!=kRequestHeader)return false;
  for(std::size_t p=0;p<count;++p){
   const auto i=slot_index(a.role_,p);
   const unsigned char tag[]={static_cast<unsigned char>(i+1),0,0,0};
   if(!put(tag,sizeof(tag))||!little(reinterpret_cast<std::uintptr_t>(duplicate_[i]),8)||
      !little(a.slots_[i].identity.VolumeSerialNumber,8)||
      !put(a.slots_[i].identity.FileId.Identifier,sizeof(a.slots_[i].identity.FileId.Identifier)))return false;
  }
  return put(reinterpret_cast<const unsigned char*>(a.body_.data()),a.body_.size())&&at==frame.size();
 }
 bool begin_streams(const AdmittedChildLaunch& a,ULONGLONG deadline){
  // Move sole parent endpoints into the nonmoving work objects. Native
  // child-end parent copies were already acknowledged closed.
  if(!owner_guard_live(a)||!before_deadline(deadline)||writer_.pipe||reader_.pipe||err_reader_.pipe||
     writer_.delivery.load(std::memory_order_acquire)!=Delivery::waiting)return false;
  writer_.pipe=input_.write;input_.write=nullptr;
  reader_.pipe=output_.read;output_.read=nullptr;
  err_reader_.pipe=error_.read;error_.read=nullptr;
  writer_.deadline=deadline;
  if(!all_distinct(a)||!owner_guard_live(a)||!before_deadline(deadline))return false;
  unsigned tid=0;
  out_thread_=reinterpret_cast<HANDLE>(_beginthreadex(nullptr,0,&Reader::start,&reader_,0,&tid));
  if(!valid(out_thread_)||!tid||GetThreadId(out_thread_)!=tid||!all_distinct(a)||
     !owner_guard_live(a)||!before_deadline(deadline))return false;
  tid=0;
  err_thread_=reinterpret_cast<HANDLE>(_beginthreadex(nullptr,0,&Reader::start,&err_reader_,0,&tid));
  if(!valid(err_thread_)||!tid||GetThreadId(err_thread_)!=tid||!all_distinct(a)||
     !owner_guard_live(a)||!before_deadline(deadline))return false;
  if(WaitForSingleObject(process_,0)!=WAIT_TIMEOUT||!before_deadline(deadline)||
     !recheck_physical(a)||!before_deadline(deadline)||GetCurrentThreadId()!=calling_thread_||
     !no_impersonation(missing_cap(a))||!owner_guard_live(a)||!before_deadline(deadline))return false;
  // Writer alone may close its pipe after the exact delivery grant. Compare
  // only the immutable prestart handle number until actual thread join;
  // never read its mutable pipe field concurrently with it.
  const HANDLE writer_snapshot=writer_.pipe;
  tid=0;
  in_thread_=reinterpret_cast<HANDLE>(_beginthreadex(nullptr,0,&Writer::start,&writer_,0,&tid));
  if(!valid(in_thread_)||!tid||GetThreadId(in_thread_)!=tid||!all_distinct(a,writer_snapshot)||
     !owner_guard_live(a)||!before_deadline(deadline))return false;
  // The CRT thread creation itself may allocate/reenter. No writer byte
  // could be delivered until this pure guarded actual parent grant.
  auto waiting=Delivery::waiting;
  return writer_.delivery.compare_exchange_strong(waiting,Delivery::go,std::memory_order_acq_rel);
 }
 bool child_identity(const AdmittedChildLaunch& a,bool first){
  const auto cap=missing_cap(a);
  if(!valid(process_)||!selected_cap_live(cap)||GetProcessId(process_)!=pid_||!selected_cap_live(cap)||!pid_)return false;
  FILETIME created{},exit{},kernel{},user{};
  if(!selected_cap_live(cap)||!GetProcessTimes(process_,&created,&exit,&kernel,&user)||!selected_cap_live(cap)||(!created.dwHighDateTime&&!created.dwLowDateTime))return false;
  if(first){if(CompareFileTime(&created,&guardian_birth_)<0||!selected_cap_live(cap))return false;birth_=created;}
  else if(CompareFileTime(&birth_,&created)!=0||!selected_cap_live(cap))return false;
  std::array<wchar_t,32768> image{};DWORD n=static_cast<DWORD>(image.size());
  if(!selected_cap_live(cap)||!QueryFullProcessImageNameW(process_,0,image.data(),&n)||!selected_cap_live(cap)||!n||n>=image.size()||
     !same_text(std::wstring_view(image.data(),n),a.image_))return false;
  return recheck_physical(a);
 }
 bool selected_token(const TokenIdentity& actual,const AdmittedChildLaunch& a) const{
  return actual.session==a.expected_session_&&actual.sid_size==a.expected_sid_size_&&
     actual.sid_size&&std::memcmp(actual.sid.data(),a.expected_sid_.data(),actual.sid_size)==0;
 }
 bool admit_self_token(const AdmittedChildLaunch& a){
  const auto cap=missing_cap(a);
  if(self_token_||child_token_||!a.expected_session_||
     a.expected_sid_size_<8||a.expected_sid_size_>a.expected_sid_.size()||
     a.expected_sid_size_!=8U+4U*static_cast<unsigned>(a.expected_sid_[1])||
     !selected_cap_live(cap)||!IsValidSid(const_cast<unsigned char*>(a.expected_sid_.data()))||!selected_cap_live(cap)||
     GetLengthSid(const_cast<unsigned char*>(a.expected_sid_.data()))!=a.expected_sid_size_||!selected_cap_live(cap))return false;
  const BOOL opened=OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&self_token_);
  TokenIdentity current{};
  return opened&&valid(self_token_)&&selected_cap_live(cap)&&standard_token(self_token_,current,cap)&&
     selected_token(current,a)&&selected_cap_live(cap);
 }
 bool exact_token_pair(const AdmittedChildLaunch& a){
  const auto cap=missing_cap(a);
  if(!valid(self_token_)||child_token_||!selected_cap_live(cap))return false;
  const BOOL c=OpenProcessToken(process_,TOKEN_QUERY,&child_token_);
  if(!c||!valid(child_token_)||!selected_cap_live(cap))return false;
  return recheck_token_pair(a);
 }
 bool recheck_token_pair(const AdmittedChildLaunch& a) const{
  const auto cap=missing_cap(a);
  TokenIdentity before{},after{};
  return standard_token(self_token_,before,cap)&&standard_token(child_token_,after,cap)&&
     selected_token(before,a)&&selected_token(after,a)&&same_token_identity(before,after)&&selected_cap_live(cap);
 }
 bool close_known_child(ULONGLONG deadline){
  // Only after actual direct process and all bounded stream threads retired
  // with normal EOF/complete-input. No destructor, retry or inferred child
  // ordinary registry effect/physical witness from these handle closes.
  // Late closure preserves each acknowledged null field and stops without
  // touching any later field; no retired outcome is published on this path.
  for(auto* h:{&reader_.pipe,&err_reader_.pipe,&in_thread_,&out_thread_,&err_thread_,
               &child_token_,&self_token_,&primary_thread_,&process_})
   if(!close_before_deadline(*h,deadline))return false;
  return before_deadline(deadline);
 }
public:
 ChildTransport()=default;
 ChildTransport(const ChildTransport&)=delete;ChildTransport&operator=(const ChildTransport&)=delete;
 // External guardian must retain entire object on any uncertain outcome.
 [[maybe_unused]] End dispatch_once(const AdmittedChildLaunch& a){
  if(phase_!=End::untouched||refused_)return refusal();
  phase_=End::retained_unknown; // latch before ANY acquisition/possible child.
  try{
   const auto member=fixed_member(a.role_),mode=fixed_switch(a.role_);
   const auto cap=missing_cap(a);
   const auto admission_deadline=a.role_==ChildRole::missing_before_witness?cap:a.outer_deadline_;
   if(!owner_guard_live(a,false)||!before_deadline(admission_deadline)||member.empty()||mode.empty()||!slot_count(a.role_)||
      !plain_absolute(a.directory_)||!plain_absolute(a.image_)||
      !plain_absolute(a.source_root_)||!plain_absolute(a.active_root_)||!plain_absolute(a.maintenance_)||
      !same_text(a.directory_,a.source_root_+L"\\resources\\setup-native")||
      !same_text(a.image_,a.directory_+L"\\"+std::wstring(member))||a.body_.empty()||a.body_.size()>kRequestBodyMax||
      !a.image_bytes_||a.image_bytes_>kImageMax||!a.guardian_image_bytes_||a.guardian_image_bytes_>kImageMax||
      !nonzero(a.image_sha256_.data(),a.image_sha256_.size())||
      !nonzero(a.guardian_image_sha256_.data(),a.guardian_image_sha256_.size())||
      !commit_ascii(a.source_commit_)||!a.original_activated_at_||a.original_activated_at_>kActivationMax||
      !nonzero(a.original_journal_sha256_.data(),a.original_journal_sha256_.size())||
      !nonzero(a.original_descriptor_sha256_.data(),a.original_descriptor_sha256_.size())||
      !a.original_descriptor_bytes_||a.original_descriptor_bytes_>kDescriptorMax||
      !nonzero(a.challenge_.data(),a.challenge_.size())||!nonzero(a.body_sha256_.data(),a.body_sha256_.size())||
      a.expected_receipts_>kHistoryMax||(a.role_==ChildRole::writer&&a.expected_receipts_)||
      !recheck_physical(a)||!all_distinct(a)||!before_deadline(admission_deadline))return refusal();
   if(before_only(a.role_)&&(a.slots_[3].borrowed||a.slots_[3].identity.VolumeSerialNumber||
      nonzero(a.slots_[3].identity.FileId.Identifier,sizeof(a.slots_[3].identity.FileId.Identifier))||
      !a.slot_names_[3].empty()))return refusal();
   if(a.role_==ChildRole::missing_before_witness&&a.expected_receipts_)return refusal();
   if(!selected_cap_live(cap))return refusal();
   calling_thread_=GetCurrentThreadId();
   if(!calling_thread_||!before_deadline(admission_deadline)||!no_impersonation(cap)||
      !before_deadline(admission_deadline)||!admit_self_token(a)||!all_distinct(a)||
      !before_deadline(admission_deadline))return refusal();
   FILETIME guardian_exit{},guardian_kernel{},guardian_user{};
   if(!selected_cap_live(cap))return refusal();
   guardian_pid_=GetCurrentProcessId();
   if(!guardian_pid_||!selected_cap_live(cap)||!GetProcessTimes(GetCurrentProcess(),&guardian_birth_,&guardian_exit,&guardian_kernel,&guardian_user)||
      !selected_cap_live(cap)||(!guardian_birth_.dwHighDateTime&&!guardian_birth_.dwLowDateTime))return refusal();
   const auto begin=GetTickCount64();
   const auto local_deadline=begin+kBudgetMs;
   if(local_deadline<begin||a.outer_deadline_<=begin)return refusal();
   const auto latest=local_deadline<a.outer_deadline_?local_deadline:a.outer_deadline_;
   // v4 is selected independently before child ingress. Never substitute a
   // fresh local deadline for the exact separately admitted missing cap.
   const auto deadline=a.role_==ChildRole::missing_before_witness?a.selected_missing_deadline_:latest;
   if(deadline>latest||!before_deadline(deadline)||role_deadline_)return refusal();
   role_deadline_=deadline;
   const auto reply_limit=a.role_==ChildRole::missing_before_witness?
     guardian_missing_uninstall_before_reply::Bytes:(a.role_==ChildRole::writer?kWriterReplyMax:
     4096+kHeadMax+kStateMax+a.expected_receipts_*(kReceiptMax+64));
   // Prebuild ALL dynamic C++ frame/command/environment/list storage and
   // initialize the opaque attribute list before first inheritable handle.
   // No foreign C++ new_handler can run in the later interval due to these
   // allocations. The private future issuer must still exclude any other
   // concurrent inheriting launch in the entire owned native guardian.
   reader_.bytes.resize(reply_limit);
   writer_.bytes.resize(kRequestHeader+slot_count(a.role_)*kSlotBytes+a.body_.size());
   std::array<HANDLE,4+kSlotMax> inherited{};
   // Fixed executable and mode only; internal handle values arrive over the
   // private inherited request frame, never argv or JS public endpoint.
   std::wstring command=L"\""+a.image_+L"\" "+std::wstring(mode);
   std::array<wchar_t,261> windows{};
   const auto wn=GetWindowsDirectoryW(windows.data(),static_cast<UINT>(windows.size()));
   if(!wn||wn>=windows.size())return refusal();
   const std::wstring win(windows.data(),wn);
   if(!plain_absolute(win))return refusal();
   std::wstring environment=L"SystemRoot="+win;environment.push_back(L'\0');
   environment+=L"WINDIR="+win;environment.push_back(L'\0');environment.push_back(L'\0');
   SIZE_T size=0;
   if(InitializeProcThreadAttributeList(nullptr,1,0,&size)||GetLastError()!=ERROR_INSUFFICIENT_BUFFER||
      !size||size>65536)return refusal();
   PreparedAttributes prepared;
   prepared.storage=std::make_unique<std::max_align_t[]>((size+sizeof(std::max_align_t)-1)/sizeof(std::max_align_t));
   prepared.list=reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(prepared.storage.get());
   if(!InitializeProcThreadAttributeList(prepared.list,1,0,&size))return refusal();
   prepared.initialized=true;
   // All dynamic prebuild now finished. Revalidate the exact independently
   // admitted original owner/loaded stock role before the first temp
   // inheritable handle; no owner callback during the inheritance window.
   if(!before_deadline(deadline)||!owner_guard_live(a,false)||!recheck_before_inheritance(a)||
      !owner_guard_live(a)||!before_deadline(deadline)||!duplicate_guardian(deadline)||!all_distinct(a))return refusal();
   if(!owner_guard_live(a)||!before_deadline(deadline)||!checked_pipe(input_,true)||!before_deadline(deadline)||
      !owner_guard_live(a)||!checked_pipe(output_,false)||!before_deadline(deadline)||
      !owner_guard_live(a)||!checked_pipe(error_,false)||!before_deadline(deadline))return refusal();
   for(std::size_t p=0;p<slot_count(a.role_);++p){
    const auto i=slot_index(a.role_,p);
    if(!owner_guard_live(a)||!duplicate_reader(a.slots_[i],slot_directory(i),duplicate_[i],deadline))return refusal();
   }
   if(!all_distinct(a)||!prepare_request(a,deadline)||!recheck_physical(a))return refusal();
   inherited[0]=input_.read;inherited[1]=output_.write;inherited[2]=error_.write;
   inherited[3]=guardian_process_duplicate_;
   for(std::size_t p=0;p<slot_count(a.role_);++p)inherited[p+4]=duplicate_[slot_index(a.role_,p)];
   if(!before_deadline(deadline)||!UpdateProcThreadAttribute(prepared.list,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
        inherited.data(),(4+slot_count(a.role_))*sizeof(HANDLE),nullptr,nullptr))return refusal();
   STARTUPINFOEXW start{};start.StartupInfo.cb=static_cast<DWORD>(sizeof(start));
   start.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
   start.StartupInfo.hStdInput=input_.read;start.StartupInfo.hStdOutput=output_.write;
   start.StartupInfo.hStdError=error_.write;start.lpAttributeList=prepared.list;
   if(!before_deadline(deadline)||GetCurrentThreadId()!=calling_thread_||!no_impersonation(cap)||
      !before_deadline(deadline)||!recheck_physical(a)||!recheck_guardian_duplicate(deadline)||
      !before_deadline(deadline)||!owner_guard_live(a))return refusal();
   PROCESS_INFORMATION child{};
   const BOOL launched=CreateProcessW(a.image_.c_str(),command.data(),nullptr,nullptr,TRUE,
     EXTENDED_STARTUPINFO_PRESENT|CREATE_NO_WINDOW|CREATE_UNICODE_ENVIRONMENT,
     environment.data(),a.directory_.c_str(),&start.StartupInfo,&child);
   process_=child.hProcess;primary_thread_=child.hThread;pid_=child.dwProcessId;
   prepared.release(); // only opaque attribute-list memory, not any handle.
   // Record raw returned process/thread immediately; no GO or cleanup of
   // ambiguous return. Child is exact dormant entrypoint waiting for full
   // valid frame and EOF, not allowed to effect from mode flag alone.
   if(!owner_guard_live(a)||!launched||!valid(process_)||!valid(primary_thread_)||!pid_||!child.dwThreadId||
      !before_deadline(deadline)||GetThreadId(primary_thread_)!=child.dwThreadId||
      !before_deadline(deadline)||GetProcessIdOfThread(primary_thread_)!=pid_||
      !before_deadline(deadline)||!all_distinct(a)||!recheck_guardian_duplicate(deadline)||!child_identity(a,true)||
      !before_deadline(deadline)||!exact_token_pair(a)||!before_deadline(deadline)||!all_distinct(a)||
      WaitForSingleObject(process_,0)!=WAIT_TIMEOUT||!before_deadline(deadline)||
      GetCurrentThreadId()!=calling_thread_||!no_impersonation(cap)||!before_deadline(deadline))
    return refusal();
   if(!close_before_deadline(input_.read,deadline)||!close_before_deadline(output_.write,deadline)||
      !close_before_deadline(error_.write,deadline)||!close_before_deadline(guardian_process_duplicate_,deadline))return refusal();
   for(std::size_t p=0;p<slot_count(a.role_);++p)
    if(!close_before_deadline(duplicate_[slot_index(a.role_,p)],deadline))return refusal();
   if(!recheck_physical(a)||!owner_guard_live(a)||!before_deadline(deadline)||!begin_streams(a,deadline))return refusal();
   const auto wait_begin=GetTickCount64();
   if(wait_begin>=deadline)return refusal();
   HANDLE wait[4]={process_,in_thread_,out_thread_,err_thread_};
   if(WaitForMultipleObjects(4,wait,TRUE,static_cast<DWORD>(deadline-wait_begin))!=WAIT_OBJECT_0||
      !before_deadline(deadline)||!owner_guard_live(a)||writer_.delivery.load(std::memory_order_acquire)!=Delivery::go||
      writer_.state.load(std::memory_order_acquire)!=PipeEnd::complete||
      writer_.pipe||reader_.state.load(std::memory_order_acquire)!=PipeEnd::eof||
      err_reader_.state.load(std::memory_order_acquire)!=PipeEnd::eof||err_reader_.used||
      !child_identity(a,false)||!before_deadline(deadline)||!recheck_token_pair(a)||
      !before_deadline(deadline)||GetCurrentThreadId()!=calling_thread_||!no_impersonation(cap)||
      !before_deadline(deadline))
    return refusal();
   DWORD exit_code=STILL_ACTIVE;
   if(!owner_guard_live(a)||!GetExitCodeProcess(process_,&exit_code)||!before_deadline(deadline)||exit_code==STILL_ACTIVE||
      (exit_code==0&&!reader_.used)||!close_known_child(deadline))return refusal();
   // Process/stream/owned-handle retirement only. Child ordinary registry
   // closure and finite authenticated outcome must be proven by actual
   // private child protocol and independent witness; not inferred here.
   if(!before_deadline(deadline)||!all_distinct(a)||!owner_guard_live(a)||!before_deadline(deadline))return refusal();
   phase_=exit_code==0?End::retired_zero:End::retired_nonzero;return phase_;
  }catch(...){return refusal();}
 }
 [[maybe_unused]] std::string_view retired_reply() const{
  if(phase_!=End::retired_zero)return {};
  return std::string_view(reinterpret_cast<const char*>(reader_.bytes.data()),reader_.used);
 }
 // No destructor closes process, threads, pipe, token or physical handle
 // on retained_unknown. Outer admitted guardian must retain object, lease
 // and original file guards; no signal/force/retry or another writer.
};
} // namespace
} // namespace diagnostic_hub::windows_registration
