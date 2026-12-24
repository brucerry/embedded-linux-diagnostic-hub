// Disposable filesystem-only independent witness: no CRT startup or STL.
// /GS remains enabled. The buffer-free explicit entry initializes the cookie
// before entering the noinline worker. Only explicit compiler support library
// and fixed Win32 import libraries are admitted at build time. No product call.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shellapi.h>
#include <userenv.h>
#include <sddl.h>
#include <stddef.h>
#include <stdint.h>

namespace hub_fs_witness_fixed {
constexpr DWORD FullShares=FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE;
constexpr DWORD ReadShares=FILE_SHARE_READ|FILE_SHARE_WRITE;
constexpr DWORD AncestorRead=FILE_LIST_DIRECTORY|FILE_TRAVERSE|FILE_READ_ATTRIBUTES|READ_CONTROL|SYNCHRONIZE;
constexpr DWORD OrdinaryRead=FILE_READ_DATA|FILE_READ_ATTRIBUTES|READ_CONTROL|SYNCHRONIZE;
constexpr size_t IdBytes=sizeof(ULONGLONG)+sizeof(FILE_ID_128),FrameBytes=1+3*IdBytes;
static_assert(sizeof(WCHAR)==2&&IdBytes==24&&FrameBytes==73);
struct Paths {
 WCHAR fixture[1024],maintenance[1024],lock[1024],slot[1024];
 char lockBytes[1024],slotBytes[1024];DWORD lockLength,slotLength;
};
struct Names {WCHAR profile[2048],fixture[2048],directory[2048],lock[2048],slot[2048];};
[[noreturn]] void park(){for(;;)Sleep(1000);}
bool valid(HANDLE h){return h&&h!=INVALID_HANDLE_VALUE;}
bool close(HANDLE&h){if(!valid(h)||!CloseHandle(h))return false;h=nullptr;return true;}
bool bytesEqual(const void*a,const void*b,size_t n){
 const BYTE*x=static_cast<const BYTE*>(a),*y=static_cast<const BYTE*>(b);
 for(size_t i=0;i<n;++i)if(x[i]!=y[i])return false;
 return true;
}
bool length(const WCHAR*s,size_t max,size_t&n){
 if(!s)return false;for(n=0;n<max;++n)if(s[n]==0)return true;return false;
}
bool wideEqual(const WCHAR*a,const WCHAR*b,size_t cap){
 size_t x=0,y=0;return length(a,cap,x)&&length(b,cap,y)&&x==y&&bytesEqual(a,b,x*sizeof(WCHAR));
}
bool append(WCHAR*dst,size_t cap,const WCHAR*src,size_t n){
 size_t at=0;if(!length(dst,cap,at)||!src||n>=cap-at)return false;
 for(size_t i=0;i<n;++i){if(src[i]==0)return false;dst[at+i]=src[i];}dst[at+n]=0;return true;
}
bool appendZ(WCHAR*dst,size_t cap,const WCHAR*src){
 size_t n=0;return length(src,cap,n)&&append(dst,cap,src,n);
}
bool appendAscii(char*dst,size_t cap,size_t&used,const char*src){
 if(!src||used>=cap)return false;
 for(size_t i=0;i<cap;++i){
  if(!src[i]){dst[used]=0;return true;}
  if(used+1>=cap)return false;dst[used++]=src[i];
 }return false;
}
bool appendAsciiWide(char*dst,size_t cap,size_t&used,const WCHAR*src,size_t n){
 if(!src||used>=cap||n>=cap-used)return false;
 for(size_t i=0;i<n;++i){if(src[i]<32||src[i]>126)return false;dst[used++]=static_cast<char>(src[i]);}
 dst[used]=0;return true;
}
bool decimal(const WCHAR*s,size_t max,size_t&n){
 if(!length(s,max+1,n)||!n||s[0]==L'0')return false;
 for(size_t i=0;i<n;++i)if(s[i]<L'0'||s[i]>L'9')return false;return true;
}
bool scope(const WCHAR*profile,const WCHAR*nonce,const WCHAR*run,const WCHAR*pid,Paths&p){
 size_t np=0,nn=0,nr=0,ni=0;
 if(!length(profile,513,np)||np<4||profile[1]!=L':'||profile[2]!=L'\\'||profile[np-1]==L'\\'||
    !length(nonce,33,nn)||nn!=32||!decimal(run,20,nr)||!decimal(pid,10,ni))return false;
 if(!((profile[0]>=L'A'&&profile[0]<=L'Z')||(profile[0]>=L'a'&&profile[0]<=L'z')))return false;
 WCHAR root[4]={profile[0],L':',L'\\',0};if(GetDriveTypeW(root)!=DRIVE_FIXED)return false;
 for(size_t i=2;i<np;++i){
  WCHAR c=profile[i];if(c<32||c==127||c==L'/'||c==L':'||c==L'*'||c==L'?'||c==L'"'||c==L'<'||c==L'>'||c==L'|')return false;
  if(c==L'\\'&&i+1<np&&profile[i+1]==L'\\')return false;
  if(c==L'\\'&&i+2<np&&profile[i+1]==L'.'&&(profile[i+2]==L'\\'||(profile[i+2]==L'.'&&(i+3==np||profile[i+3]==L'\\'))))return false;
 }
 for(size_t i=0;i<nn;++i)if(!((nonce[i]>=L'0'&&nonce[i]<=L'9')||(nonce[i]>=L'a'&&nonce[i]<=L'f')))return false;
 ULONGLONG number=0;for(size_t i=0;i<ni;++i)number=number*10+static_cast<unsigned>(pid[i]-L'0');
 if(!number||number>MAXDWORD)return false;
 if(!append(p.fixture,1024,profile,np)||!appendZ(p.fixture,1024,L"\\HubFilesystemFixture-")||!append(p.fixture,1024,nonce,nn)||
    !appendZ(p.maintenance,1024,p.fixture)||!appendZ(p.maintenance,1024,L"\\.DiagnosticHub-maintenance-")||!append(p.maintenance,1024,nonce,20)||
    !appendZ(p.lock,1024,p.maintenance)||!appendZ(p.lock,1024,L"\\lock.json")||
    !appendZ(p.slot,1024,p.maintenance)||!appendZ(p.slot,1024,L"\\registration-intent.json"))return false;
 size_t l=0,s=0;
 if(!appendAscii(p.lockBytes,1024,l,"{\"fixture\":\"lock-v1\",\"nonce\":\"")||
    !appendAsciiWide(p.lockBytes,1024,l,nonce,nn)||!appendAscii(p.lockBytes,1024,l,"\",\"run\":\"")||
    !appendAsciiWide(p.lockBytes,1024,l,run,nr)||!appendAscii(p.lockBytes,1024,l,"\",\"pid\":")||
    !appendAsciiWide(p.lockBytes,1024,l,pid,ni)||!appendAscii(p.lockBytes,1024,l,"}\n")||
    !appendAscii(p.slotBytes,1024,s,"{\"fixture\":\"slot-v1\",\"nonce\":\"")||
    !appendAsciiWide(p.slotBytes,1024,s,nonce,nn)||!appendAscii(p.slotBytes,1024,s,"\",\"run\":\"")||
    !appendAsciiWide(p.slotBytes,1024,s,run,nr)||!appendAscii(p.slotBytes,1024,s,"\"}\n"))return false;
 p.lockLength=static_cast<DWORD>(l);p.slotLength=static_cast<DWORD>(s);return l&&s;
}
bool checkedSid(const BYTE*base,DWORD n,PSID sid){
 const uintptr_t start=reinterpret_cast<uintptr_t>(base),q=reinterpret_cast<uintptr_t>(sid);
 if(!sid||q%alignof(DWORD)!=0||q<start||q-start>n||n-(q-start)<offsetof(SID,SubAuthority))return false;
 const auto*raw=reinterpret_cast<const SID*>(sid);
 return raw->SubAuthorityCount<=SID_MAX_SUB_AUTHORITIES&&
   offsetof(SID,SubAuthority)+sizeof(DWORD)*raw->SubAuthorityCount<=n-(q-start)&&IsValidSid(sid);
}
bool ordinaryProfile(const WCHAR*expected,const WCHAR*sidText){
 size_t sidLength=0;if(!length(sidText,185,sidLength)||sidLength<11)return false;
 HANDLE token=nullptr;if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token)||!valid(token))return false;
 PSID expectedSid=nullptr;bool ok=false;
 TOKEN_ELEVATION elevation{};TOKEN_ELEVATION_TYPE type{};DWORD r=0;
 alignas(void*) BYTE storage[65536];alignas(DWORD) BYTE admin[SECURITY_MAX_SID_SIZE];
 WCHAR profile[2048]{};DWORD profileLength=static_cast<DWORD>(sizeof(profile)/sizeof(profile[0]));
 do{
  if(!ConvertStringSidToSidW(sidText,&expectedSid)||!expectedSid||!IsValidSid(expectedSid)||
     !GetTokenInformation(token,TokenElevation,&elevation,static_cast<DWORD>(sizeof(elevation)),&r)||r!=sizeof(elevation)||elevation.TokenIsElevated||
     !GetTokenInformation(token,TokenElevationType,&type,static_cast<DWORD>(sizeof(type)),&r)||r!=sizeof(type)||type!=TokenElevationTypeDefault||
     !GetTokenInformation(token,TokenUser,storage,static_cast<DWORD>(sizeof(storage)),&r)||r<sizeof(TOKEN_USER)||r>sizeof(storage))break;
  const auto*u=reinterpret_cast<const TOKEN_USER*>(storage);
  if(!checkedSid(storage,r,u->User.Sid)||!EqualSid(u->User.Sid,expectedSid))break;
  if(!GetTokenInformation(token,TokenGroups,storage,static_cast<DWORD>(sizeof(storage)),&r)||r<offsetof(TOKEN_GROUPS,Groups)||r>sizeof(storage))break;
  const auto*g=reinterpret_cast<const TOKEN_GROUPS*>(storage);
  if(g->GroupCount>(r - offsetof(TOKEN_GROUPS,Groups))/sizeof(SID_AND_ATTRIBUTES))break;
  DWORD adminLength=static_cast<DWORD>(sizeof(admin));
  if(!CreateWellKnownSid(WinBuiltinAdministratorsSid,nullptr,admin,&adminLength))break;
  bool bad=false;
  for(DWORD i=0;i<g->GroupCount;++i){PSID sid=g->Groups[i].Sid;
    if(!checkedSid(storage,r,sid)||EqualSid(sid,admin)){bad=true;break;}}
  if(bad||!GetUserProfileDirectoryW(token,profile,&profileLength)||!profileLength||
     profileLength>sizeof(profile)/sizeof(profile[0]))break;
  ok=wideEqual(expected,profile,sizeof(profile)/sizeof(profile[0]));
 }while(false);
 if(expectedSid&&LocalFree(expectedSid)!=nullptr)ok=false;return close(token)&&ok;
}
bool same(const FILE_ID_INFO&a,const FILE_ID_INFO&b){return a.VolumeSerialNumber==b.VolumeSerialNumber&&
 bytesEqual(a.FileId.Identifier,b.FileId.Identifier,sizeof(a.FileId.Identifier));}
bool ordinary(HANDLE h,bool dir,FILE_ID_INFO&id){
 FILE_ATTRIBUTE_TAG_INFO tag{};FILE_STANDARD_INFO st{};WCHAR fs[64]{};
 if(!valid(h)||GetFileType(h)!=FILE_TYPE_DISK||
   !GetFileInformationByHandleEx(h,FileIdInfo,&id,static_cast<DWORD>(sizeof(id)))||
   !GetFileInformationByHandleEx(h,FileAttributeTagInfo,&tag,static_cast<DWORD>(sizeof(tag)))||
   !GetFileInformationByHandleEx(h,FileStandardInfo,&st,static_cast<DWORD>(sizeof(st)))||
   !GetVolumeInformationByHandleW(h,nullptr,0,nullptr,nullptr,nullptr,fs,64))return false;
 BYTE nz=0;for(size_t i=0;i<sizeof(id.FileId.Identifier);++i)nz=static_cast<BYTE>(nz|id.FileId.Identifier[i]);
 return nz&&id.VolumeSerialNumber&&!st.DeletePending&&((st.Directory!=FALSE)==dir)&&
   (((tag.FileAttributes&FILE_ATTRIBUTE_DIRECTORY)!=0)==dir)&&!(tag.FileAttributes&FILE_ATTRIBUTE_REPARSE_POINT)&&
   (dir||st.NumberOfLinks==1)&&wideEqual(fs,L"NTFS",64);
}
bool final(HANDLE h,WCHAR*out,DWORD cap){
 DWORD n=GetFinalPathNameByHandleW(h,out,cap,VOLUME_NAME_GUID|FILE_NAME_NORMALIZED);
 size_t actual=0;return n&&n<cap&&length(out,cap,actual)&&actual==n;
}
bool frameMatch(const BYTE*frame,size_t i,const FILE_ID_INFO&id){
 if(i>2)return false;const BYTE*b=frame+1+i*IdBytes;
 return bytesEqual(b,&id.VolumeSerialNumber,sizeof(id.VolumeSerialNumber))&&
   bytesEqual(b+sizeof(id.VolumeSerialNumber),id.FileId.Identifier,sizeof(id.FileId.Identifier));
}
bool input(BYTE*b,DWORD n){DWORD done=0;while(done<n){DWORD got=0;if(!ReadFile(GetStdHandle(STD_INPUT_HANDLE),b+done,n-done,&got,nullptr)||!got||got>n-done)return false;done+=got;}return true;}
bool inputEof(){BYTE b=0;DWORD got=0;SetLastError(ERROR_SUCCESS);const BOOL result=ReadFile(GetStdHandle(STD_INPUT_HANDLE),&b,1,&got,nullptr);
 const DWORD error=GetLastError();return got==0&&(result||error==ERROR_BROKEN_PIPE);}
bool marker(){const BYTE value='V';DWORD n=0;return WriteFile(GetStdHandle(STD_OUTPUT_HANDLE),&value,1,&n,nullptr)&&n==1;}
bool readExact(HANDLE h,const char*bytes,DWORD n){
 LARGE_INTEGER z{},at{};BYTE actual[1024];DWORD got=0;
 return n>0&&n<sizeof(actual)&&SetFilePointerEx(h,z,&at,FILE_BEGIN)&&at.QuadPart==0&&
   ReadFile(h,actual,n,&got,nullptr)&&got==n&&bytesEqual(actual,bytes,n)&&
   ReadFile(h,actual,1,&got,nullptr)&&got==0;
}
bool named(const WCHAR*path,const WCHAR*expected,const char*bytes,DWORD n,const BYTE*frame,size_t i,ULONGLONG volume){
 HANDLE h=CreateFileW(path,OrdinaryRead,ReadShares,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 FILE_ID_INFO a{},b{};WCHAR actual[2048]{};
 if(!ordinary(h,false,a)||a.VolumeSerialNumber!=volume||!frameMatch(frame,i,a)||!final(h,actual,2048)||
    !wideEqual(actual,expected,2048)||!readExact(h,bytes,n)||!ordinary(h,false,b)||!same(a,b)||
    !final(h,actual,2048)||!wideEqual(actual,expected,2048)||!close(h))park();
 return true;
}
bool denied(const WCHAR*name,DWORD requested){
 HANDLE h=CreateFileW(name,requested,FullShares,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 const DWORD error=GetLastError();
 if(valid(h))park(); // never use/close an unexpected acquired reference on uncertainty
 return h==INVALID_HANDLE_VALUE&&error==ERROR_SHARING_VIOLATION;
}
bool directorySame(HANDLE h,const FILE_ID_INFO&id,const WCHAR*expected){
 FILE_ID_INFO a{};WCHAR actual[2048]{};
 return ordinary(h,true,a)&&same(a,id)&&final(h,actual,2048)&&wideEqual(actual,expected,2048);
}
__declspec(noinline) DWORD witness(){
 size_t commandLength=0;const WCHAR*cmd=GetCommandLineW();
 if(!length(cmd,4096,commandLength)||!commandLength)return 1;
 int argc=0;LPWSTR*argv=CommandLineToArgvW(cmd,&argc);if(!argv)return 1;
 Paths p{};Names names{};BYTE frame[FrameBytes]{},go=0;
 size_t modeLen=0;
 if(argc!=7||!length(argv[6],2,modeLen)||modeLen!=1||(argv[6][0]!=L'H'&&argv[6][0]!=L'W')||
    !ordinaryProfile(argv[1],argv[2])||!scope(argv[1],argv[3],argv[4],argv[5],p)||
    !input(&go,1)||go!='G'||!input(frame,static_cast<DWORD>(FrameBytes))||!inputEof()||frame[0]!=static_cast<BYTE>(argv[6][0])){
   if(LocalFree(argv)!=nullptr)park();return 1;
 }
 const bool writerOnly=argv[6][0]==L'W';
 HANDLE profile=CreateFileW(argv[1],AncestorRead,ReadShares,nullptr,OPEN_EXISTING,FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 HANDLE fixture=CreateFileW(p.fixture,AncestorRead,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 HANDLE directory=CreateFileW(p.maintenance,AncestorRead,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
 FILE_ID_INFO a{},b{},d{};WCHAR actual[2048]{};
 if(!ordinary(profile,true,a)||!ordinary(fixture,true,b)||!ordinary(directory,true,d)||
   a.VolumeSerialNumber!=b.VolumeSerialNumber||a.VolumeSerialNumber!=d.VolumeSerialNumber||
   same(a,b)||same(a,d)||same(b,d)||!final(profile,names.profile,2048)||
   !appendZ(names.fixture,2048,names.profile)||!appendZ(names.fixture,2048,L"\\HubFilesystemFixture-")||
   !append(names.fixture,2048,argv[3],32)||!final(fixture,actual,2048)||!wideEqual(actual,names.fixture,2048)||
   !appendZ(names.directory,2048,names.fixture)||!appendZ(names.directory,2048,L"\\.DiagnosticHub-maintenance-")||
   !append(names.directory,2048,argv[3],20)||!final(directory,actual,2048)||!wideEqual(actual,names.directory,2048)||
   !frameMatch(frame,0,d)||
   !appendZ(names.lock,2048,names.directory)||!appendZ(names.lock,2048,L"\\lock.json")||
   !appendZ(names.slot,2048,names.directory)||!appendZ(names.slot,2048,L"\\registration-intent.json"))park();
 if(LocalFree(argv)!=nullptr)park();argv=nullptr;
 if(!named(p.lock,names.lock,p.lockBytes,p.lockLength,frame,1,d.VolumeSerialNumber)||
    !named(p.slot,names.slot,p.slotBytes,p.slotLength,frame,2,d.VolumeSerialNumber))park();
 if(writerOnly){
  if(!denied(p.slot,FILE_WRITE_DATA)||!denied(p.slot,DELETE)||
    !named(p.lock,names.lock,p.lockBytes,p.lockLength,frame,1,d.VolumeSerialNumber)||
    !named(p.slot,names.slot,p.slotBytes,p.slotLength,frame,2,d.VolumeSerialNumber))park();
 }
 if(!directorySame(directory,d,names.directory)||!directorySame(fixture,b,names.fixture)||!directorySame(profile,a,names.profile)||
    !close(directory)||!close(fixture)||!close(profile))park();
 return marker()?0:1;
}
}
extern "C" void __cdecl __security_init_cookie(void);
extern "C" __declspec(noreturn) void WINAPI WitnessEntry(){
 __security_init_cookie();
 ExitProcess(hub_fs_witness_fixed::witness());
}
