// Dormant compile-only feasibility core. No wmain, no product caller, no
// directory acquisition, lock acquisition, account or registry operation.
// User-mode NtCreateFile documented in winternl.h; never invoke this draft
// without admitted local NTFS root, ordinary SID and independently held lock.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <winternl.h>
#include <array>
#include <algorithm>
#include <cstring>
#include <cstdint>
namespace hub_intent_slot_dormant {
constexpr wchar_t FixedLeaf[]=L"registration-intent.json";
constexpr ULONG CreateFresh=2, OpenExisting=1; // FILE_CREATE, FILE_OPEN
constexpr ULONG Created=2, Opened=1;          // FILE_CREATED, FILE_OPENED
constexpr ULONG SyncNonAlert=0x20, NonDirectory=0x40, OpenReparse=0x00200000;
constexpr DWORD MaxBytes=65536;
struct Identity {
 FILE_ID_INFO id{};
 FILE_STANDARD_INFO standard{};
 FILE_ATTRIBUTE_TAG_INFO tags{};
};
bool observe(HANDLE h,bool dir,Identity&v){
 if(!h||h==INVALID_HANDLE_VALUE||GetFileType(h)!=FILE_TYPE_DISK)return false;
 if(!GetFileInformationByHandleEx(h,FileIdInfo,&v.id,static_cast<DWORD>(sizeof(v.id)))||
    !GetFileInformationByHandleEx(h,FileStandardInfo,&v.standard,static_cast<DWORD>(sizeof(v.standard)))||
    !GetFileInformationByHandleEx(h,FileAttributeTagInfo,&v.tags,static_cast<DWORD>(sizeof(v.tags))))return false;
 const bool attrDir=(v.tags.FileAttributes&FILE_ATTRIBUTE_DIRECTORY)!=0;
 if((v.tags.FileAttributes&FILE_ATTRIBUTE_REPARSE_POINT)!=0||v.standard.DeletePending||
    attrDir!=dir||(v.standard.Directory!=FALSE)!=dir)return false;
 if(!dir&&(v.standard.NumberOfLinks!=1||v.standard.EndOfFile.QuadPart<0||v.standard.EndOfFile.QuadPart>static_cast<LONGLONG>(MaxBytes)))return false;
 BYTE nonzero=0;for(BYTE b:v.id.FileId.Identifier)nonzero=static_cast<BYTE>(nonzero|b);
 return nonzero!=0;
}
bool same(const Identity&a,const Identity&b){
 return a.id.VolumeSerialNumber==b.id.VolumeSerialNumber&&
    std::memcmp(a.id.FileId.Identifier,b.id.FileId.Identifier,sizeof(a.id.FileId.Identifier))==0;
}
bool sameFile(const Identity&a,const Identity&b){
 return same(a,b)&&a.standard.NumberOfLinks==1&&b.standard.NumberOfLinks==1&&
   a.standard.EndOfFile.QuadPart==b.standard.EndOfFile.QuadPart;
}
// Holds references only; cannot establish that directory came from documented
// preceding NtCreateFile, its ancestry or exact lock/account authority.
// Must be provided by a future independently qualified anchor provider.
struct Anchors {HANDLE directory=nullptr,lock=nullptr;Identity directoryId{},lockId{};};
bool anchorsStable(const Anchors&a){
 Identity directory{},lock{};
 return observe(a.directory,true,directory)&&observe(a.lock,false,lock)&&
   same(directory,a.directoryId)&&sameFile(lock,a.lockId)&&!same(directory,lock)&&
   directory.id.VolumeSerialNumber==lock.id.VolumeSerialNumber;
}
struct Custody {
 HANDLE writer=nullptr,reader=nullptr;
 Identity written{};
 std::array<BYTE,MaxBytes> sealed{};DWORD sealedLength=0;
 bool started=false,verified=false;
 // no destructor, no implicit retry or cleanup; caller must retain on uncertainty;
 // successful readback also retains both handles through a future commit boundary.
};
enum class Outcome { held_verified, held_refusal };
bool openFixed(HANDLE root,bool create,HANDLE&out){
 if(out||!root||root==INVALID_HANDLE_VALUE)return false;
 UNICODE_STRING leaf{};
 leaf.Buffer=const_cast<PWSTR>(FixedLeaf);
 leaf.Length=static_cast<USHORT>((sizeof(FixedLeaf)/sizeof(wchar_t)-1)*sizeof(wchar_t));
 leaf.MaximumLength=static_cast<USHORT>(sizeof(FixedLeaf));
 OBJECT_ATTRIBUTES attrs{};
 attrs.Length=static_cast<ULONG>(sizeof(attrs));attrs.RootDirectory=root;attrs.ObjectName=&leaf;
 attrs.Attributes=0; // exact single literal component, no undocumented OBJ flags
 IO_STATUS_BLOCK io{};
 // Writer's share READ remains live throughout independent readback. Reader
 // must share WRITE to coexist, but writer prevents new write/delete opens.
 const ACCESS_MASK access=FILE_READ_DATA|FILE_READ_ATTRIBUTES|SYNCHRONIZE|
   (create?FILE_WRITE_DATA:0);
 const ULONG share=create?FILE_SHARE_READ:(FILE_SHARE_READ|FILE_SHARE_WRITE);
 const NTSTATUS status=NtCreateFile(&out,access,&attrs,&io,nullptr,FILE_ATTRIBUTE_NORMAL,
   share,create?CreateFresh:OpenExisting,SyncNonAlert|NonDirectory|OpenReparse,nullptr,0);
 // Retain any returned handle on unexpected status/disposition; no close/delete.
 return status==0&&io.Status==0&&out&&out!=INVALID_HANDLE_VALUE&&
    io.Information==(create?Created:Opened)&&out!=root;
}
bool writeExact(HANDLE h,const BYTE*bytes,DWORD length){
 LARGE_INTEGER zero{},position{};
 if(!SetFilePointerEx(h,zero,&position,FILE_BEGIN)||position.QuadPart!=0)return false;
 DWORD done=0;
 while(done<length){DWORD count=0;
  if(!WriteFile(h,bytes+done,length-done,&count,nullptr)||count==0||count>length-done)return false;
  done+=count;
 }
 return FlushFileBuffers(h)!=0;
}
bool readExact(HANDLE h,const BYTE*bytes,DWORD length){
 LARGE_INTEGER zero{},position{};
 if(!SetFilePointerEx(h,zero,&position,FILE_BEGIN)||position.QuadPart!=0)return false;
 std::array<BYTE,4096> scratch{};
 DWORD done=0;
 while(done<length){DWORD request=std::min(length-done,static_cast<DWORD>(scratch.size())),got=0;
  if(!ReadFile(h,scratch.data(),request,&got,nullptr)||got==0||got>request||
    std::memcmp(scratch.data(),bytes+done,got)!=0)return false;
  done+=got;
 }
 BYTE extra=0;DWORD got=0;
 return ReadFile(h,&extra,1,&got,nullptr)!=0&&got==0;
}
// Unregistered and unreachable today. Exact canonical bytes must originate
// from admitted intent codec; this core cannot confer lock or mutation authority.
Outcome prepareFixedSlot(Custody&c,const Anchors&a,const BYTE*bytes,DWORD length){
 if(c.started||c.writer||c.reader||!bytes||length==0||length>MaxBytes)return Outcome::held_refusal;
 c.started=true;
 std::memcpy(c.sealed.data(),bytes,length);c.sealedLength=length;
 if(!anchorsStable(a))return Outcome::held_refusal;
 if(!openFixed(a.directory,true,c.writer)||c.writer==a.lock)return Outcome::held_refusal;
 Identity initial{},after{};
 if(!observe(c.writer,false,initial)||initial.standard.EndOfFile.QuadPart!=0||
    initial.id.VolumeSerialNumber!=a.directoryId.id.VolumeSerialNumber||
    same(initial,a.directoryId)||same(initial,a.lockId))return Outcome::held_refusal;
 if(!writeExact(c.writer,c.sealed.data(),c.sealedLength)||!observe(c.writer,false,after)||
    !same(initial,after)||after.standard.EndOfFile.QuadPart!=static_cast<LONGLONG>(length)||!anchorsStable(a))return Outcome::held_refusal;
 if(!openFixed(a.directory,false,c.reader)||c.reader==c.writer||c.reader==a.lock)return Outcome::held_refusal;
 Identity first{},last{},writerLast{};
 if(!observe(c.reader,false,first)||!sameFile(after,first)||!readExact(c.reader,c.sealed.data(),c.sealedLength)||
    !observe(c.reader,false,last)||!sameFile(first,last)||!observe(c.writer,false,writerLast)||
    !sameFile(last,writerLast)||!anchorsStable(a))return Outcome::held_refusal;
 c.written=writerLast;c.verified=true;
 return Outcome::held_verified; // NOT retired, writer still denies new write/delete
}
// No closure/retirement or commit entrypoint provided. Explicit independent
// named readback under same retained anchors and product custody is still held.
}
