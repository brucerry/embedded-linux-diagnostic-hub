// Dormant read-only file-ID bootstrap, never an acquisition authority.
// No entry point or product caller. Keep both handles, including on refusal.
// Input is an independently retained, qualified exact non-root maintenance
// directory; account, lock, share and named-ancestor custody remain separate.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <winternl.h>
#include <array>
#include <cstring>
#include <string_view>
#include <cstdint>
namespace hub_intent_native_id_dormant {
using View=std::wstring_view;
static_assert(sizeof(wchar_t)==2 && sizeof(ULONGLONG)==8);
constexpr ULONG OpenExisting=1,Opened=1,Directory=0x1,SyncNonAlert=0x20,ById=0x2000;
struct Observation {
 FILE_ID_INFO id{};
 BY_HANDLE_FILE_INFORMATION legacy{};
 FILE_STANDARD_INFO standard{};
 FILE_ATTRIBUTE_TAG_INFO tag{};
 std::array<wchar_t,32768> guid{},native{};
 DWORD guidLen=0,nativeLen=0;
};
bool nonzero(const FILE_ID_128&id){
 BYTE value=0;for(BYTE b:id.Identifier)value=static_cast<BYTE>(value|b);return value!=0;
}
bool snapshot(HANDLE h,Observation&o){
 if(!h||h==INVALID_HANDLE_VALUE||GetFileType(h)!=FILE_TYPE_DISK)return false;
 std::array<wchar_t,64>fs{};
 if(!GetVolumeInformationByHandleW(h,nullptr,0,nullptr,nullptr,nullptr,fs.data(),static_cast<DWORD>(fs.size()))||
    std::memcmp(fs.data(),L"NTFS",sizeof(L"NTFS"))!=0||
    !GetFileInformationByHandle(h,&o.legacy)||
    !GetFileInformationByHandleEx(h,FileIdInfo,&o.id,static_cast<DWORD>(sizeof(o.id)))||
    !GetFileInformationByHandleEx(h,FileStandardInfo,&o.standard,static_cast<DWORD>(sizeof(o.standard)))||
    !GetFileInformationByHandleEx(h,FileAttributeTagInfo,&o.tag,static_cast<DWORD>(sizeof(o.tag))))return false;
 if(!o.standard.Directory||o.standard.DeletePending||
    !(o.tag.FileAttributes&FILE_ATTRIBUTE_DIRECTORY)||(o.tag.FileAttributes&FILE_ATTRIBUTE_REPARSE_POINT)||
    !(o.legacy.dwFileAttributes&FILE_ATTRIBUTE_DIRECTORY)||(o.legacy.dwFileAttributes&FILE_ATTRIBUTE_REPARSE_POINT)||
    !o.id.VolumeSerialNumber||!o.legacy.dwVolumeSerialNumber||!nonzero(o.id.FileId)||
    (!o.legacy.nFileIndexHigh&&!o.legacy.nFileIndexLow))return false;
 o.guidLen=GetFinalPathNameByHandleW(h,o.guid.data(),static_cast<DWORD>(o.guid.size()),VOLUME_NAME_GUID|FILE_NAME_NORMALIZED);
 o.nativeLen=GetFinalPathNameByHandleW(h,o.native.data(),static_cast<DWORD>(o.native.size()),VOLUME_NAME_NT|FILE_NAME_NORMALIZED);
 if(!o.guidLen||o.guidLen>=o.guid.size()||!o.nativeLen||o.nativeLen>=o.native.size())return false;
 return !o.guid[o.guidLen]&&!o.native[o.nativeLen]&&
   View(o.guid.data(),o.guidLen).find(L'\0')==View::npos&&
   View(o.native.data(),o.nativeLen).find(L'\0')==View::npos;
}
bool same(const Observation&a,const Observation&b){
 return a.id.VolumeSerialNumber==b.id.VolumeSerialNumber&&
   std::memcmp(a.id.FileId.Identifier,b.id.FileId.Identifier,sizeof(a.id.FileId.Identifier))==0&&
   a.legacy.dwVolumeSerialNumber==b.legacy.dwVolumeSerialNumber&&
   a.legacy.nFileIndexHigh==b.legacy.nFileIndexHigh&&a.legacy.nFileIndexLow==b.legacy.nFileIndexLow;
}
bool hex(wchar_t c){return (c>=L'0'&&c<=L'9')||(c>=L'a'&&c<=L'f')||(c>=L'A'&&c<=L'F');}
bool component(View value){
 if(value.empty()||value.size()>255||value==L"."||value==L".."||value.back()==L'.'||value.back()==L' ')return false;
 for(auto c:value)if(c<32||c==127||View(L"\\/:<>|?*\"").find(c)!=View::npos)return false;
 return true;
}
bool expectedScope(const Observation&o,View expected,size_t&nativePrefix){
 const View g(o.guid.data(),o.guidLen),n(o.native.data(),o.nativeLen);
 constexpr View gp=L"\\\\?\\Volume{",np=L"\\Device\\HarddiskVolume",leaf=L".DiagnosticHub-maintenance-";
 constexpr size_t rootLength=gp.size()+38;
 if(g!=expected||g.size()<=rootLength||g.substr(0,gp.size())!=gp||
    g[rootLength-2]!=L'}'||g[rootLength-1]!=L'\\')return false;
 for(size_t i=0;i<36;++i){wchar_t c=g[gp.size()+i];
  if((i==8||i==13||i==18||i==23)?c!=L'-':!hex(c))return false;
 }
 std::array<wchar_t,rootLength+1>root{};
 std::memcpy(root.data(),g.data(),rootLength*sizeof(wchar_t));
 if(GetDriveTypeW(root.data())!=DRIVE_FIXED)return false;
 const View suffix=g.substr(rootLength);
 size_t begin=0;
 for(;;){const size_t at=suffix.find(L'\\',begin);
  const View part=suffix.substr(begin,at==View::npos?View::npos:at-begin);
  if(!component(part))return false;
  if(at==View::npos){
   if(part.size()!=leaf.size()+20||part.substr(0,leaf.size())!=leaf)return false;
   for(wchar_t c:part.substr(leaf.size()))if(!((c>=L'0'&&c<=L'9')||(c>=L'a'&&c<=L'f')))return false;
   break;
  }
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
struct Custody {HANDLE reopened=nullptr;bool attempted=false,verified=false;};
enum class Outcome {held_object_verified,held_refusal};
// Exact documented NTFS binary 8-byte legacy file reference after the native
// volume prefix. Never append an ordinary path or synthesize a root-only name.
Outcome reopenExistingMaintenanceById(HANDLE retained,View expectedCanonicalGuidPath,
    const FILE_ID_INFO& independentlyExpected,Custody&c){
 if(c.attempted||c.reopened||c.verified)return Outcome::held_refusal;
 c.attempted=true;
 Observation before{},again{},after{};size_t prefix=0,oldPrefix=0,newPrefix=0;
 if(!snapshot(retained,before)||!expectedScope(before,expectedCanonicalGuidPath,prefix)||
    before.id.VolumeSerialNumber!=independentlyExpected.VolumeSerialNumber||
    std::memcmp(before.id.FileId.Identifier,independentlyExpected.FileId.Identifier,
      sizeof(before.id.FileId.Identifier))!=0)return Outcome::held_refusal;
 // Explicit Windows x64 integer representation: not a guessed conversion
 // from the wider FILE_ID_INFO value. Use legacy high and low documented API.
 const ULONGLONG ref=(static_cast<ULONGLONG>(before.legacy.nFileIndexHigh)<<32)|before.legacy.nFileIndexLow;
 std::array<wchar_t,64>binaryName{};const size_t chars=prefix+1+sizeof(ref)/sizeof(wchar_t);
 if(chars>binaryName.size())return Outcome::held_refusal;
 std::memcpy(binaryName.data(),before.native.data(),(prefix+1)*sizeof(wchar_t));
 std::memcpy(binaryName.data()+prefix+1,&ref,sizeof(ref));
 UNICODE_STRING name{};name.Buffer=binaryName.data();
 name.Length=static_cast<USHORT>(chars*sizeof(wchar_t));name.MaximumLength=name.Length;
 OBJECT_ATTRIBUTES attrs{};attrs.Length=static_cast<ULONG>(sizeof(attrs));attrs.ObjectName=&name;
 IO_STATUS_BLOCK io{};
 const ACCESS_MASK desired=FILE_LIST_DIRECTORY|FILE_TRAVERSE|FILE_READ_ATTRIBUTES|READ_CONTROL|SYNCHRONIZE;
 const NTSTATUS status=NtCreateFile(&c.reopened,desired,&attrs,&io,nullptr,FILE_ATTRIBUTE_NORMAL,
    FILE_SHARE_READ,OpenExisting,Directory|SyncNonAlert|ById,nullptr,0);
 // No close/delete/retry; uncertain returned handle remains accounted for.
 if(status!=0||io.Status!=0||io.Information!=Opened||!c.reopened||c.reopened==INVALID_HANDLE_VALUE||
    c.reopened==retained)return Outcome::held_refusal;
 if(!snapshot(c.reopened,after)||!expectedScope(after,expectedCanonicalGuidPath,newPrefix)||
    !snapshot(retained,again)||!expectedScope(again,expectedCanonicalGuidPath,oldPrefix)||
    !same(before,again)||!same(before,after)||oldPrefix!=prefix||newPrefix!=prefix||
    View(before.native.data(),before.nativeLen)!=View(again.native.data(),again.nativeLen)||
    View(before.native.data(),before.nativeLen)!=View(after.native.data(),after.nativeLen))return Outcome::held_refusal;
 c.verified=true;return Outcome::held_object_verified;
}
}
