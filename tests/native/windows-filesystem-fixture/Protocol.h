// Proof-only filesystem fixture protocol. No Hub product path or registry API.
#pragma once
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <userenv.h>
#include <sddl.h>
#include <array>
#include <string>
#include <string_view>
#include <cstring>
#include <cstdint>
#include <cstddef>

namespace hub_fs_fixture {
using W=std::wstring;
using A=std::string;
constexpr DWORD FullShares=FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE;
constexpr DWORD SlotReadShare=FILE_SHARE_READ|FILE_SHARE_WRITE;
constexpr DWORD AncestorRead=FILE_LIST_DIRECTORY|FILE_TRAVERSE|FILE_READ_ATTRIBUTES|READ_CONTROL|SYNCHRONIZE;
constexpr DWORD OrdinaryRead=FILE_READ_DATA|FILE_READ_ATTRIBUTES|READ_CONTROL|SYNCHRONIZE;
constexpr wchar_t LockLeaf[]=L"lock.json",SlotLeaf[]=L"registration-intent.json";
constexpr size_t IdentityBytes=sizeof(ULONGLONG)+sizeof(FILE_ID_128),FrameSize=1+3*IdentityBytes;
struct Frame {std::array<BYTE,FrameSize> data{};};
[[noreturn]] inline void park(){for(;;)Sleep(1000);}
inline bool valid(HANDLE h){return h&&h!=INVALID_HANDLE_VALUE;}
inline bool close(HANDLE&h){if(!valid(h)||!CloseHandle(h))return false;h=nullptr;return true;}
inline bool hexNonce(const W&n){if(n.size()!=32)return false;for(wchar_t c:n)if(!((c>=L'0'&&c<=L'9')||(c>=L'a'&&c<=L'f')))return false;return true;}
inline bool digits(const W&s,size_t max){if(s.empty()||s.size()>max||s.front()==L'0')return false;for(wchar_t c:s)if(c<L'0'||c>L'9')return false;return true;}
inline bool ascii(const W&w,A&a){a.clear();for(wchar_t c:w){if(c<32||c>126)return false;a.push_back(static_cast<char>(c));}return true;}
inline bool same(const FILE_ID_INFO&a,const FILE_ID_INFO&b){return a.VolumeSerialNumber==b.VolumeSerialNumber&&
 std::memcmp(a.FileId.Identifier,b.FileId.Identifier,sizeof(a.FileId.Identifier))==0;}
inline bool ordinary(HANDLE h,bool dir,FILE_ID_INFO&id){
 FILE_ATTRIBUTE_TAG_INFO tag{};FILE_STANDARD_INFO standard{};std::array<wchar_t,64>fs{};
 if(!valid(h)||GetFileType(h)!=FILE_TYPE_DISK||
    !GetFileInformationByHandleEx(h,FileIdInfo,&id,sizeof(id))||
    !GetFileInformationByHandleEx(h,FileAttributeTagInfo,&tag,sizeof(tag))||
    !GetFileInformationByHandleEx(h,FileStandardInfo,&standard,sizeof(standard))||
    !GetVolumeInformationByHandleW(h,nullptr,0,nullptr,nullptr,nullptr,fs.data(),static_cast<DWORD>(fs.size())))return false;
 BYTE nz=0;for(BYTE b:id.FileId.Identifier)nz=static_cast<BYTE>(nz|b);
 return nz&&id.VolumeSerialNumber&&!standard.DeletePending&&((standard.Directory!=FALSE)==dir)&&
   (((tag.FileAttributes&FILE_ATTRIBUTE_DIRECTORY)!=0)==dir)&&!(tag.FileAttributes&FILE_ATTRIBUTE_REPARSE_POINT)&&
   (dir||standard.NumberOfLinks==1)&&std::memcmp(fs.data(),L"NTFS",sizeof(L"NTFS"))==0;
}
inline bool final(HANDLE h,W&out){
 std::array<wchar_t,32768>b{};
 DWORD n=GetFinalPathNameByHandleW(h,b.data(),static_cast<DWORD>(b.size()),VOLUME_NAME_GUID|FILE_NAME_NORMALIZED);
 if(!n||n>=b.size()||b[n]||std::wstring_view(b.data(),n).find(L'\0')!=std::wstring_view::npos)return false;
 out.assign(b.data(),n);return true;
}
inline bool ordinaryProfile(const W&expected,const W&sidText){
 HANDLE token=nullptr;
 if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token)||!valid(token))return false;
 TOKEN_ELEVATION elevation{};TOKEN_ELEVATION_TYPE type{};DWORD r=0;
 alignas(void*) std::array<BYTE,65536>bytes{};alignas(void*) std::array<BYTE,65536>groups{};
 std::array<wchar_t,32768>profile{};DWORD profileLen=static_cast<DWORD>(profile.size());
 bool ok=false;PSID want=nullptr;
 do{
  if(!ConvertStringSidToSidW(sidText.c_str(),&want)||!want||!IsValidSid(want)||
   !GetTokenInformation(token,TokenElevation,&elevation,sizeof(elevation),&r)||r!=sizeof(elevation)||elevation.TokenIsElevated||
   !GetTokenInformation(token,TokenElevationType,&type,sizeof(type),&r)||r!=sizeof(type)||type!=TokenElevationTypeDefault||
   !GetTokenInformation(token,TokenUser,bytes.data(),static_cast<DWORD>(bytes.size()),&r)||r<sizeof(TOKEN_USER)||r>bytes.size())break;
  const auto*user=reinterpret_cast<const TOKEN_USER*>(bytes.data());
  uintptr_t base=reinterpret_cast<uintptr_t>(bytes.data()),p=reinterpret_cast<uintptr_t>(user->User.Sid);
  if(!p||p%alignof(DWORD)!=0||p<base||p-base>r||r-(p-base)<offsetof(SID,SubAuthority))break;
  const SID*raw=reinterpret_cast<const SID*>(user->User.Sid);
  if(raw->SubAuthorityCount>SID_MAX_SUB_AUTHORITIES||offsetof(SID,SubAuthority)+sizeof(DWORD)*raw->SubAuthorityCount>r-(p-base)||
     !IsValidSid(user->User.Sid)||!EqualSid(user->User.Sid,want))break;
  if(!GetTokenInformation(token,TokenGroups,groups.data(),static_cast<DWORD>(groups.size()),&r)||
     r<offsetof(TOKEN_GROUPS,Groups)||r>groups.size())break;
  const auto*g=reinterpret_cast<const TOKEN_GROUPS*>(groups.data());
  if(g->GroupCount>(r - offsetof(TOKEN_GROUPS,Groups))/sizeof(SID_AND_ATTRIBUTES))break;
  alignas(DWORD) std::array<BYTE,SECURITY_MAX_SID_SIZE>admin{};DWORD adminLen=static_cast<DWORD>(admin.size());
  if(!CreateWellKnownSid(WinBuiltinAdministratorsSid,nullptr,admin.data(),&adminLen))break;
  bool bad=false;const uintptr_t gbase=reinterpret_cast<uintptr_t>(groups.data());
  for(DWORD i=0;i<g->GroupCount;++i){
   PSID s=g->Groups[i].Sid;const uintptr_t q=reinterpret_cast<uintptr_t>(s);
   if(!q||q%alignof(DWORD)!=0||q<gbase||q-gbase>r||r-(q-gbase)<offsetof(SID,SubAuthority)){bad=true;break;}
   const SID*gs=reinterpret_cast<const SID*>(s);
   if(gs->SubAuthorityCount>SID_MAX_SUB_AUTHORITIES||offsetof(SID,SubAuthority)+sizeof(DWORD)*gs->SubAuthorityCount>r-(q-gbase)||
      !IsValidSid(s)||EqualSid(s,admin.data())){bad=true;break;}
  }
  if(bad||!GetUserProfileDirectoryW(token,profile.data(),&profileLen)||!profileLen||profileLen>profile.size())break;
  ok=expected==profile.data();
 }while(false);
 if(want&&LocalFree(want)!=nullptr)ok=false;
 return close(token)&&ok;
}
struct Paths {W profile,nonce,run,fixture,maintenance,lock,slot;A lockBytes,slotBytes;};
inline bool paths(const W&profile,const W&nonce,const W&run,DWORD pid,Paths&o){
 if(!hexNonce(nonce)||!digits(run,20)||!pid||profile.size()<4||profile.size()>512||
    profile[1]!=L':'||profile[2]!=L'\\'||profile.find_first_of(L"/:*?\"<>|",2)!=W::npos||
    profile.back()==L'\\'||profile.find(L"\\..\\")!=W::npos||profile.find(L"\\.\\")!=W::npos)return false;
 o.profile=profile;o.nonce=nonce;o.run=run;o.fixture=profile+L"\\HubFilesystemFixture-"+nonce;
 o.maintenance=o.fixture+L"\\.DiagnosticHub-maintenance-"+nonce.substr(0,20);
 o.lock=o.maintenance+L"\\lock.json";o.slot=o.maintenance+L"\\registration-intent.json";
 A n,r;if(!ascii(nonce,n)||!ascii(run,r))return false;
 o.lockBytes="{\"fixture\":\"lock-v1\",\"nonce\":\""+n+"\",\"run\":\""+r+"\",\"pid\":"+std::to_string(pid)+"}\n";
 o.slotBytes="{\"fixture\":\"slot-v1\",\"nonce\":\""+n+"\",\"run\":\""+r+"\"}\n";
 return o.lockBytes.size()<1024&&o.slotBytes.size()<1024;
}
inline bool readExact(HANDLE h,const A&s){
 LARGE_INTEGER z{},at{};if(!SetFilePointerEx(h,z,&at,FILE_BEGIN)||at.QuadPart)return false;
 std::array<BYTE,1024>b{};DWORD n=0;
 if(s.empty()||s.size()>=b.size()||!ReadFile(h,b.data(),static_cast<DWORD>(s.size()),&n,nullptr)||n!=s.size()||
    std::memcmp(b.data(),s.data(),n)!=0)return false;
 return ReadFile(h,b.data(),1,&n,nullptr)&&n==0;
}
inline bool pipeIn(void*b,DWORD n){auto*p=static_cast<BYTE*>(b);DWORD done=0;
 while(done<n){DWORD got=0;if(!ReadFile(GetStdHandle(STD_INPUT_HANDLE),p+done,n-done,&got,nullptr)||!got||got>n-done)return false;done+=got;}return true;}
inline bool pipeOut(const void*b,DWORD n){auto*p=static_cast<const BYTE*>(b);DWORD done=0;
 while(done<n){DWORD got=0;if(!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE),p+done,n-done,&got,nullptr)||!got||got>n-done)return false;done+=got;}return true;}
inline bool command(BYTE value){BYTE got=0;return pipeIn(&got,1)&&got==value;}
inline void frameId(Frame&f,size_t i,const FILE_ID_INFO&id){
 const size_t offset=1+i*IdentityBytes;
 std::memcpy(f.data.data()+offset,&id.VolumeSerialNumber,sizeof(id.VolumeSerialNumber));
 std::memcpy(f.data.data()+offset+sizeof(id.VolumeSerialNumber),id.FileId.Identifier,sizeof(id.FileId.Identifier));
}
inline bool frameMatches(const Frame&f,size_t i,const FILE_ID_INFO&id){
 Frame check{};frameId(check,i,id);return std::memcmp(f.data.data()+1+i*IdentityBytes,check.data.data()+1+i*IdentityBytes,IdentityBytes)==0;
}
}
