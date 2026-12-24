// Dormant private child-side DHC1 ingress, source only. No main, exported
// command endpoint, transaction, registry, process launch, path mutation,
// trusted issuer implementation or product effect. Future caller must be
// the exact verified packaged child, not any arbitrary process or pipe.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <winternl.h>
#include <tlhelp32.h>
#include <bcrypt.h>
#include "guardian-child-ingress-wire.h"
#include "private-generation-decoder.h"
#include "private-generation-digest.h"
#include "guardian-original-fresh-journal.h"
#include "guardian-package-selection.h"
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <optional>
#include <string>
#include <string_view>
#include <utility>

namespace diagnostic_hub::windows_registration {class FreshBeforeWitnessRole;}
namespace diagnostic_hub::windows_registration::guardian_child_ingress {
namespace {
namespace wire=guardian_child_wire;
static_assert(sizeof(void*)==8&&sizeof(wchar_t)==2);
static_assert(kJournalSelectionBytesMax==wire::JournalBytesMax);
constexpr DWORD kLockMax=16384,kIntentMax=65536,kFenceMax=8192,kRawJournalMax=16384;
constexpr std::uint64_t kImageMax=268435456;
constexpr ULONG OpenExisting=1,Opened=1,SyncNonAlert=0x20,NonDirectory=0x40,OpenReparse=0x00200000;
constexpr std::array<std::wstring_view,5> FixedLeaves{L"",L"lock.json",L"registration-intent.json",
 L"registration-dispatch.json",L"journal.json"};
enum class IngressResult { untouched,retained_unknown,channel_captured_unqualified,observed_unqualified };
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
bool exact_file(HANDLE h,const FILE_ID_INFO& expected,bool directory){
 if(!valid(h)||GetFileType(h)!=FILE_TYPE_DISK)return false;
 FILE_ID_INFO id{};FILE_ATTRIBUTE_TAG_INFO tag{};BY_HANDLE_FILE_INFORMATION legacy{};
 if(!GetFileInformationByHandleEx(h,FileIdInfo,&id,static_cast<DWORD>(sizeof(id)))||
    !GetFileInformationByHandleEx(h,FileAttributeTagInfo,&tag,static_cast<DWORD>(sizeof(tag)))||
    !same_file(id,expected)||tag.ReparseTag|| (tag.FileAttributes&FILE_ATTRIBUTE_REPARSE_POINT)||
    (((tag.FileAttributes&FILE_ATTRIBUTE_DIRECTORY)!=0)!=directory))return false;
 if(!directory&&(!GetFileInformationByHandle(h,&legacy)||legacy.nNumberOfLinks!=1))return false;
 return true;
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
struct TokenIdentity {
 alignas(DWORD) std::array<unsigned char,SECURITY_MAX_SID_SIZE> sid{};
 DWORD sid_size=0,session=0;
};
bool bounded_sid(PSID sid,const unsigned char* base,DWORD n,DWORD& length){
 const auto b=reinterpret_cast<std::uintptr_t>(base),s=reinterpret_cast<std::uintptr_t>(sid);
 if(!sid||s<b||s-b>n||n-(s-b)<8)return false;
 const auto raw=reinterpret_cast<const unsigned char*>(sid);
 const auto size=8U+4U*static_cast<unsigned>(raw[1]);
 if(size>SECURITY_MAX_SID_SIZE||size>n-(s-b)||!IsValidSid(sid)||GetLengthSid(sid)!=size)return false;
 length=static_cast<DWORD>(size);return true;
}
bool standard_token(HANDLE token,TokenIdentity& out){
 if(!valid(token))return false;
 DWORD n=0;TOKEN_ELEVATION elevation{};TOKEN_ELEVATION_TYPE type{};TOKEN_TYPE kind{};DWORD session=0;
 if(!GetTokenInformation(token,TokenElevation,&elevation,static_cast<DWORD>(sizeof(elevation)),&n)||
    n!=sizeof(elevation)||elevation.TokenIsElevated)return false;
 if(!GetTokenInformation(token,TokenElevationType,&type,static_cast<DWORD>(sizeof(type)),&n)||
    n!=sizeof(type)||type!=TokenElevationTypeDefault)return false;
 if(!GetTokenInformation(token,TokenType,&kind,static_cast<DWORD>(sizeof(kind)),&n)||n!=sizeof(kind)||kind!=TokenPrimary)return false;
 if(!GetTokenInformation(token,TokenSessionId,&session,static_cast<DWORD>(sizeof(session)),&n)||n!=sizeof(session)||!session)return false;
 alignas(TOKEN_USER) std::array<unsigned char,1024> user{};
 if(!GetTokenInformation(token,TokenUser,user.data(),static_cast<DWORD>(user.size()),&n)||
    n<sizeof(TOKEN_USER)||n>user.size())return false;
 const auto u=reinterpret_cast<const TOKEN_USER*>(user.data());
 DWORD sid_len=0;
 if(!bounded_sid(u->User.Sid,user.data(),n,sid_len))return false;
 std::memcpy(out.sid.data(),u->User.Sid,sid_len);out.sid_size=sid_len;out.session=session;
 alignas(DWORD) std::array<unsigned char,SECURITY_MAX_SID_SIZE> admin{};
 DWORD an=static_cast<DWORD>(admin.size());
 if(!CreateWellKnownSid(WinBuiltinAdministratorsSid,nullptr,admin.data(),&an)||!an||an>admin.size()||
    !IsValidSid(admin.data())||GetLengthSid(admin.data())!=an)return false;
 alignas(TOKEN_GROUPS) std::array<unsigned char,65536> groups{};
 if(!GetTokenInformation(token,TokenGroups,groups.data(),static_cast<DWORD>(groups.size()),&n)||
    n<offsetof(TOKEN_GROUPS,Groups)||n>groups.size())return false;
 const auto g=reinterpret_cast<const TOKEN_GROUPS*>(groups.data());
 if(g->GroupCount>512||g->GroupCount>(n-static_cast<DWORD>(offsetof(TOKEN_GROUPS,Groups)))/sizeof(SID_AND_ATTRIBUTES))return false;
 for(DWORD i=0;i<g->GroupCount;++i){
  DWORD len=0;if(!bounded_sid(g->Groups[i].Sid,groups.data(),n,len)||EqualSid(g->Groups[i].Sid,admin.data()))return false;
 }
 return true;
}
bool same_token_identity(const TokenIdentity&a,const TokenIdentity&b){
 return a.session==b.session&&a.sid_size==b.sid_size&&a.sid_size&&
    std::memcmp(a.sid.data(),b.sid.data(),a.sid_size)==0;
}


bool before(ULONGLONG bound){return bound&&GetTickCount64()<bound;}
bool inherited(HANDLE h){DWORD f=0;return valid(h)&&GetHandleInformation(h,&f)&&(f&HANDLE_FLAG_INHERIT);}
bool noninherited(HANDLE h){DWORD f=0;return valid(h)&&GetHandleInformation(h,&f)&&!(f&HANDLE_FLAG_INHERIT);}
wire::PhysicalId wire_id(const FILE_ID_INFO& v){
 wire::PhysicalId r{};r.volume=v.VolumeSerialNumber;
 std::memcpy(r.file.data(),v.FileId.Identifier,r.file.size());return r;
}
bool expected_name(HANDLE h,std::wstring_view name){
 std::array<wchar_t,32768> b{};
 const DWORD n=GetFinalPathNameByHandleW(h,b.data(),static_cast<DWORD>(b.size()),FILE_NAME_NORMALIZED|VOLUME_NAME_DOS);
 if(!n||n>=b.size()||n<5)return false;
 const std::wstring_view actual(b.data(),n);
 return actual.substr(0,4)==L"\\\\?\\"&&same_text(actual.substr(4),name);
}
struct Observation {FILE_ID_INFO id{};std::uint64_t length=0;};
bool observe_file(HANDLE h,const FILE_ID_INFO& selected,bool directory,std::wstring_view name,
                  std::uint64_t cap,Observation& out,ULONGLONG deadline){
 if(!before(deadline)||!exact_file(h,selected,directory))return false;
 FILE_ID_INFO id{};FILE_STANDARD_INFO standard{};FILE_ATTRIBUTE_TAG_INFO tag{};
 if(!GetFileInformationByHandleEx(h,FileIdInfo,&id,static_cast<DWORD>(sizeof(id)))||
    !GetFileInformationByHandleEx(h,FileStandardInfo,&standard,static_cast<DWORD>(sizeof(standard)))||
    !GetFileInformationByHandleEx(h,FileAttributeTagInfo,&tag,static_cast<DWORD>(sizeof(tag)))||
    !same_file(selected,id)||standard.DeletePending||tag.ReparseTag||
    (tag.FileAttributes&FILE_ATTRIBUTE_REPARSE_POINT)||
    (((tag.FileAttributes&FILE_ATTRIBUTE_DIRECTORY)!=0)!=directory)||
    ((standard.Directory!=FALSE)!=directory)||!expected_name(h,name)||
    !before(deadline))return false;
 if(!directory&&(standard.NumberOfLinks!=1||standard.EndOfFile.QuadPart<=0||
    static_cast<std::uint64_t>(standard.EndOfFile.QuadPart)>cap))return false;
 out={id,directory?0:static_cast<std::uint64_t>(standard.EndOfFile.QuadPart)};
 return before(deadline);
}
bool same_observation(const Observation&a,const Observation&b){return same_file(a.id,b.id)&&a.length==b.length;}
FILE_ID_INFO native_id(const wire::PhysicalId& id){
 FILE_ID_INFO n{};n.VolumeSerialNumber=id.volume;
 std::memcpy(n.FileId.Identifier,id.file.data(),id.file.size());return n;
}
std::wstring selected_account(const TokenIdentity& t){
 // Canonical exact local standard-user SID subset already required by
 // generation_account. No local account lookup, allocation by OS or output.
 if(t.sid_size!=28||t.sid[0]!=1||t.sid[1]!=5)return {};
 const std::array<unsigned char,6> nt{0,0,0,0,0,5};
 if(std::memcmp(t.sid.data()+2,nt.data(),nt.size())||wire::le(t.sid.data()+8,4)!=21)return {};
 std::wstring s=L"S-1-5-21";
 for(std::size_t i=0;i<4;++i){
  const auto v=wire::le(t.sid.data()+12+4*i,4);if(!v)return {};
  s+=L"-";s+=std::to_wstring(v);
 }
 return generation_account(s)?s:std::wstring{};
}
#include "guardian-package-physical-read.inc"
struct ImagePin {
 std::wstring path;
 FILE_ID_INFO identity{};
 wire::Digest sha256{};
 std::uint64_t length=0;
};
class FutureChildIngressIssuer;
class FutureMissingOnlyIngressIssuer; // actual independently admitted fixed missing policy, undefined.
class IndependentMissingOnlySourceClassification; // retained actual prelaunch evidence; undefined.
class ChildIngress;
// Not constructible from CLI, frame, mutable role selection or inferred
// missing state. Actual future issuer must independently retain the real
// launcher/source classification and exact selected scope for this child.
class AdmittedMissingOnlyChannel final {
 friend class FutureMissingOnlyIngressIssuer;friend class ChildIngress;
 const ChildIngress* const owner_;
 const IndependentMissingOnlySourceClassification* const classification_;
 const DWORD child_pid_,thread_,guardian_pid_,guardian_birth_low_,guardian_birth_high_,session_;
 const std::uint64_t deadline_;
 const wire::Digest challenge_;
 AdmittedMissingOnlyChannel(const ChildIngress& owner,const IndependentMissingOnlySourceClassification& classification,
    DWORD child_pid,DWORD thread,DWORD guardian_pid,DWORD low,DWORD high,DWORD session,
    std::uint64_t deadline,const wire::Digest& challenge):owner_(&owner),classification_(&classification),
    child_pid_(child_pid),thread_(thread),guardian_pid_(guardian_pid),guardian_birth_low_(low),
    guardian_birth_high_(high),session_(session),deadline_(deadline),challenge_(challenge){}
 AdmittedMissingOnlyChannel(const AdmittedMissingOnlyChannel&)=delete;
 AdmittedMissingOnlyChannel&operator=(const AdmittedMissingOnlyChannel&)=delete;
};
class ExpectedChildIngress final {
 friend class FutureChildIngressIssuer;friend class FutureMissingOnlyIngressIssuer;friend class ChildIngress;
 // Deliberately no constructor reachable from a frame, CLI, environment,
 // copied path or raw numeric handle. Future package/root issuer must
 // independently select the actual current product scope/source and retain
 // original worker/guardian launcher evidence. Not defined by this source.
 ExpectedChildIngress(wire::Role r,std::wstring package,std::wstring root,std::wstring maintenance,
      FILE_ID_INFO maintenance_id,ImagePin guardian,ImagePin self,std::wstring account,DWORD session,
      PackageDirectoryPin original_source,PackageDirectoryPin active_candidate,FILE_ID_INFO original_journal_id,
      std::wstring source_commit,wire::Digest original_descriptor_sha,std::uint64_t original_descriptor_bytes,
      freshj::ExpectedFresh independently_selected_fresh,const AdmittedMissingOnlyChannel* missing=nullptr)
   : role_(r),missing_only_(missing),package_(std::move(package)),root_(std::move(root)),maintenance_(std::move(maintenance)),
     maintenance_id_(maintenance_id),guardian_(std::move(guardian)),self_(std::move(self)),
     account_(std::move(account)),session_(session),source_root_(std::move(original_source)),
     active_root_(std::move(active_candidate)),original_journal_id_(original_journal_id),
     source_commit_(std::move(source_commit)),original_descriptor_sha_(original_descriptor_sha),
     original_descriptor_bytes_(original_descriptor_bytes),fresh_(std::move(independently_selected_fresh)) {}
 const wire::Role role_;
 const AdmittedMissingOnlyChannel* const missing_only_;
 const std::wstring package_,root_,maintenance_;
 const FILE_ID_INFO maintenance_id_;
 const ImagePin guardian_,self_;
 const std::wstring account_;
 const DWORD session_;
 // Private independently verified original and now-active candidate root
 // references, not opened from a wire/caller-supplied path by this object.
 // Root/source/worker issuer remains deliberately undefined.
 const PackageDirectoryPin source_root_,active_root_;
 const FILE_ID_INFO original_journal_id_;
 const std::wstring source_commit_;
 const wire::Digest original_descriptor_sha_;
 const std::uint64_t original_descriptor_bytes_;
 const freshj::ExpectedFresh fresh_;
public:
 ExpectedChildIngress(const ExpectedChildIngress&)=delete;
 ExpectedChildIngress&operator=(const ExpectedChildIngress&)=delete;
};
bool valid_image_pin(const ImagePin& p){
 return plain_absolute(p.path)&&p.length&&p.length<=kImageMax&&
     same_file(p.identity,p.identity)&&wire::nonzero(p.sha256);
}
bool maintenance_matches_parent(std::wstring_view root,std::wstring_view maintenance){
 constexpr std::wstring_view prefix=L".DiagnosticHub-maintenance-";
 if(!plain_absolute(root)||!plain_absolute(maintenance))return false;
 const auto ri=root.find_last_of(L'\\'),mi=maintenance.find_last_of(L'\\');
 if(ri==std::wstring_view::npos||mi==std::wstring_view::npos||
    !same_text(root.substr(0,ri),maintenance.substr(0,mi)))return false;
 const auto leaf=maintenance.substr(mi+1);
 if(leaf.size()!=prefix.size()+20||leaf.substr(0,prefix.size())!=prefix)return false;
 for(const auto c:leaf.substr(prefix.size()))if(!ascii_lower_hex(c))return false;
 // Exact Node lower-case UTF-8 root digest/ancestor admission is supplied
 // by the independently held original worker/guardian provider, not here.
 return true;
}
bool read_pipe_exact(HANDLE h,unsigned char* dst,std::size_t length,ULONGLONG deadline){
 if(!valid(h)||!dst||!length)return false;
 std::size_t at=0;
 while(at<length){
  if(!before(deadline))return false;
  const auto remaining=length-at;
  const auto want=static_cast<DWORD>(remaining>4096?4096:remaining);
  DWORD n=0;
  if(!ReadFile(h,dst+at,want,&n,nullptr)||!n||n>want||!before(deadline))return false;
  at+=n;
 }
 return before(deadline);
}
bool pipe_eof(HANDLE h,ULONGLONG deadline){
 if(!before(deadline))return false;
 unsigned char extra=0;DWORD n=0;
 const BOOL ok=ReadFile(h,&extra,1,&n,nullptr);
 const DWORD err=ok?ERROR_SUCCESS:GetLastError();
 return !ok&&err==ERROR_BROKEN_PIPE&&!n&&before(deadline);
}
bool open_parent_snapshot(HANDLE& snapshot,ULONGLONG deadline){
 if(snapshot||!before(deadline))return false;
 snapshot=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);
 return noninherited(snapshot)&&before(deadline);
}
bool current_parent_once(HANDLE snapshot,DWORD own,DWORD expected,ULONGLONG deadline){
 if(!valid(snapshot)||!own||!expected||own==expected||!before(deadline))return false;
 PROCESSENTRY32W row{};row.dwSize=static_cast<DWORD>(sizeof(row));
 BOOL ok=Process32FirstW(snapshot,&row);DWORD err=ok?ERROR_SUCCESS:GetLastError();
 std::size_t count=0,matches=0;
 while(ok){
  if(!before(deadline)||++count>65536)return false;
  if(row.th32ProcessID==own){if(row.th32ParentProcessID!=expected||++matches!=1)return false;}
  // Other rows' names/PIDs are neither copied nor exported.
  row.dwSize=static_cast<DWORD>(sizeof(row));
  ok=Process32NextW(snapshot,&row);err=ok?ERROR_SUCCESS:GetLastError();
 }
 return count&&matches==1&&err==ERROR_NO_MORE_FILES&&before(deadline);
}
bool process_name(HANDLE h,std::wstring_view path,ULONGLONG deadline){
 if(!before(deadline))return false;
 std::array<wchar_t,32768> text{};DWORD n=static_cast<DWORD>(text.size());
 return QueryFullProcessImageNameW(h,0,text.data(),&n)&&n&&n<text.size()&&
   same_text(std::wstring_view(text.data(),n),path)&&before(deadline);
}
bool read_own_file(HANDLE h,std::uint64_t length,std::string& bytes,ULONGLONG deadline){
 if(!before(deadline)||!length||length>kIntentMax)return false;
 LARGE_INTEGER start{},pos{};
 if(!SetFilePointerEx(h,start,&pos,FILE_BEGIN)||pos.QuadPart||!before(deadline))return false;
 bytes.resize(static_cast<std::size_t>(length));
 if(!read_pipe_exact(h,reinterpret_cast<unsigned char*>(bytes.data()),bytes.size(),deadline))return false;
 unsigned char extra=0;DWORD n=0;
 return before(deadline)&&ReadFile(h,&extra,1,&n,nullptr)!=0&&!n&&before(deadline);
}
bool relative_open(HANDLE directory,std::size_t fixed,HANDLE& out,bool journal,ULONGLONG deadline){
 if(!before(deadline)||!valid(directory)||out||!fixed||fixed>=FixedLeaves.size()||
    (journal!=(fixed==4)))return false;
 const auto leaf=FixedLeaves[fixed];
 UNICODE_STRING name{};
 name.Buffer=const_cast<PWSTR>(leaf.data());name.Length=static_cast<USHORT>(leaf.size()*sizeof(wchar_t));
 name.MaximumLength=static_cast<USHORT>(name.Length+sizeof(wchar_t));
 OBJECT_ATTRIBUTES attr{};
 attr.Length=static_cast<ULONG>(sizeof(attr));attr.RootDirectory=directory;attr.ObjectName=&name;
 attr.Attributes=0;IO_STATUS_BLOCK io{};
 // Fresh read-only independent file object. Preserve parent duplicate's
 // shared file position: never SetFilePointerEx/ReadFile on the inherited
 // lock, intent or fence handles. Existing writer shares only READ; these
 // independent reader opens must share WRITE as in actual verified FS.
 // Durable journal is different: read-only FILE_SHARE_READ, deny writable
 // opens/delete while this child owns it; release only by future normal
 // terminal owner protocol, never by name or automatic cleanup.
 const ACCESS_MASK access=FILE_READ_DATA|FILE_READ_ATTRIBUTES|SYNCHRONIZE;
 const ULONG share=journal?FILE_SHARE_READ:(FILE_SHARE_READ|FILE_SHARE_WRITE);
 const NTSTATUS rc=NtCreateFile(&out,access,&attr,&io,nullptr,FILE_ATTRIBUTE_NORMAL,
     share,OpenExisting,SyncNonAlert|NonDirectory|OpenReparse,nullptr,0);
 return rc==0&&io.Status==0&&valid(out)&&out!=directory&&io.Information==Opened&&
    noninherited(out)&&before(deadline);
}
bool fence_absence(HANDLE directory,HANDLE& unexpected,ULONGLONG deadline){
 if(!before(deadline)||!valid(directory)||unexpected)return false;
 const auto leaf=FixedLeaves[3];UNICODE_STRING name{};
 name.Buffer=const_cast<PWSTR>(leaf.data());name.Length=static_cast<USHORT>(leaf.size()*sizeof(wchar_t));
 name.MaximumLength=static_cast<USHORT>(name.Length+sizeof(wchar_t));
 OBJECT_ATTRIBUTES attr{};attr.Length=static_cast<ULONG>(sizeof(attr));
 attr.RootDirectory=directory;attr.ObjectName=&name;IO_STATUS_BLOCK io{};
 const NTSTATUS rc=NtCreateFile(&unexpected,FILE_READ_DATA|FILE_READ_ATTRIBUTES|SYNCHRONIZE,&attr,&io,
    nullptr,FILE_ATTRIBUTE_NORMAL,FILE_SHARE_READ|FILE_SHARE_WRITE,OpenExisting,
    SyncNonAlert|NonDirectory|OpenReparse,nullptr,0);
 // No relative write/create, no fallback. Retain any unexpected handle,
 // and only the exact name-absent status (not PATH/ACCESS failure) passes.
 return rc==static_cast<NTSTATUS>(0xC0000034UL)&&!unexpected&&before(deadline);
}

struct ImageRead {
 HANDLE file=nullptr;
 BCRYPT_ALG_HANDLE algorithm=nullptr;BCRYPT_HASH_HANDLE hash=nullptr;
 DWORD object_length=0;
 std::array<UCHAR,65536> object{};
 Observation observed{};
 wire::Digest digest{};
 // No destructor/implicit cleanup. Known hash closes are explicit; raw
 // file handle remains held for future original child terminal protocol.
};
bool open_named_image_once(const ImagePin& pin,ImageRead& held,ULONGLONG deadline){
 if(held.file||held.algorithm||held.hash||!valid_image_pin(pin)||!before(deadline))return false;
 held.file=CreateFileW(pin.path.c_str(),FILE_READ_DATA|FILE_READ_ATTRIBUTES|SYNCHRONIZE,
     FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT|FILE_FLAG_SEQUENTIAL_SCAN,nullptr);
 return valid(held.file)&&before(deadline);
}
bool hash_named_image_once(const ImagePin& pin,ImageRead& held,ULONGLONG deadline){
 if(!before(deadline)||!noninherited(held.file)||held.algorithm||held.hash||
    !observe_file(held.file,pin.identity,false,pin.path,kImageMax,held.observed,deadline)||
    held.observed.length!=pin.length)return false;
 if(!before(deadline)||BCryptOpenAlgorithmProvider(&held.algorithm,BCRYPT_SHA256_ALGORITHM,
     MS_PRIMITIVE_PROVIDER,0)!=0||!held.algorithm||held.algorithm==INVALID_HANDLE_VALUE||
     !before(deadline))return false;
 DWORD returned=0,hash_length=0;
 if(BCryptGetProperty(held.algorithm,BCRYPT_OBJECT_LENGTH,reinterpret_cast<PUCHAR>(&held.object_length),
      static_cast<ULONG>(sizeof(held.object_length)),&returned,0)!=0||
    returned!=sizeof(held.object_length)||!held.object_length||held.object_length>held.object.size()||
    !before(deadline))return false;
 returned=0;
 if(BCryptGetProperty(held.algorithm,BCRYPT_HASH_LENGTH,reinterpret_cast<PUCHAR>(&hash_length),
     static_cast<ULONG>(sizeof(hash_length)),&returned,0)!=0||returned!=sizeof(hash_length)||
    hash_length!=held.digest.size()||!before(deadline))return false;
 if(BCryptCreateHash(held.algorithm,&held.hash,held.object.data(),held.object_length,nullptr,0,0)!=0||
    !held.hash||held.hash==INVALID_HANDLE_VALUE||held.hash==held.algorithm||!before(deadline))return false;
 LARGE_INTEGER zero{},position{};
 if(!SetFilePointerEx(held.file,zero,&position,FILE_BEGIN)||position.QuadPart||!before(deadline))return false;
 std::array<UCHAR,65536> chunk{};
 std::uint64_t done=0;
 while(done<pin.length){
  if(!before(deadline))return false;
  const auto remain=pin.length-done;
  const auto want=static_cast<DWORD>(remain>chunk.size()?chunk.size():remain);
  DWORD n=0;
  if(!ReadFile(held.file,chunk.data(),want,&n,nullptr)||!n||n>want||!before(deadline)||
     BCryptHashData(held.hash,chunk.data(),n,0)!=0||!before(deadline))return false;
  done+=n;
 }
 unsigned char extra=0;DWORD n=0;Observation after{};
 if(!before(deadline)||!ReadFile(held.file,&extra,1,&n,nullptr)||n||!before(deadline)||
    !observe_file(held.file,pin.identity,false,pin.path,kImageMax,after,deadline)||
    !same_observation(held.observed,after)||!before(deadline)||
    BCryptFinishHash(held.hash,held.digest.data(),static_cast<ULONG>(held.digest.size()),0)!=0||
    !before(deadline)||held.digest!=pin.sha256)return false;
 if(!before(deadline)||BCryptDestroyHash(held.hash)!=0)return false;
 held.hash=nullptr; // acknowledged close; no retry, even if now late.
 if(!before(deadline)||BCryptCloseAlgorithmProvider(held.algorithm,0)!=0)return false;
 held.algorithm=nullptr;
 return before(deadline);
}
struct SlotRead {
 HANDLE inherited_handle=nullptr,reader=nullptr;
 Observation originally_seen{};
 std::string raw;
};
bool stable_slot(const SlotRead& v, std::wstring_view expected,std::uint64_t cap,ULONGLONG deadline){
 Observation a{},b{};
 return observe_file(v.inherited_handle,v.originally_seen.id,false,expected,cap,a,deadline)&&
   observe_file(v.reader,v.originally_seen.id,false,expected,cap,b,deadline)&&
   same_observation(a,v.originally_seen)&&same_observation(b,v.originally_seen)&&
   before(deadline);
}
bool prepare_slot(SlotRead& s,HANDLE directory,std::size_t index,const FILE_ID_INFO& id,
                  std::wstring_view expected,DWORD cap,ULONGLONG deadline){
 if(!before(deadline)||!s.inherited_handle||s.reader||!s.raw.empty()||index==0||index>3||
    !observe_file(s.inherited_handle,id,false,expected,cap,s.originally_seen,deadline)||
    !relative_open(directory,index,s.reader,false,deadline)||s.reader==s.inherited_handle)return false;
 return before(deadline);
}
bool capture_slot(SlotRead& s,std::wstring_view expected,DWORD cap,ULONGLONG deadline){
 // Whole owning ledger has checked distinct actual handles before touching
 // the independently opened reader's own file position.
 if(!s.raw.empty()||!stable_slot(s,expected,cap,deadline)||
    !read_own_file(s.reader,s.originally_seen.length,s.raw,deadline)||
    !stable_slot(s,expected,cap,deadline))return false;
 std::string repeated;
 return read_own_file(s.reader,s.originally_seen.length,repeated,deadline)&&repeated==s.raw&&
   stable_slot(s,expected,cap,deadline);
}
struct JournalRead {
 HANDLE inherited_handle=nullptr,first=nullptr,second=nullptr;
 Observation inherited_observed{},observed{};
 std::string raw;
};
bool open_first_journal(JournalRead& j,HANDLE directory,const FILE_ID_INFO& issued_id,
                        std::wstring_view name,ULONGLONG deadline){
 return inherited(j.inherited_handle)&&!j.first&&!j.second&&j.raw.empty()&&
   observe_file(j.inherited_handle,issued_id,false,name,kRawJournalMax,j.inherited_observed,deadline)&&
   relative_open(directory,4,j.first,true,deadline);
}
bool open_second_journal(JournalRead& j,HANDLE directory,const FILE_ID_INFO& dir_id,
                         std::wstring_view name,ULONGLONG deadline){
 if(!valid(j.first)||j.second||!j.raw.empty()||!before(deadline))return false;
 // The original guardian's actual independently selected fresh journal
 // readonly handle is inherited separately. Never read/move its shared
 // file position. Match both independently opened same relative name
 // handles to this actual inherited full ID/size plus source raw digest.
 // Real original worker/phase issuance and owner custody still mandatory.
 FILE_ID_INFO id{};
 if(!GetFileInformationByHandleEx(j.first,FileIdInfo,&id,static_cast<DWORD>(sizeof(id)))||
    id.VolumeSerialNumber!=dir_id.VolumeSerialNumber||same_file(id,dir_id)||
    !same_file(id,j.inherited_observed.id)||
    !observe_file(j.first,id,false,name,kRawJournalMax,j.observed,deadline)||
    !same_observation(j.observed,j.inherited_observed)||
    !relative_open(directory,4,j.second,true,deadline)||j.first==j.second)return false;
 return before(deadline);
}
bool observe_own_fixed_journal(JournalRead& j,std::wstring_view name,ULONGLONG deadline){
 if(!valid(j.first)||!valid(j.second)||!j.raw.empty()||!before(deadline))return false;
 const auto& id=j.observed.id;
 Observation b{};
 if(!observe_file(j.second,id,false,name,kRawJournalMax,b,deadline)||!same_observation(j.observed,b)||
    !read_own_file(j.first,j.observed.length,j.raw,deadline))return false;
 std::string second;
 Observation a2{},b2{},original{};
 return read_own_file(j.second,j.observed.length,second,deadline)&&second==j.raw&&
    observe_file(j.first,id,false,name,kRawJournalMax,a2,deadline)&&
    observe_file(j.second,id,false,name,kRawJournalMax,b2,deadline)&&
    observe_file(j.inherited_handle,id,false,name,kRawJournalMax,original,deadline)&&
    same_observation(a2,j.observed)&&same_observation(b2,j.observed)&&
    same_observation(original,j.inherited_observed)&&before(deadline);
}
std::wstring hex_digest(const wire::Digest& bytes){
 constexpr std::wstring_view digits=L"0123456789abcdef";
 std::wstring h;h.reserve(64);
 for(auto b:bytes){h.push_back(digits[b>>4]);h.push_back(digits[b&15U]);}
 return h;
}

class ChildIngress final {
 friend class FutureChildIngressIssuer;
 friend class FutureMissingOnlyIngressIssuer;
 friend class ::diagnostic_hub::windows_registration::FreshBeforeWitnessRole;
 IngressResult phase_=IngressResult::untouched;
 const ExpectedChildIngress* expected_=nullptr;
 const AdmittedMissingOnlyChannel* missing_only_=nullptr; // same original retained independently issued owner.
 ULONGLONG deadline_=0;
 DWORD own_pid_=0,calling_thread_=0;
 HANDLE input_=nullptr,output_=nullptr,error_=nullptr,guardian_=nullptr;
 HANDLE snapshot_first_=nullptr,snapshot_last_=nullptr,self_token_=nullptr,guardian_token_=nullptr,unexpected_thread_token_=nullptr;
 FILETIME guardian_birth_{},own_birth_{};
 wire::Frame frame_{};
 HANDLE directory_=nullptr,source_root_handle_=nullptr,active_root_handle_=nullptr;
 Observation directory_observed_{};
 std::wstring captured_maintenance_,captured_source_root_,captured_active_root_,captured_package_;
 std::array<SlotRead,3> slots_{};
 JournalRead original_journal_;
 std::array<HANDLE,4> unexpected_fence_{};
 bool recheck_attempted_=false,before_role_started_=false,before_role_refused_=false;
 ImageRead own_image_,guardian_image_;
 FreshPackageRead package_read_; // owns exact separate fresh source/active file read handles.
 GenerationDigestLedger metadata_crypto_;
 GenerationHex projection_sha_{},lock_sha_{},intent_sha_{},fence_sha_{},original_journal_sha_{};
 std::optional<GenerationIntentProjection> intent_;
 std::optional<JournalSelectionV1> projection_;
 std::optional<freshj::CorrelatedFresh> original_fresh_;
 IngressResult refusal(){
  if(before_role_started_)before_role_refused_=true;
  phase_=IngressResult::retained_unknown;return phase_;
 }
 bool all_distinct() const{
  std::array<HANDLE,48> known{};std::size_t n=0;
  const auto add=[&](HANDLE h){
   if(!h)return true;if(!valid(h)||n==known.size())return false;
   for(std::size_t i=0;i<n;++i)if(known[i]==h)return false;
   known[n++]=h;return true;
  };
  for(const auto& slot:slots_)if(!add(slot.inherited_handle)||!add(slot.reader))return false;
  for(const auto h:unexpected_fence_)if(!add(h))return false;
  if(!add(source_root_handle_)||!add(active_root_handle_)||!add(original_journal_.inherited_handle))return false;
  for(const auto& file:package_read_.files)if(!add(file.first)||!add(file.second))return false;
  return add(input_)&&add(output_)&&add(error_)&&add(guardian_)&&add(snapshot_first_)&&
    add(snapshot_last_)&&add(self_token_)&&add(guardian_token_)&&add(unexpected_thread_token_)&&
    add(directory_)&&add(original_journal_.first)&&add(original_journal_.second)&&
    add(own_image_.file)&&add(guardian_image_.file);
 }
 bool no_impersonation(){
  if(!before(deadline_)||unexpected_thread_token_||GetCurrentThreadId()!=calling_thread_)return false;
  const BOOL ok=OpenThreadToken(GetCurrentThread(),TOKEN_QUERY,TRUE,&unexpected_thread_token_);
  const DWORD err=ok?ERROR_SUCCESS:GetLastError();
  return !ok&&!unexpected_thread_token_&&err==ERROR_NO_TOKEN&&before(deadline_);
 }
 bool missing_channel_header_exact(const wire::Header& header)const{
  if(!wire::missing_before(header.role))return missing_only_==nullptr;
  if(!missing_only_)return false;
  const auto& a=*missing_only_;
  return a.owner_==this&&a.classification_&&a.child_pid_&&a.child_pid_==own_pid_&&
    own_pid_==GetCurrentProcessId()&&a.thread_&&a.thread_==calling_thread_&&a.thread_==GetCurrentThreadId()&&
    a.guardian_pid_&&a.guardian_pid_!=own_pid_&&a.guardian_pid_==header.parent_pid&&
    (a.guardian_birth_low_||a.guardian_birth_high_)&&a.guardian_birth_low_==header.birth_low&&
    a.guardian_birth_high_==header.birth_high&&a.session_&&a.session_==header.session&&
    a.deadline_&&a.deadline_==header.deadline&&a.deadline_<=deadline_&&
    wire::nonzero(a.challenge_)&&a.challenge_==header.challenge&&before(a.deadline_);
 }
 bool missing_channel_exact()const{
  return missing_channel_header_exact(frame_.header)&&
    (!missing_only_||(deadline_==missing_only_->deadline_&&
       (!expected_||expected_->missing_only_==missing_only_)));
 }
 bool expected_scope(const ExpectedChildIngress& e){
  return e.missing_only_==missing_only_&&missing_channel_exact()&&
    wire::slot_count(e.role_)&&plain_absolute(e.package_)&&
    plain_absolute(e.root_)&&maintenance_matches_parent(e.root_,e.maintenance_)&&
    same_file(e.maintenance_id_,e.maintenance_id_)&&valid_image_pin(e.self_)&&valid_image_pin(e.guardian_)&&
    same_text(e.self_.path,e.package_+L"\\"+std::wstring(wire::fixed_image(e.role_)))&&
    same_text(e.guardian_.path,e.package_+L"\\DiagnosticHub-RegistrationGuardian.exe")&&
    !same_file(e.self_.identity,e.guardian_.identity)&&!same_file(e.self_.identity,e.maintenance_id_)&&
    !same_file(e.guardian_.identity,e.maintenance_id_)&&
    e.self_.identity.VolumeSerialNumber==e.guardian_.identity.VolumeSerialNumber&&
    generation_account(e.account_)&&e.session_&&valid(e.source_root_.borrowed)&&valid(e.active_root_.borrowed)&&
    !same_file(e.source_root_.identity,e.active_root_.identity)&&
    !same_file(e.source_root_.identity,e.maintenance_id_)&&!same_file(e.active_root_.identity,e.maintenance_id_)&&
    same_text(e.active_root_.name,e.root_)&&
    same_text(e.package_,e.source_root_.name+L"\\resources\\setup-native")&&
    same_file(e.original_journal_id_,e.original_journal_id_)&&
    pkg::exact_lower_hex(e.source_commit_,40)&&wire::nonzero(e.original_descriptor_sha_)&&
    e.original_descriptor_bytes_&&e.original_descriptor_bytes_<=wire::DescriptorMax&&
    e.fresh_.authenticated_account==e.account_&&
    e.fresh_.root==e.root_&&generation_digest(e.fresh_.candidate_digest)&&version_text(e.fresh_.candidate_version)&&
    generation_digest(e.fresh_.original_raw_sha256)&&e.fresh_.candidate_activated_at;
 }
 bool frame_once(wire::Role selected){
  input_=GetStdHandle(STD_INPUT_HANDLE);output_=GetStdHandle(STD_OUTPUT_HANDLE);error_=GetStdHandle(STD_ERROR_HANDLE);
  if(!all_distinct()||!valid(input_)||!valid(output_)||!valid(error_)||
     GetFileType(input_)!=FILE_TYPE_PIPE||GetFileType(output_)!=FILE_TYPE_PIPE||
     GetFileType(error_)!=FILE_TYPE_PIPE||!before(deadline_))return false;
  std::array<unsigned char,wire::FrameMax> data{};wire::Header first{};
  if(!read_pipe_exact(input_,data.data(),wire::HeaderBytes,deadline_)||
     !wire::parse_header(data.data(),wire::HeaderBytes,selected,GetTickCount64(),first)||
     first.deadline>deadline_||!missing_channel_header_exact(first))return false;
  deadline_=first.deadline; // the earlier exact parent deadline; never enlarge.
  const auto rest=first.slots*wire::SlotBytes+first.body;
  if(rest>data.size()-wire::HeaderBytes||!read_pipe_exact(input_,data.data()+wire::HeaderBytes,rest,deadline_)||
     !pipe_eof(input_,deadline_)||
     !wire::parse_complete(data.data(),wire::HeaderBytes+rest,selected,GetTickCount64(),frame_)||
     frame_.header.deadline!=deadline_||!missing_channel_exact())return false;
  guardian_=reinterpret_cast<HANDLE>(static_cast<std::uintptr_t>(frame_.header.guardian_process));
  directory_=reinterpret_cast<HANDLE>(static_cast<std::uintptr_t>(frame_.slots[0].value));
  source_root_handle_=reinterpret_cast<HANDLE>(static_cast<std::uintptr_t>(frame_.slots[4].value));
  active_root_handle_=reinterpret_cast<HANDLE>(static_cast<std::uintptr_t>(frame_.slots[5].value));
  original_journal_.inherited_handle=reinterpret_cast<HANDLE>(static_cast<std::uintptr_t>(frame_.slots[6].value));
  for(std::size_t i=1;i<=registration_slot_count();++i)
   slots_[i-1].inherited_handle=reinterpret_cast<HANDLE>(static_cast<std::uintptr_t>(frame_.slots[i].value));
  if(!all_distinct()||!inherited(guardian_)||!inherited(directory_)||!inherited(source_root_handle_)||
     !inherited(active_root_handle_)||!inherited(original_journal_.inherited_handle))return false;
  for(std::size_t i=1;i<=registration_slot_count();++i)
   if(!inherited(slots_[i-1].inherited_handle))return false;
  return before(deadline_);
 }
 std::size_t registration_slot_count() const{return wire::before_only(frame_.header.role)?2:3;}
 bool observe_inherited_directory_name(HANDLE h,const wire::PhysicalId& selected,std::wstring& result){
  if(!inherited(h)||!result.empty()||!before(deadline_)||!exact_file(h,native_id(selected),true))return false;
  std::array<wchar_t,32768> raw{};
  const DWORD size=GetFinalPathNameByHandleW(h,raw.data(),static_cast<DWORD>(raw.size()),FILE_NAME_NORMALIZED|VOLUME_NAME_DOS);
  if(!size||size>=raw.size()||size<5||!before(deadline_))return false;
  const std::wstring_view full(raw.data(),size);
  if(full.substr(0,4)!=L"\\\\?\\"||!plain_absolute(full.substr(4)))return false;
  result.assign(full.substr(4));Observation observed{};
  return observe_file(h,native_id(selected),true,result,0,observed,deadline_)&&before(deadline_);
 }
 bool capture_root_names(){
  // Actual inherited directory name/ID observation only. The independently
  // admitted original worker's physical root/ancestor/owner/package scope
  // is mandatory. No path is opened merely because a frame names it.
  if(!observe_inherited_directory_name(directory_,frame_.slots[0].identity,captured_maintenance_)||
     !observe_inherited_directory_name(source_root_handle_,frame_.slots[4].identity,captured_source_root_)||
     !observe_inherited_directory_name(active_root_handle_,frame_.slots[5].identity,captured_active_root_)||
     !maintenance_matches_parent(captured_active_root_,captured_maintenance_))return false;
  captured_package_=captured_source_root_+L"\\resources\\setup-native";
  const auto own=captured_package_+L"\\"+std::wstring(wire::fixed_image(frame_.header.role));
  const auto parent=captured_package_+L"\\DiagnosticHub-RegistrationGuardian.exe";
  // Actual own/parent named image path corroboration from held process
  // identity, no arbitrary path opening or source/package truth inferred.
  return GetProcessId(guardian_)==frame_.header.parent_pid&&
    process_name(GetCurrentProcess(),own,deadline_)&&process_name(guardian_,parent,deadline_)&&before(deadline_);
 }
 bool frame_matches(const ExpectedChildIngress& e){
  const std::wstring source_commit(frame_.header.source_commit.begin(),frame_.header.source_commit.end());
  return missing_channel_exact()&&e.missing_only_==missing_only_&&frame_.header.role==e.role_&&frame_.header.deadline==deadline_&&frame_.header.session==e.session_&&
     frame_.header.image_sha256==e.self_.sha256&&wire::same_id(frame_.header.image,wire_id(e.self_.identity))&&
     frame_.header.image_bytes==e.self_.length&&frame_.header.guardian_image_bytes==e.guardian_.length&&
     frame_.header.guardian_image_sha256==e.guardian_.sha256&&
     wire::same_id(frame_.header.guardian_image,wire_id(e.guardian_.identity))&&
     wire::same_id(frame_.slots[0].identity,wire_id(e.maintenance_id_))&&
     source_root_handle_==e.source_root_.borrowed&&active_root_handle_==e.active_root_.borrowed&&
     wire::same_id(frame_.slots[4].identity,wire_id(e.source_root_.identity))&&
     wire::same_id(frame_.slots[5].identity,wire_id(e.active_root_.identity))&&
     wire::same_id(frame_.slots[6].identity,wire_id(e.original_journal_id_))&&
     same_text(captured_maintenance_,e.maintenance_)&&same_text(captured_source_root_,e.source_root_.name)&&
     same_text(captured_active_root_,e.active_root_.name)&&same_text(captured_package_,e.package_)&&
     source_commit==e.source_commit_&&
     hex_digest(frame_.header.original_journal_sha256)==e.fresh_.original_raw_sha256&&
     frame_.header.original_activated_at==e.fresh_.candidate_activated_at&&
     frame_.header.original_descriptor_sha256==e.original_descriptor_sha_&&
     frame_.header.original_descriptor_bytes==e.original_descriptor_bytes_&&
     all_distinct()&&before(deadline_);
 }
 bool check_process_pair(const ExpectedChildIngress& e,bool first){
  if(!before(deadline_)||!guardian_||GetProcessId(guardian_)!=frame_.header.parent_pid||
     frame_.header.parent_pid==own_pid_||GetCurrentProcessId()!=own_pid_||
     WaitForSingleObject(guardian_,0)!=WAIT_TIMEOUT||!before(deadline_))return false;
  FILETIME p{},pe{},pk{},pu{},s{},se{},sk{},su{};
  if(!GetProcessTimes(guardian_,&p,&pe,&pk,&pu)||!before(deadline_)||
     !GetProcessTimes(GetCurrentProcess(),&s,&se,&sk,&su)||!before(deadline_)||
     p.dwLowDateTime!=frame_.header.birth_low||p.dwHighDateTime!=frame_.header.birth_high||
     (!s.dwHighDateTime&&!s.dwLowDateTime)||CompareFileTime(&p,&s)>0)return false;
  if(first){guardian_birth_=p;own_birth_=s;}
  else if(CompareFileTime(&guardian_birth_,&p)||CompareFileTime(&own_birth_,&s))return false;
  // Query the actual inherited limited process HANDLE, never open a frame
  // PID as authority. Toolhelp parent is separate corroboration only:
  // PROC_THREAD_ATTRIBUTE_PARENT_PROCESS can designate parent identity.
  // The independently retained source-bound actual launcher ledger must
  // also verify this exact child/parent/explicit list; no claim that
  // a numeric handle, Toolhelp row or private challenge authenticates it.
  if(!process_name(guardian_,e.guardian_.path,deadline_)||
     !process_name(GetCurrentProcess(),e.self_.path,deadline_)||!before(deadline_))return false;
  return true;
 }
 bool admit_tokens(const ExpectedChildIngress& e){
  if(!before(deadline_)||self_token_||guardian_token_)return false;
  if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&self_token_)||!valid(self_token_)||
     !before(deadline_)||!OpenProcessToken(guardian_,TOKEN_QUERY,&guardian_token_)||
     !valid(guardian_token_)||!all_distinct()||!before(deadline_))return false;
  return recheck_tokens(e);
 }
 bool recheck_tokens(const ExpectedChildIngress& e){
  TokenIdentity self{},parent{};
  return before(deadline_)&&standard_token(self_token_,self)&&before(deadline_)&&
     standard_token(guardian_token_,parent)&&before(deadline_)&&same_token_identity(self,parent)&&
     self.session==e.session_&&selected_account(self)==e.account_&&no_impersonation()&&before(deadline_);
 }
 bool directory_ok(const ExpectedChildIngress& e,bool first){
  Observation now{};
  if(!observe_file(directory_,e.maintenance_id_,true,e.maintenance_,0,now,deadline_))return false;
  if(first)directory_observed_=now;
  else if(!same_observation(now,directory_observed_))return false;
  return before(deadline_);
 }
 std::wstring fixed_name(const ExpectedChildIngress& e,std::size_t index) const{
  return e.maintenance_+L"\\"+std::wstring(FixedLeaves[index]);
 }
 bool image_stable(const ImageRead& held,const ImagePin& pin){
  Observation readback{};
  return !held.hash&&!held.algorithm&&held.digest==pin.sha256&&
     observe_file(held.file,pin.identity,false,pin.path,kImageMax,readback,deadline_)&&
     same_observation(readback,held.observed)&&before(deadline_);
 }
 bool package_source_anchors(const ExpectedChildIngress& e) const{
  if(!package_read_.all_stable(deadline_)||!package_read_.correlated)return false;
  for(const auto& file:package_read_.files){
   const auto& id=file.observed.id;
   if(same_file(id,e.maintenance_id_)||same_file(id,e.source_root_.identity)||
      same_file(id,e.active_root_.identity)||same_file(id,e.self_.identity)||
      same_file(id,e.guardian_.identity)||same_file(id,original_journal_.observed.id))return false;
   for(std::size_t i=1;i<=registration_slot_count();++i)
    if(same_file(id,slots_[i-1].originally_seen.id))return false;
  }
  return before(deadline_);
 }
 bool registration_physical(const ExpectedChildIngress& e){
  if(!directory_ok(e,false)||!all_distinct())return false;
  for(std::size_t i=1;i<=registration_slot_count();++i){
   const auto cap=i==1?kLockMax:i==2?kIntentMax:kFenceMax;
   if(!stable_slot(slots_[i-1],fixed_name(e,i),cap,deadline_)||
      !wire::same_id(wire_id(slots_[i-1].originally_seen.id),frame_.slots[i].identity)||
      same_file(slots_[i-1].originally_seen.id,original_journal_.observed.id))return false;
  }
  Observation ja{},jb{},jo{};
  if(!observe_file(original_journal_.inherited_handle,e.original_journal_id_,false,
        fixed_name(e,4),kRawJournalMax,jo,deadline_)||
     !same_observation(jo,original_journal_.inherited_observed)||
     !same_observation(jo,original_journal_.observed)||
     !observe_file(original_journal_.first,original_journal_.observed.id,false,
        fixed_name(e,4),kRawJournalMax,ja,deadline_)||
     !observe_file(original_journal_.second,original_journal_.observed.id,false,
        fixed_name(e,4),kRawJournalMax,jb,deadline_)||
     !same_observation(ja,original_journal_.observed)||!same_observation(jb,original_journal_.observed)||
     same_file(original_journal_.observed.id,e.self_.identity)||
     same_file(original_journal_.observed.id,e.guardian_.identity))return false;
  return before(deadline_);
 }
 bool all_physical(const ExpectedChildIngress& e){
  return registration_physical(e)&&image_stable(own_image_,e.self_)&&
    image_stable(guardian_image_,e.guardian_)&&package_source_anchors(e)&&before(deadline_);
 }
 bool read_fixed(const ExpectedChildIngress& e){
  if(!directory_ok(e,true))return false;
  if(wire::before_only(e.role_)&&!fence_absence(directory_,unexpected_fence_[0],deadline_))return false;
  for(std::size_t i=1;i<=registration_slot_count();++i){
   const auto id=native_id(frame_.slots[i].identity);
   const auto cap=i==1?kLockMax:i==2?kIntentMax:kFenceMax;
   if(same_file(id,e.self_.identity)||same_file(id,e.guardian_.identity)||
      !prepare_slot(slots_[i-1],directory_,i,id,fixed_name(e,i),cap,deadline_)||
      !all_distinct()||!capture_slot(slots_[i-1],fixed_name(e,i),cap,deadline_)||
      !directory_ok(e,false))return false;
  }
  return open_first_journal(original_journal_,directory_,e.original_journal_id_,fixed_name(e,4),deadline_)&&all_distinct()&&
     open_second_journal(original_journal_,directory_,e.maintenance_id_,fixed_name(e,4),deadline_)&&
     all_distinct()&&observe_own_fixed_journal(original_journal_,fixed_name(e,4),deadline_)&&before(deadline_);
 }
 bool decode_correlated_bytes(const ExpectedChildIngress& e){
  if(!before(deadline_)||!metadata_crypto_.open_once()||!before(deadline_)||
     !metadata_crypto_.sha256(frame_.journal,projection_sha_)||!before(deadline_)||
     generation_hex_view(projection_sha_)!=std::wstring_view(hex_digest(frame_.header.journal_sha256))||
     !metadata_crypto_.sha256(slots_[0].raw,lock_sha_)||!before(deadline_)||
     !metadata_crypto_.sha256(slots_[1].raw,intent_sha_)||!before(deadline_)||
     !metadata_crypto_.sha256(original_journal_.raw,original_journal_sha_)||!before(deadline_))return false;
  if(!wire::before_only(e.role_)&&
     (!metadata_crypto_.sha256(slots_[2].raw,fence_sha_)||!before(deadline_)))return false;
  if(!metadata_crypto_.close_known_once()||!before(deadline_))return false;
  projection_=decode_held_journal_selection_v1(frame_.journal);
  if(!projection_||!before(deadline_))return false;
  intent_=decode_held_generation_intent(slots_[1].raw);
  if(!intent_||!before(deadline_))return false;
  const auto& i=*intent_;const auto& j=*projection_;
  if(i.account!=e.account_||j.account!=e.account_||i.public_plan.root!=e.root_||j.root!=e.root_||
     i.public_plan.installation!=j.installation_id||i.transaction!=j.transaction_id||!before(deadline_))return false;
  original_fresh_=freshj::correlate_first_forward(original_journal_.raw,generation_hex_view(original_journal_sha_),
      e.fresh_,frame_.journal,i);
  // Actual held original journal raw is separately compared to the
  // independently selected original worker/phase/expected raw digest.
  // Only first-forward fresh candidate-active is addressed; no old
  // update/repair/remove/inverse authorization or fallback.
  return original_fresh_&&before(deadline_);
 }
 bool package_once(const ExpectedChildIngress& e){
  if(!original_fresh_||!before(deadline_)||!package_read_.bind_independently_held_roots_once(e.source_root_,
       e.active_root_,deadline_)||!all_distinct())return false;
  for(std::size_t n=0;n<package_read_.files.size();++n){
   const auto which=static_cast<PackageLeaf>(n);
   if(!package_read_.first(which,deadline_)||!all_distinct()||
      !package_read_.second(which,deadline_)||!all_distinct()||
      !package_read_.raw_once(which,deadline_))return false;
  }
  if(!package_read_.correlate_once(original_fresh_->exact_original,e.source_commit_,deadline_)||
     !package_read_.all_raw_match(deadline_)||!package_source_anchors(e))return false;
  const auto& result=*package_read_.correlated;
  const auto self=e.role_==wire::Role::writer?pkg::Member::writer:pkg::Member::witness;
  const auto& self_row=result.exact_members[static_cast<std::size_t>(self)];
  const auto& guardian_row=result.exact_members[static_cast<std::size_t>(pkg::Member::guardian)];
  // Actual source and active candidate descriptor/manifest/record/selected
  // fixed rows cross-match; actual named guardian/self file SHA read is
  // still independently performed. Original worker/addon load remains
  // separate actual source proof, not inferred from selected row pins.
  return result.descriptor_sha256==hex_digest(e.original_descriptor_sha_)&&
    result.exact_members[static_cast<std::size_t>(pkg::Member::descriptor)].bytes==e.original_descriptor_bytes_&&
    self_row.bytes==e.self_.length&&self_row.sha256==hex_digest(e.self_.sha256)&&
    guardian_row.bytes==e.guardian_.length&&guardian_row.sha256==hex_digest(e.guardian_.sha256)&&
    before(deadline_);
 }
 // Future original writer/witness issuer must retain and recheck the
 // exact same object/physical sources through actual native outcome.
 // This function cannot create any effect capability.
 [[maybe_unused]] bool recheck_retained_unqualified(){
  if(phase_!=IngressResult::observed_unqualified||!expected_||recheck_attempted_||before_role_refused_||
     !missing_channel_exact()){refusal();return false;}
  recheck_attempted_=true;phase_=IngressResult::retained_unknown;
  // std::string/other readback allocation may throw: uncertainty already
  // latched, no true/retry/previous apparent positive phase survives.
  try{
   const auto& e=*expected_;
   if(!all_physical(e)||!check_process_pair(e,false)||!recheck_tokens(e)||
      (wire::before_only(e.role_)&&!fence_absence(directory_,unexpected_fence_[2],deadline_)))
    return false;
   for(std::size_t i=1;i<=registration_slot_count();++i){
    std::string raw;auto& slot=slots_[i-1];
    if(!read_own_file(slot.reader,slot.originally_seen.length,raw,deadline_)||raw!=slot.raw)return false;
   }
   std::string a,b;
   if(!read_own_file(original_journal_.first,original_journal_.observed.length,a,deadline_)||
      !read_own_file(original_journal_.second,original_journal_.observed.length,b,deadline_)||
      a!=original_journal_.raw||b!=original_journal_.raw||!package_read_.all_raw_match(deadline_)||
      !all_physical(e)||!check_process_pair(e,false)||!recheck_tokens(e)||
      (wire::before_only(e.role_)&&!fence_absence(directory_,unexpected_fence_[3],deadline_))||
      before_role_refused_||!missing_channel_exact()||!before(deadline_))return false;
   phase_=IngressResult::observed_unqualified;return true;
  }catch(...){return false;}
 }
 // Stage 1: actual private frame/stdio/inherited-handle correlation only.
 // The role must be selected by the future fixed packaged executable
 // entrypoint, not by an arbitrary frame or public command. No expected
 // root/package or product authority is inferred here. This stage exposes
 // no path/handle to JS/public user. Only private original issuer can see
 // this actual retained channel and independently derive scope.
 IngressResult capture_channel_core_once(wire::Role selected){
  if(phase_!=IngressResult::untouched||expected_||before_role_refused_||
     (wire::missing_before(selected)!=(missing_only_!=nullptr)))return refusal();
  phase_=IngressResult::retained_unknown;
  try{
   const auto now=GetTickCount64();
   // The independently admitted missing-only absolute cap applies before
   // any initial no-impersonation/native or pipe/header operation. Never
   // replace it with a fresh window while waiting to validate the header.
   if(missing_only_){
    if(!wire::time_valid(missing_only_->deadline_,now))return refusal();
    deadline_=missing_only_->deadline_;
   }else deadline_=now+wire::ActionBudgetMs; // original v3 path.
   if(deadline_<now||!wire::slot_count(selected)||!before(deadline_))return refusal();
   calling_thread_=GetCurrentThreadId();own_pid_=GetCurrentProcessId();
   if(!calling_thread_||!own_pid_||!no_impersonation()||!frame_once(selected)||!capture_root_names()||
      before_role_refused_||!missing_channel_exact()||!before(deadline_))
    return refusal();
   phase_=IngressResult::channel_captured_unqualified;return phase_;
  }catch(...){return refusal();}
 }
 [[maybe_unused]] IngressResult capture_channel_once(wire::Role selected){
  // Original role selection deliberately rejects the new v4 class.
  if(wire::missing_before(selected)||missing_only_)return refusal();
  return capture_channel_core_once(selected);
 }
 [[maybe_unused]] IngressResult capture_missing_channel_once(const AdmittedMissingOnlyChannel& admitted){
  if(phase_!=IngressResult::untouched||expected_||missing_only_||before_role_refused_||
     admitted.owner_!=this||!admitted.classification_||!wire::time_valid(admitted.deadline_,GetTickCount64())||
     !admitted.child_pid_||admitted.child_pid_!=GetCurrentProcessId()||!admitted.thread_||
     admitted.thread_!=GetCurrentThreadId()||!wire::nonzero(admitted.challenge_))return refusal();
  // One original retained independently issued source classification. No
  // alternate parser, frame-selected role or fallback to legacy before.
  missing_only_=&admitted;
  return capture_channel_core_once(wire::Role::missing_before_witness);
 }
 // Stage 2: only the actual private original issuer can supply separately
 // admitted original/active roots, source manifest authority, exact
 // original fresh journal/worker context and package member pins.
 // This body proves actual fixed named file and byte correlation, but
 // never authenticates a made-up issuer or grants a writer/witness effect.
 IngressResult bind_scope_core_once(const ExpectedChildIngress& e){
  if(phase_!=IngressResult::channel_captured_unqualified||expected_||before_role_refused_||
     e.missing_only_!=missing_only_||wire::missing_before(e.role_)!=(missing_only_!=nullptr)||
     !missing_channel_exact())return refusal();
  phase_=IngressResult::retained_unknown;expected_=&e;
  try{
   if(!before(deadline_)||!expected_scope(e)||!frame_matches(e)||
      !open_parent_snapshot(snapshot_first_,deadline_)||!all_distinct()||
      !current_parent_once(snapshot_first_,own_pid_,frame_.header.parent_pid,deadline_)||
      !check_process_pair(e,true)||!admit_tokens(e)||!read_fixed(e)||!registration_physical(e)||
      !decode_correlated_bytes(e)||!registration_physical(e)||!package_once(e))return refusal();
   if(!open_named_image_once(e.self_,own_image_,deadline_)||!all_distinct()||
      !hash_named_image_once(e.self_,own_image_,deadline_)||
      !open_named_image_once(e.guardian_,guardian_image_,deadline_)||!all_distinct()||
      !hash_named_image_once(e.guardian_,guardian_image_,deadline_)||
      !check_process_pair(e,false)||!all_physical(e))return refusal();
   if(!open_parent_snapshot(snapshot_last_,deadline_)||!all_distinct()||
      !current_parent_once(snapshot_last_,own_pid_,frame_.header.parent_pid,deadline_)||
      !all_physical(e)||!check_process_pair(e,false)||!recheck_tokens(e)||
      (wire::before_only(e.role_)&&!fence_absence(directory_,unexpected_fence_[1],deadline_))||
      before_role_refused_||!missing_channel_exact()||!before(deadline_))return refusal();
   // No registry effect, no private effect-capability constructor. Actual
   // original guard/root/worker/lock, full canonical fence/ordinary
   // registry, original package loaded/issuer and terminal evidence held.
   phase_=IngressResult::observed_unqualified;return phase_;
  }catch(...){return refusal();}
 }
 [[maybe_unused]] IngressResult bind_scope_once(const ExpectedChildIngress& e){
  if(missing_only_||e.missing_only_||wire::missing_before(e.role_))return refusal();
  return bind_scope_core_once(e);
 }
 [[maybe_unused]] IngressResult bind_missing_scope_once(const ExpectedChildIngress& e,const AdmittedMissingOnlyChannel& admitted){
  if(missing_only_!=&admitted||e.missing_only_!=&admitted||!wire::missing_before(e.role_)||
     !missing_channel_exact())return refusal();
  return bind_scope_core_once(e);
 }
public:
 ChildIngress()=default;
 ChildIngress(const ChildIngress&)=delete;ChildIngress&operator=(const ChildIngress&)=delete;
 // No destructor or implicit retirement; future exact original caller
 // retains this object and admitted physical owner until independently
 // verified process/stream/child ordinary terminal closure.
};
} // namespace
} // namespace diagnostic_hub::windows_registration::guardian_child_ingress
