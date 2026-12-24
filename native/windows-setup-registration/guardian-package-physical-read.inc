// Exact private same-TU active/source package read-only custody.
// Included only after ingress's existing Windows observation/identity
// helpers. No standalone issuer, root opening, effect or path endpoint.
namespace pkg=guardian_package_selection;
namespace freshj=guardian_original_fresh_journal;
struct PackageDirectoryPin {
 HANDLE borrowed=nullptr;
 FILE_ID_INFO identity{};
 std::wstring name;
};
struct PackageFixedRead {
 HANDLE first=nullptr,second=nullptr;
 Observation observed{};
 std::string raw;
};
enum class PackageLeaf:std::size_t { source_descriptor,active_descriptor,active_manifest,active_record,count };
constexpr std::array<std::wstring_view,static_cast<std::size_t>(PackageLeaf::count)> PackageLeaves{
 L"diagnostic-hub-setup-payload.json",L"diagnostic-hub-setup-payload.json",
 L".diagnostic-hub-release.json",L".diagnostic-hub-installation.json"};
std::size_t package_index(PackageLeaf which){return static_cast<std::size_t>(which);}
std::uint64_t package_cap(PackageLeaf which){
 return which==PackageLeaf::active_record?pkg::RecordMax:pkg::ManifestMax;
}
const PackageDirectoryPin& package_root(PackageLeaf which,const PackageDirectoryPin& source,const PackageDirectoryPin& active){
 return which==PackageLeaf::source_descriptor?source:active;
}
bool open_package_fixed(const PackageDirectoryPin& root,PackageLeaf which,HANDLE& out,ULONGLONG deadline){
 const auto idx=package_index(which);
 if(idx>=PackageLeaves.size()||out||!valid(root.borrowed)||!before(deadline))return false;
 const auto leaf=PackageLeaves[idx];UNICODE_STRING name{};
 name.Buffer=const_cast<PWSTR>(leaf.data());name.Length=static_cast<USHORT>(leaf.size()*sizeof(wchar_t));
 name.MaximumLength=static_cast<USHORT>(name.Length+sizeof(wchar_t));
 OBJECT_ATTRIBUTES attr{};attr.Length=static_cast<ULONG>(sizeof(attr));attr.RootDirectory=root.borrowed;
 attr.ObjectName=&name;IO_STATUS_BLOCK io{};
 // Actual independent new FILE_OPEN object, never move another retained
 // file object's position. Only a fixed selected source/active leaf.
 // SHARE_READ denies ordinarily compatible concurrent writes/deletes;
 // no claim to general hostile same-user namespace/storage guarantees.
 const NTSTATUS rc=NtCreateFile(&out,FILE_READ_DATA|FILE_READ_ATTRIBUTES|SYNCHRONIZE,&attr,&io,
    nullptr,FILE_ATTRIBUTE_NORMAL,FILE_SHARE_READ,OpenExisting,SyncNonAlert|NonDirectory|OpenReparse,nullptr,0);
 return rc==0&&io.Status==0&&valid(out)&&out!=root.borrowed&&io.Information==Opened&&
    noninherited(out)&&before(deadline);
}
bool read_package_bytes(HANDLE h,std::uint64_t length,std::uint64_t cap,std::string& raw,ULONGLONG deadline){
 if(!before(deadline)||!valid(h)||!length||length>cap||cap>pkg::ManifestMax)return false;
 LARGE_INTEGER zero{},position{};
 if(!SetFilePointerEx(h,zero,&position,FILE_BEGIN)||position.QuadPart||!before(deadline))return false;
 raw.resize(static_cast<std::size_t>(length));std::size_t at=0;
 while(at<raw.size()){
  if(!before(deadline))return false;
  const auto remaining=raw.size()-at;
  const auto want=static_cast<DWORD>(remaining>65536?65536:remaining);
  DWORD n=0;
  if(!ReadFile(h,raw.data()+at,want,&n,nullptr)||!n||n>want||!before(deadline))return false;
  at+=n;
 }
 unsigned char extra=0;DWORD n=0;
 return before(deadline)&&ReadFile(h,&extra,1,&n,nullptr)!=0&&!n&&before(deadline);
}
struct FreshPackageRead {
 const PackageDirectoryPin* source=nullptr;
 const PackageDirectoryPin* active=nullptr;
 Observation source_observed{},active_observed{};
 std::array<PackageFixedRead,PackageLeaves.size()> files{};
 pkg::PackageHashLedger crypto;
 std::optional<pkg::CorrelatedPackage> correlated;
 bool started=false;
 // Noncopyable ledger via crypto. No destructor closing actual root/file
 // handles, no implicit readback success, no retry or retirement authority.
 bool roots_stable(ULONGLONG deadline) const{
  if(!started||!source||!active||!before(deadline))return false;
  Observation a{},b{};
  return observe_file(source->borrowed,source->identity,true,source->name,0,a,deadline)&&
    observe_file(active->borrowed,active->identity,true,active->name,0,b,deadline)&&
    same_observation(a,source_observed)&&same_observation(b,active_observed)&&before(deadline);
 }
 bool bind_independently_held_roots_once(const PackageDirectoryPin& src,
      const PackageDirectoryPin& dst,ULONGLONG deadline){
  if(started||source||active)return false;
  started=true;source=&src;active=&dst;
  if(!valid(src.borrowed)||!valid(dst.borrowed)||src.borrowed==dst.borrowed||
     same_file(src.identity,dst.identity)||!plain_absolute(src.name)||!plain_absolute(dst.name)||
     same_text(src.name,dst.name)||!before(deadline))return false;
  return observe_file(src.borrowed,src.identity,true,src.name,0,source_observed,deadline)&&
    observe_file(dst.borrowed,dst.identity,true,dst.name,0,active_observed,deadline)&&before(deadline);
 }
 std::wstring fixed_name(PackageLeaf which) const{
  return package_root(which,*source,*active).name+L"\\"+std::wstring(PackageLeaves[package_index(which)]);
 }
 bool first(PackageLeaf which,ULONGLONG deadline){
  const auto idx=package_index(which);
  if(idx>=files.size()||!roots_stable(deadline))return false;
  auto& f=files[idx];
  return !f.first&&!f.second&&f.raw.empty()&&
    open_package_fixed(package_root(which,*source,*active),which,f.first,deadline);
 }
 bool second(PackageLeaf which,ULONGLONG deadline){
  const auto idx=package_index(which);
  if(idx>=files.size()||!roots_stable(deadline))return false;
  auto& f=files[idx];const auto& root=package_root(which,*source,*active);
  if(!valid(f.first)||f.second||!f.raw.empty())return false;
  FILE_ID_INFO id{};
  if(!GetFileInformationByHandleEx(f.first,FileIdInfo,&id,static_cast<DWORD>(sizeof(id)))||
     id.VolumeSerialNumber!=root.identity.VolumeSerialNumber||same_file(id,root.identity)||
     !observe_file(f.first,id,false,fixed_name(which),package_cap(which),f.observed,deadline)||
     !open_package_fixed(root,which,f.second,deadline)||f.first==f.second)return false;
  return before(deadline);
 }
 bool stable(PackageLeaf which,ULONGLONG deadline) const{
  const auto idx=package_index(which);
  if(idx>=files.size()||!source||!active)return false;
  const auto& f=files[idx];const auto name=fixed_name(which);Observation a{},b{};
  return observe_file(f.first,f.observed.id,false,name,package_cap(which),a,deadline)&&
     observe_file(f.second,f.observed.id,false,name,package_cap(which),b,deadline)&&
     same_observation(a,f.observed)&&same_observation(b,f.observed)&&before(deadline);
 }
 bool raw_once(PackageLeaf which,ULONGLONG deadline){
  const auto idx=package_index(which);
  if(idx>=files.size()||!roots_stable(deadline))return false;
  auto& f=files[idx];
  if(!f.raw.empty()||!stable(which,deadline)||
     !read_package_bytes(f.first,f.observed.length,package_cap(which),f.raw,deadline))return false;
  std::string repeated;
  return read_package_bytes(f.second,f.observed.length,package_cap(which),repeated,deadline)&&
    repeated==f.raw&&stable(which,deadline)&&roots_stable(deadline);
 }
 bool all_stable(ULONGLONG deadline) const{
  if(!roots_stable(deadline))return false;
  for(std::size_t i=0;i<files.size();++i){
   const auto which=static_cast<PackageLeaf>(i);
   if(files[i].raw.empty()||!stable(which,deadline))return false;
   for(std::size_t k=0;k<i;++k)if(same_file(files[k].observed.id,files[i].observed.id))return false;
  }
  return before(deadline);
 }
 bool all_raw_match(ULONGLONG deadline) const{
  if(!all_stable(deadline))return false;
  for(std::size_t i=0;i<files.size();++i){
   const auto which=static_cast<PackageLeaf>(i);const auto& f=files[i];std::string a,b;
   if(!read_package_bytes(f.first,f.observed.length,package_cap(which),a,deadline)||
      !read_package_bytes(f.second,f.observed.length,package_cap(which),b,deadline)||
      a!=f.raw||b!=f.raw||!stable(which,deadline))return false;
  }
  return all_stable(deadline);
 }
 bool correlate_once(const freshj::Fields& j,std::wstring_view expected_source_commit,ULONGLONG deadline){
  if(correlated||!all_stable(deadline))return false;
  const auto& source_descriptor=files[package_index(PackageLeaf::source_descriptor)].raw;
  const auto& active_descriptor=files[package_index(PackageLeaf::active_descriptor)].raw;
  if(source_descriptor!=active_descriptor)return false;
  const pkg::ActualFreshPackageBytes raw{source_descriptor,
    files[package_index(PackageLeaf::active_manifest)].raw,files[package_index(PackageLeaf::active_record)].raw};
  return pkg::correlate_actual_first_package_once(raw,j,expected_source_commit,crypto,deadline,correlated)
    ==pkg::Check::correlated_unqualified&&correlated&&before(deadline);
 }
};
