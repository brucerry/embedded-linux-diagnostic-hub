#ifndef DIAGNOSTIC_HUB_GUARDIAN_PACKAGE_SELECTION_H
#define DIAGNOSTIC_HUB_GUARDIAN_PACKAGE_SELECTION_H

// Exact existing Windows setup package descriptor and active candidate
// manifest/record byte relation for the first fresh registration route.
// No generic package install, path opener, loader/signature/issuer or
// registry authority. Actual raw files and original journal must be
// independently physically retained by the same original native scope.
#include <windows.h>
#include <bcrypt.h>
#include "guardian-original-fresh-journal.h"
#include "private-generation-digest.h"
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <optional>
#include <set>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace diagnostic_hub::windows_registration::guardian_package_selection {
inline constexpr std::size_t ManifestMax=4*1024*1024,RecordMax=16384,FileCountMax=20000;
inline constexpr std::uint64_t PayloadMax=2ULL*1024*1024*1024;
enum class Form { original_pretty,active_compact };
enum class Member : std::size_t { worker,addon,guardian,writer,witness,descriptor,uninstaller,count };
inline constexpr std::array<std::wstring_view,static_cast<std::size_t>(Member::count)> FixedPaths{
 L"Diagnostic Hub.exe",
 L"resources/setup-native/diagnostic_hub_setup_guardian.node",
 L"resources/setup-native/DiagnosticHub-RegistrationGuardian.exe",
 L"resources/setup-native/DiagnosticHub-RegistrationWriter.exe",
 L"resources/setup-native/DiagnosticHub-RegistrationWitness.exe",
 L"diagnostic-hub-setup-payload.json",
 L"Uninstall Diagnostic Hub.exe"
};
inline constexpr std::array<std::wstring_view,3> MetadataReserved{
 L".diagnostic-hub-installation.json",L".diagnostic-hub-release.json",L".diagnostic-hub-ownership.json"};
struct FileRow {
 std::wstring path,sha256;
 std::uint64_t bytes=0;
};
inline bool equal_row(const FileRow&a,const FileRow&b){
 return a.path==b.path&&a.sha256==b.sha256&&a.bytes==b.bytes;
}
struct Manifest {
 std::wstring version,commit;
 std::vector<FileRow> files;
 std::array<std::optional<std::size_t>,FixedPaths.size()> selected{};
 std::uint64_t payload_bytes=0;
};
inline bool exact_lower_hex(std::wstring_view s,std::size_t n){
 if(s.size()!=n)return false;
 for(auto c:s)if(!ascii_lower_hex(c))return false;
 return true;
}
inline int win_case_compare(std::wstring_view a,std::wstring_view b){
 if(a.empty()||b.empty()||a.size()>1024||b.size()>1024)return 0;
 return CompareStringOrdinal(a.data(),static_cast<int>(a.size()),b.data(),static_cast<int>(b.size()),TRUE);
}
inline constexpr wchar_t alower(wchar_t c){return c>=L'A'&&c<=L'Z'?static_cast<wchar_t>(c-L'A'+L'a'):c;}
inline bool reserved_device(std::wstring_view part){
 const auto dot=part.find(L'.');part=part.substr(0,dot);
 if(part.size()==3){
  std::array<wchar_t,3> p{alower(part[0]),alower(part[1]),alower(part[2])};
  const std::wstring_view s(p.data(),p.size());return s==L"con"||s==L"prn"||s==L"aux"||s==L"nul";
 }
 return part.size()==4&&ascii_digit(part[3])&&
    ((alower(part[0])==L'c'&&alower(part[1])==L'o'&&alower(part[2])==L'm')||
     (alower(part[0])==L'l'&&alower(part[1])==L'p'&&alower(part[2])==L't'));
}
inline bool relative_windows(std::wstring_view p){
 if(!utf16_text(p,1024)||p.front()==L'/')return false;
 std::size_t at=0;
 for(std::size_t i=0;i<=p.size();++i){
  if(i==p.size()||p[i]==L'/'){
   const auto part=p.substr(at,i-at);
   if(part.empty()||part==L"."||part==L".."||part.back()==L'.'||part.back()==L' '||
      reserved_device(part))return false;
   at=i+1;continue;
  }
  const auto c=p[i];if(c==L'\\'||c==L'<'||c==L'>'||c==L':'||c==L'"'||c==L'|'||c==L'?'||c==L'*')return false;
 }
 return true;
}
inline bool admit_row(Manifest& m,std::set<std::wstring>& exact_names,FileRow row){
 if(m.files.size()>=FileCountMax||!relative_windows(row.path)||!generation_digest(row.sha256)||
    row.bytes>PayloadMax||m.payload_bytes>PayloadMax-row.bytes||
    !exact_names.insert(row.path).second)return false;
 for(const auto reserved:MetadataReserved){
  const auto cmp=win_case_compare(row.path,reserved);
  if(!cmp||cmp==CSTR_EQUAL)return false;
 }
 // Exact raw duplicate and fixed-name Windows ordinal alias check only.
 // The original JS validateInstallationManifest's full NFC/toLowerCase
 // collision and semver semantics still independently remain mandatory.
 // No nonselected string is ever used as a native file opener/path.
 for(std::size_t i=0;i<FixedPaths.size();++i){
  const auto cmp=win_case_compare(row.path,FixedPaths[i]);
  if(!cmp)return false;
  if(cmp!=CSTR_EQUAL)continue;
  if(std::wstring_view(row.path)!=FixedPaths[i]||m.selected[i]||!row.bytes)return false;
  m.selected[i]=m.files.size();
 }
 m.payload_bytes+=row.bytes;m.files.push_back(std::move(row));return true;
}
inline bool lead(generation_decode_detail::Cursor& c,Form form,Manifest& m){
 if(form==Form::original_pretty){
  if(!c.take("{\n  \"schemaVersion\": 1,\n  \"product\": \"dev.diagnostichub.desktop\",\n  \"layout\": \"windows-nsis\",\n  \"platform\": \"win32\",\n  \"arch\": \"x64\",\n  \"version\": ")||
     !c.text(m.version,128)||!c.take(",\n  \"sourceCommit\": ")||!c.text(m.commit,40)||
     !c.take(",\n  \"entryPoint\": \"Diagnostic Hub.exe\",\n  \"files\": [\n"))return false;
 }else if(form==Form::active_compact){
  if(!c.take("{\"schemaVersion\":1,\"product\":\"dev.diagnostichub.desktop\",\"layout\":\"windows-nsis\",\"platform\":\"win32\",\"arch\":\"x64\",\"version\":")||
     !c.text(m.version,128)||!c.take(",\"sourceCommit\":")||!c.text(m.commit,40)||
     !c.take(",\"entryPoint\":\"Diagnostic Hub.exe\",\"files\":["))return false;
 }else return false;
 return version_text(m.version)&&exact_lower_hex(m.commit,40);
}
inline bool parse_row(generation_decode_detail::Cursor& c,Form form,FileRow& x){
 if(form==Form::original_pretty){
  if(!c.take("    {\n      \"kind\": \"file\",\n      \"path\": ")||!c.text(x.path,1024)||
     !c.take(",\n      \"bytes\": ")||(!c.take("0")&&!c.positive_integer(x.bytes))||
     !c.take(",\n      \"sha256\": ")||!c.text(x.sha256,64)||!c.take("\n    }"))return false;
 }else if(form==Form::active_compact){
  if(!c.take("{\"kind\":\"file\",\"path\":")||!c.text(x.path,1024)||
     !c.take(",\"bytes\":")||(!c.take("0")&&!c.positive_integer(x.bytes))||
     !c.take(",\"sha256\":")||!c.text(x.sha256,64)||!c.take("}"))return false;
 }else return false;
 return true;
}
inline std::optional<Manifest> decode_actual_manifest(std::string_view raw,Form form){
 if(raw.empty()||raw.size()>ManifestMax)return std::nullopt;
 try{
  generation_decode_detail::Cursor c(raw);Manifest m{};std::set<std::wstring> exact;
  if(!lead(c,form,m))return std::nullopt;
  for(;;){
   FileRow row{};
   if(!parse_row(c,form,row)||!admit_row(m,exact,std::move(row)))return std::nullopt;
   if(form==Form::original_pretty){
    if(c.take("\n  ]\n}"))break;
    if(!c.take(",\n"))return std::nullopt;
   }else{
    if(c.take("]}"))break;
    if(!c.take(","))return std::nullopt;
   }
  }
  if(!c.ended()||m.files.empty())return std::nullopt;
  for(std::size_t i=0;i<static_cast<std::size_t>(Member::descriptor);++i)
   if(!m.selected[i])return std::nullopt;
  const auto d=static_cast<std::size_t>(Member::descriptor),u=static_cast<std::size_t>(Member::uninstaller);
  if(form==Form::original_pretty){
   if(m.selected[d]||m.selected[u])return std::nullopt;
  }else{
   if(m.files.size()<2||!m.selected[d]||!m.selected[u]||
      *m.selected[d]!=m.files.size()-2||*m.selected[u]!=m.files.size()-1)return std::nullopt;
  }
  return m;
 }catch(...){return std::nullopt;}
}
inline bool actual_record_matches(std::string_view raw,std::wstring_view installation,std::wstring_view digest){
 if(raw.empty()||raw.size()>RecordMax||!uuid_v4(installation)||!generation_digest(digest))return false;
 try{
  generation_decode_detail::Cursor c(raw);std::wstring id,sha;
  if(!c.take("{\"schemaVersion\":1,\"product\":\"dev.diagnostichub.desktop\",\"installationId\":")||
     !c.text(id,36)||!c.take(",\"manifestSHA256\":")||!c.text(sha,64)||!c.take(",\"profile\":\"dedicated\"}")||
     !c.ended())return false;
  return std::wstring_view(id)==installation&&std::wstring_view(sha)==digest;
 }catch(...){return false;}
}
struct PackageHashLedger {
 BCRYPT_ALG_HANDLE algorithm=nullptr;BCRYPT_HASH_HANDLE hash=nullptr;
 DWORD object_length=0;
 std::array<UCHAR,65536> object{},chunk{};
 bool started=false,closed=false,uncertain=false;
 PackageHashLedger()=default;PackageHashLedger(const PackageHashLedger&)=delete;
 PackageHashLedger&operator=(const PackageHashLedger&)=delete;
 static bool before(ULONGLONG d){return d&&GetTickCount64()<d;}
 bool refuse(){uncertain=true;return false;}
 bool open_once(ULONGLONG deadline){
  if(started||closed||uncertain||algorithm||hash||!before(deadline))return refuse();
  started=true;
  if(BCryptOpenAlgorithmProvider(&algorithm,BCRYPT_SHA256_ALGORITHM,MS_PRIMITIVE_PROVIDER,0)!=0||
     !algorithm||algorithm==INVALID_HANDLE_VALUE||!before(deadline))return refuse();
  DWORD returned=0,length=0;
  if(BCryptGetProperty(algorithm,BCRYPT_OBJECT_LENGTH,reinterpret_cast<PUCHAR>(&object_length),
      static_cast<ULONG>(sizeof(object_length)),&returned,0)!=0||returned!=sizeof(object_length)||
      !object_length||object_length>object.size()||!before(deadline))return refuse();
  returned=0;
  if(BCryptGetProperty(algorithm,BCRYPT_HASH_LENGTH,reinterpret_cast<PUCHAR>(&length),
      static_cast<ULONG>(sizeof(length)),&returned,0)!=0||returned!=sizeof(length)||length!=32||
      !before(deadline))return refuse();
  return true;
 }
 bool digest(std::string_view actual,GenerationHex& out,ULONGLONG deadline){
  if(!started||closed||uncertain||!algorithm||hash||actual.empty()||
     actual.size()>ManifestMax||!before(deadline))return refuse();
  if(BCryptCreateHash(algorithm,&hash,object.data(),object_length,nullptr,0,0)!=0||
     !hash||hash==INVALID_HANDLE_VALUE||hash==algorithm||!before(deadline))return refuse();
  std::size_t at=0;
  while(at<actual.size()){
   if(!before(deadline))return refuse();
   const auto remain=actual.size()-at;
   const auto n=static_cast<ULONG>(remain>chunk.size()?chunk.size():remain);
   std::memcpy(chunk.data(),actual.data()+at,n);
   if(BCryptHashData(hash,chunk.data(),n,0)!=0||!before(deadline))return refuse();
   at+=n;
  }
  std::array<UCHAR,32> bytes{};
  if(BCryptFinishHash(hash,bytes.data(),static_cast<ULONG>(bytes.size()),0)!=0||
     !before(deadline)||BCryptDestroyHash(hash)!=0)return refuse();
  hash=nullptr; // acknowledged, never re-close a known closed handle.
  if(!before(deadline))return refuse();
  constexpr std::wstring_view h=L"0123456789abcdef";
  for(std::size_t i=0;i<bytes.size();++i){out[2*i]=h[bytes[i]>>4];out[2*i+1]=h[bytes[i]&15U];}
  return before(deadline)||refuse();
 }
 bool close_once(ULONGLONG deadline){
  if(!started||closed||uncertain||!algorithm||hash||!before(deadline)||
     BCryptCloseAlgorithmProvider(algorithm,0)!=0)return refuse();
  algorithm=nullptr;closed=true;return before(deadline)||refuse();
 }
 // No destructor or retry; caller retains ledger/backing object if unknown.
};
struct ActualFreshPackageBytes {
 // Existing actual fixed files, independently opened/held/named and full
 // before/after raw readback under separately admitted current directories.
 // Inputs are NOT a claim supplied by a path request or wire frame.
 std::string_view original_descriptor,active_manifest,active_record; // same retained immutable raw backing ledger.
};
struct CorrelatedPackage {
 // BYTE/data selection only. Future native physical/package issuer must
 // separately match actual named member handles/full identities/raw bytes.
 std::wstring source_commit,version,descriptor_sha256,candidate_sha256,installation;
 std::array<FileRow,FixedPaths.size()> exact_members;
};
enum class Check { refused,uncertain,correlated_unqualified };
inline Check correlate_actual_first_package_once(
    const ActualFreshPackageBytes& actual,const guardian_original_fresh_journal::Fields& j,
    std::wstring_view independently_selected_source_commit,PackageHashLedger& ledger,
    ULONGLONG deadline,std::optional<CorrelatedPackage>& output){
 const auto before=PackageHashLedger::before;
 if(ledger.started||ledger.algorithm||ledger.hash||ledger.closed||ledger.uncertain||output||
    !before(deadline))return Check::refused;
 try{
  if(!guardian_original_fresh_journal::valid_fields(j)||
     !exact_lower_hex(independently_selected_source_commit,40)||
     !actual_record_matches(actual.active_record,j.installation,j.candidate_digest))return Check::refused;
  auto src=decode_actual_manifest(actual.original_descriptor,Form::original_pretty);
  if(!src||!before(deadline))return Check::refused;
  auto dst=decode_actual_manifest(actual.active_manifest,Form::active_compact);
  if(!dst||!before(deadline)||src->version!=j.candidate_version||dst->version!=src->version||
     std::wstring_view(src->commit)!=independently_selected_source_commit||dst->commit!=src->commit||
     dst->files.size()!=src->files.size()+2)return Check::refused;
  // Frozen original worker copies whole validated original ordered file
  // inventory then appends exact descriptor and uninstaller rows; verify
  // all original rows, not just today's selected helper subset.
  for(std::size_t i=0;i<src->files.size();++i)
   if(!equal_row(src->files[i],dst->files[i])||!before(deadline))return Check::refused;
  GenerationHex source_sha{},candidate_sha{};
  if(!ledger.open_once(deadline)||!ledger.digest(actual.original_descriptor,source_sha,deadline)||
     !ledger.digest(actual.active_manifest,candidate_sha,deadline)||
     !ledger.close_once(deadline))return Check::uncertain;
  const auto& source_member=dst->files[*dst->selected[static_cast<std::size_t>(Member::descriptor)]];
  const auto& uninstall=dst->files[*dst->selected[static_cast<std::size_t>(Member::uninstaller)]];
  if(source_member.bytes!=actual.original_descriptor.size()||
     std::wstring_view(source_member.sha256)!=generation_hex_view(source_sha)||
     generation_hex_view(candidate_sha)!=std::wstring_view(j.candidate_digest)||
     uninstall.bytes>1024ULL*1024*1024||!before(deadline))return Check::refused;
  CorrelatedPackage out{};out.source_commit=src->commit;out.version=src->version;
  out.descriptor_sha256=std::wstring(generation_hex_view(source_sha));
  out.candidate_sha256=std::wstring(generation_hex_view(candidate_sha));out.installation=j.installation;
  for(std::size_t i=0;i<FixedPaths.size();++i){
   if(!dst->selected[i])return Check::refused;
   out.exact_members[i]=dst->files[*dst->selected[i]];
  }
  if(!before(deadline))return Check::refused;
  output.emplace(std::move(out));
  if(!before(deadline)){output.reset();return Check::refused;}
  return Check::correlated_unqualified;
 }catch(...){
  return ledger.uncertain||ledger.algorithm||ledger.hash||(ledger.started&&!ledger.closed)?
      Check::uncertain:Check::refused;
 }
}
} // namespace diagnostic_hub::windows_registration::guardian_package_selection
#endif
