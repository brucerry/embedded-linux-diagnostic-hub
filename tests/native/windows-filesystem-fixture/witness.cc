// Independent same-account actual filesystem fixture witness.
// No writer/registry/delete/rename APIs; access requests only, never mutation.
#include "Protocol.h"
namespace fs=hub_fs_fixture;
bool observeNamed(const fs::W&name,const fs::A&bytes,const fs::Frame&frame,size_t index,
 const fs::W&expectedFinal,ULONGLONG volume){
 HANDLE h=CreateFileW(name.c_str(),fs::OrdinaryRead,fs::SlotReadShare,nullptr,OPEN_EXISTING,
    FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 FILE_ID_INFO a{},b{};fs::W actual;
 if(!fs::ordinary(h,false,a)||a.VolumeSerialNumber!=volume||!fs::frameMatches(frame,index,a)||
    !fs::final(h,actual)||actual!=expectedFinal||!fs::readExact(h,bytes)||
    !fs::ordinary(h,false,b)||!fs::same(a,b)||!fs::final(h,actual)||actual!=expectedFinal||!fs::close(h))fs::park();
 return true;
}
bool denied(const fs::W&name,DWORD requested){
 // No write, delete, truncate, set-info, or rename after this access-only OPEN_EXISTING.
 HANDLE h=CreateFileW(name.c_str(),requested,fs::FullShares,nullptr,OPEN_EXISTING,
    FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 const DWORD code=GetLastError();
 if(fs::valid(h))fs::park(); // retain unexpected acquired reference, no effect
 return h==INVALID_HANDLE_VALUE&&code==ERROR_SHARING_VIOLATION;
}
int wmain(int argc,wchar_t**argv){
 if(argc!=7)return 1;
 const fs::W profile=argv[1],sid=argv[2],nonce=argv[3],run=argv[4],pidText=argv[5],mode=argv[6];
 if(!fs::digits(pidText,10)||(mode!=L"H"&&mode!=L"W")||!fs::ordinaryProfile(profile,sid))return 1;
 ULONGLONG number=0;for(wchar_t c:pidText)number=number*10+static_cast<unsigned>(c-L'0');
 if(number>MAXDWORD||number==0)return 1;
 fs::Paths p;if(!fs::paths(profile,nonce,run,static_cast<DWORD>(number),p)||!fs::command('G'))return 1;
 fs::Frame frame{};
 if(!fs::pipeIn(frame.data.data(),static_cast<DWORD>(frame.data.size()))||frame.data[0]!=static_cast<BYTE>(mode[0]))return 1;
 HANDLE profileHandle=CreateFileW(profile.c_str(),fs::AncestorRead,fs::SlotReadShare,nullptr,OPEN_EXISTING,
    FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 HANDLE fixtureHandle=CreateFileW(p.fixture.c_str(),fs::AncestorRead,FILE_SHARE_READ,nullptr,OPEN_EXISTING,
    FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 HANDLE directory=CreateFileW(p.maintenance.c_str(),fs::AncestorRead,FILE_SHARE_READ,nullptr,OPEN_EXISTING,
    FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 FILE_ID_INFO a{},b{},d{},end{};fs::W pa,fb,dc,recheck;
 if(!fs::ordinary(profileHandle,true,a)||!fs::ordinary(fixtureHandle,true,b)||!fs::ordinary(directory,true,d)||
   a.VolumeSerialNumber!=b.VolumeSerialNumber||a.VolumeSerialNumber!=d.VolumeSerialNumber||
   !fs::final(profileHandle,pa)||!fs::final(fixtureHandle,fb)||!fs::final(directory,dc)||
   fb!=pa+L"\\HubFilesystemFixture-"+nonce||dc!=fb+L"\\.DiagnosticHub-maintenance-"+nonce.substr(0,20)||
   !fs::frameMatches(frame,0,d))fs::park();
 auto exact=[&](){return observeNamed(p.lock,p.lockBytes,frame,1,dc+L"\\lock.json",d.VolumeSerialNumber)&&
     observeNamed(p.slot,p.slotBytes,frame,2,dc+L"\\registration-intent.json",d.VolumeSerialNumber);};
 if(!exact())fs::park();
 if(mode==L"W"){
   // Child has already acknowledged the slot-reader close, and our own
   // reader was explicitly closed. Both attempts use full sharing.
   if(!denied(p.slot,FILE_WRITE_DATA)||!denied(p.slot,DELETE)||!exact())fs::park();
 }
 if(!fs::ordinary(directory,true,end)||!fs::same(d,end)||!fs::final(directory,recheck)||recheck!=dc||
    !fs::ordinary(fixtureHandle,true,end)||!fs::same(b,end)||!fs::final(fixtureHandle,recheck)||recheck!=fb||
    !fs::ordinary(profileHandle,true,end)||!fs::same(a,end)||!fs::final(profileHandle,recheck)||recheck!=pa||
    !fs::close(directory)||!fs::close(fixtureHandle)||!fs::close(profileHandle))fs::park();
 const BYTE done='V';return fs::pipeOut(&done,1)?0:1;
}
