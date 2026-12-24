// Source-only disposable hosted synthetic filesystem fixture.
// This includes exact separately compile-verified dormant sources, unchanged.
#include "Protocol.h"
#include "../windows-registration-directory-fileid-dormant.cc"
#include "../windows-registration-intent-physical-core.cc"
namespace fs=hub_fs_fixture;
namespace id=hub_intent_native_id_dormant;
namespace slot=hub_intent_slot_dormant;
using fs::W;
bool openLockRead(HANDLE directory,HANDLE&out){
 if(out)return false;
 UNICODE_STRING name{};name.Buffer=const_cast<PWSTR>(fs::LockLeaf);
 name.Length=static_cast<USHORT>(sizeof(fs::LockLeaf)-sizeof(wchar_t));name.MaximumLength=name.Length;
 OBJECT_ATTRIBUTES attrs{};attrs.Length=sizeof(attrs);attrs.RootDirectory=directory;attrs.ObjectName=&name;
 IO_STATUS_BLOCK io{};
 const NTSTATUS status=NtCreateFile(&out,fs::OrdinaryRead,&attrs,&io,nullptr,FILE_ATTRIBUTE_NORMAL,
   fs::SlotReadShare,slot::OpenExisting,slot::SyncNonAlert|slot::NonDirectory|slot::OpenReparse,nullptr,0);
 return status==0&&io.Status==0&&io.Information==slot::Opened&&fs::valid(out)&&out!=directory;
}
bool identityAndBytes(HANDLE h,const FILE_ID_INFO&expected,const fs::A&bytes){
 FILE_ID_INFO a{},b{};return fs::ordinary(h,false,a)&&fs::same(a,expected)&&fs::readExact(h,bytes)&&
 fs::ordinary(h,false,b)&&fs::same(a,b);
}
bool exactName(HANDLE h,const W&expected){W got;return fs::final(h,got)&&got==expected;}
int wmain(int argc,wchar_t**argv){
 if(argc!=5)return 1;
 const W profile=argv[1],sid=argv[2],nonce=argv[3],run=argv[4];
 fs::Paths p;
 if(!fs::ordinaryProfile(profile,sid)||!fs::paths(profile,nonce,run,GetCurrentProcessId(),p)||!fs::command('G'))return 1;
 // No scope widening or deletion; once creation attempted, preserve all
 // references and park on uncertainty until disposable runner containment.
 HANDLE profileHandle=CreateFileW(profile.c_str(),fs::AncestorRead,fs::SlotReadShare,nullptr,OPEN_EXISTING,
    FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 FILE_ID_INFO profileId{},fixtureId{},directoryId{},lockId{},slotId{};
 W profileName,fixtureName,directoryName;
 if(!fs::ordinary(profileHandle,true,profileId)||!fs::final(profileHandle,profileName))fs::park();
 if(!CreateDirectoryW(p.fixture.c_str(),nullptr))fs::park();
 HANDLE fixtureHandle=CreateFileW(p.fixture.c_str(),fs::AncestorRead,FILE_SHARE_READ,nullptr,OPEN_EXISTING,
    FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 if(!fs::ordinary(fixtureHandle,true,fixtureId)||profileId.VolumeSerialNumber!=fixtureId.VolumeSerialNumber||
    !fs::final(fixtureHandle,fixtureName)||fixtureName!=profileName+L"\\HubFilesystemFixture-"+nonce)fs::park();
 if(!CreateDirectoryW(p.maintenance.c_str(),nullptr))fs::park();
 HANDLE directory=CreateFileW(p.maintenance.c_str(),fs::AncestorRead,FILE_SHARE_READ,nullptr,OPEN_EXISTING,
    FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 if(!fs::ordinary(directory,true,directoryId)||directoryId.VolumeSerialNumber!=profileId.VolumeSerialNumber||
    !fs::final(directory,directoryName)||directoryName!=fixtureName+L"\\.DiagnosticHub-maintenance-"+nonce.substr(0,20)||
    fs::same(profileId,fixtureId)||fs::same(profileId,directoryId)||fs::same(fixtureId,directoryId))fs::park();
 HANDLE lockWriter=CreateFileW(p.lock.c_str(),fs::OrdinaryRead|FILE_WRITE_DATA,FILE_SHARE_READ,nullptr,CREATE_NEW,
    FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 if(!fs::ordinary(lockWriter,false,lockId)||lockId.VolumeSerialNumber!=directoryId.VolumeSerialNumber||
    fs::same(lockId,directoryId)||!exactName(lockWriter,directoryName+L"\\lock.json")||
    !slot::writeExact(lockWriter,reinterpret_cast<const BYTE*>(p.lockBytes.data()),static_cast<DWORD>(p.lockBytes.size()))||
    !identityAndBytes(lockWriter,lockId,p.lockBytes))fs::park();
 id::Custody native{};
 if(id::reopenExistingMaintenanceById(directory,directoryName,directoryId,native)!=id::Outcome::held_object_verified)fs::park();
 HANDLE lockReader=nullptr;
 if(!openLockRead(native.reopened,lockReader)||lockReader==lockWriter||!identityAndBytes(lockReader,lockId,p.lockBytes)||
    !exactName(lockReader,directoryName+L"\\lock.json"))fs::park();
 slot::Anchors anchors{};anchors.directory=native.reopened;anchors.lock=lockReader;
 if(!slot::observe(anchors.directory,true,anchors.directoryId)||!slot::observe(anchors.lock,false,anchors.lockId)||
    !fs::same(anchors.directoryId.id,directoryId)||!fs::same(anchors.lockId.id,lockId))fs::park();
 // Own exact fixture, not a general lock authority or actual intent admission.
 slot::Custody custody{};
 if(slot::prepareFixedSlot(custody,anchors,reinterpret_cast<const BYTE*>(p.slotBytes.data()),static_cast<DWORD>(p.slotBytes.size()))
       !=slot::Outcome::held_verified)fs::park();
 slotId=custody.written.id;
 auto directoryStable=[&](){FILE_ID_INFO x{},y{},z{},q{};
   return fs::ordinary(profileHandle,true,x)&&fs::same(x,profileId)&&exactName(profileHandle,profileName)&&
    fs::ordinary(fixtureHandle,true,y)&&fs::same(y,fixtureId)&&exactName(fixtureHandle,fixtureName)&&
    fs::ordinary(directory,true,z)&&fs::same(z,directoryId)&&exactName(directory,directoryName)&&
    fs::ordinary(native.reopened,true,q)&&fs::same(q,directoryId)&&exactName(native.reopened,directoryName);};
 auto sameLock=[&](){
   return identityAndBytes(lockWriter,lockId,p.lockBytes)&&exactName(lockWriter,directoryName+L"\\lock.json")&&
       identityAndBytes(lockReader,lockId,p.lockBytes)&&exactName(lockReader,directoryName+L"\\lock.json");};
 auto sameWriter=[&](){return identityAndBytes(custody.writer,slotId,p.slotBytes)&&
    exactName(custody.writer,directoryName+L"\\registration-intent.json");};
 if(!directoryStable()||!sameLock()||!sameWriter()||!identityAndBytes(custody.reader,slotId,p.slotBytes)||
    !exactName(custody.reader,directoryName+L"\\registration-intent.json"))fs::park();
 fs::Frame frame{};frame.data[0]='H';fs::frameId(frame,0,directoryId);fs::frameId(frame,1,lockId);fs::frameId(frame,2,slotId);
 // Private binary pipe, no console/log forwarding. Independent same-SID
 // witness receives frame while retained writer and reader are both live.
 if(!fs::pipeOut(frame.data.data(),static_cast<DWORD>(frame.data.size()))||!fs::command('A'))fs::park();
 if(!directoryStable()||!sameLock()||!sameWriter()||!identityAndBytes(custody.reader,slotId,p.slotBytes)||
    !fs::close(custody.reader))fs::park();
 // Reader closure acknowledged; witness #1 has closed before its ACK. Writer
 // never closed/reopened. Separate witness #2 isolates writer share denial.
 frame.data[0]='W';
 if(!fs::pipeOut(frame.data.data(),static_cast<DWORD>(frame.data.size()))||!fs::command('B')||
    !directoryStable()||!sameLock()||!sameWriter())fs::park();
 // Explicit relative named observation of same lock and slot after witness.
 HANDLE finalLock=nullptr,finalSlot=nullptr;
 if(!openLockRead(native.reopened,finalLock)||finalLock==lockReader||finalLock==lockWriter||
    !identityAndBytes(finalLock,lockId,p.lockBytes)||
    !slot::openFixed(native.reopened,false,finalSlot)||finalSlot==custody.writer||
    !identityAndBytes(finalSlot,slotId,p.slotBytes)||!directoryStable()||
    !fs::close(finalSlot)||!fs::close(finalLock)||!fs::close(custody.writer)||
    !fs::close(lockReader)||!fs::close(lockWriter)||!fs::close(native.reopened)||
    !fs::close(directory)||!fs::close(fixtureHandle)||!fs::close(profileHandle))fs::park();
 const BYTE done='D';return fs::pipeOut(&done,1)?0:1;
}
