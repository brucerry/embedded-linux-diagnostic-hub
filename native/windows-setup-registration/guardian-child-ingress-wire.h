#ifndef DIAGNOSTIC_HUB_GUARDIAN_CHILD_INGRESS_WIRE_H
#define DIAGNOSTIC_HUB_GUARDIAN_CHILD_INGRESS_WIRE_H

// Private DHC1 wire correlation only; no process, path, file or registry
// authority is conveyed by a decoded frame or by a numeric HANDLE.
#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <utility>

namespace diagnostic_hub::windows_registration::guardian_child_wire {
using Byte=unsigned char;
using Digest=std::array<Byte,32>;
using IdBytes=std::array<Byte,16>;
inline constexpr std::size_t HeaderBytes=356,SlotBytes=36;
inline constexpr std::size_t JournalBytesMax=4096; // exact native JournalSelectionV1 cap.
inline constexpr std::size_t SlotsMax=7,FrameMax=HeaderBytes+SlotsMax*SlotBytes+JournalBytesMax;
inline constexpr std::uint64_t ImageMax=268435456,ActivationMax=9007199254740991ULL,DescriptorMax=4ULL*1024*1024;
inline constexpr std::uint64_t ActionBudgetMs=15000;
enum class Role:Byte { writer=1,before_witness=2,after_witness=3,missing_before_witness=4 };
// The new role is an explicit versioned fixed before-only alternative.
// All original v3 roles remain byte-identical; no parser retry/fallback.
inline bool missing_before(Role r){return r==Role::missing_before_witness;}
inline bool before_only(Role r){return r==Role::before_witness||missing_before(r);}
inline Byte role_version(Role r){return missing_before(r)?4:3;}
struct PhysicalId {
 std::uint64_t volume=0;
 IdBytes file{};
};
struct Header {
 Role role=Role::writer;
 std::size_t slots=0,body=0;
 std::uint64_t deadline=0,guardian_process=0;
 std::uint32_t parent_pid=0,birth_low=0,birth_high=0,session=0;
 Digest challenge{},journal_sha256{},image_sha256{};
 PhysicalId image{};
 Digest guardian_image_sha256{},original_journal_sha256{},original_descriptor_sha256{};
 PhysicalId guardian_image{};
 std::uint64_t guardian_image_bytes=0,image_bytes=0,original_activated_at=0,original_descriptor_bytes=0;
 std::array<Byte,40> source_commit{};
};
struct Slot {
 std::uint64_t value=0;
 PhysicalId identity{};
};
struct Frame {
 Header header{};
 std::array<Slot,SlotsMax> slots{};
 std::string journal;
};
inline std::size_t slot_count(Role r) {
 switch(r){case Role::writer:case Role::after_witness:return 7;case Role::before_witness:case Role::missing_before_witness:return 6;}
 return 0;
}
inline std::size_t slot_index(Role r,std::size_t pos){return before_only(r)&&pos>=3?pos+1:pos;}
inline bool slot_directory(std::size_t i){return i==0||i==4||i==5;}
inline std::wstring_view fixed_mode(Role r) {
 switch(r){case Role::writer:return L"--dh-reg-writer";
 case Role::before_witness:return L"--dh-reg-witness-before";
 case Role::missing_before_witness:return L"--dh-reg-witness-before-missing";
 case Role::after_witness:return L"--dh-reg-witness-after";}
 return {};
}
inline std::wstring_view fixed_image(Role r) {
 switch(r){case Role::writer:return L"DiagnosticHub-RegistrationWriter.exe";
 case Role::before_witness:case Role::after_witness:case Role::missing_before_witness:return L"DiagnosticHub-RegistrationWitness.exe";}
 return {};
}
template<std::size_t N> inline bool nonzero(const std::array<Byte,N>& v) {
 for(const auto b:v)if(b)return true;return false;
}
inline bool same_id(const PhysicalId&a,const PhysicalId&b) {
 return a.volume&&a.volume==b.volume&&nonzero(a.file)&&a.file==b.file;
}
inline std::uint64_t le(const Byte* p,unsigned count) {
 std::uint64_t x=0;
 for(unsigned i=0;i<count;++i)x|=static_cast<std::uint64_t>(p[i])<<(i*8);
 return x;
}
template<std::size_t N> inline std::array<Byte,N> bytes(const Byte* p) {
 std::array<Byte,N> x{};for(std::size_t i=0;i<N;++i)x[i]=p[i];return x;
}
inline bool commit_ascii(const std::array<Byte,40>& v) {
 for(auto b:v)if(!((b>='0'&&b<='9')||(b>='a'&&b<='f')))return false;
 return true;
}
inline bool time_valid(std::uint64_t deadline,std::uint64_t now) {
 return deadline>now&&deadline-now<=ActionBudgetMs;
}
inline bool parse_header(const Byte* p,std::size_t n,Role selected,std::uint64_t now,Header& h) {
 if(!p||n<HeaderBytes||!slot_count(selected)||p[0]!='D'||p[1]!='H'||p[2]!='C'||p[3]!='1'||
    p[4]!=role_version(selected)||p[5]!=static_cast<Byte>(selected)||static_cast<std::size_t>(p[6])!=slot_count(selected)||p[7])return false;
 Header actual{};
 actual.role=selected;actual.slots=p[6];actual.body=static_cast<std::size_t>(le(p+8,4));
 actual.deadline=le(p+12,8);actual.parent_pid=static_cast<std::uint32_t>(le(p+20,4));
 actual.birth_low=static_cast<std::uint32_t>(le(p+24,4));actual.birth_high=static_cast<std::uint32_t>(le(p+28,4));
 actual.session=static_cast<std::uint32_t>(le(p+32,4));
 actual.challenge=bytes<32>(p+36);actual.journal_sha256=bytes<32>(p+68);actual.image_sha256=bytes<32>(p+100);
 actual.image={le(p+132,8),bytes<16>(p+140)};
 actual.guardian_process=le(p+156,8);
 actual.guardian_image_sha256=bytes<32>(p+164);actual.guardian_image={le(p+196,8),bytes<16>(p+204)};
 actual.guardian_image_bytes=le(p+220,8);actual.image_bytes=le(p+228,8);
 actual.source_commit=bytes<40>(p+236);actual.original_journal_sha256=bytes<32>(p+276);
 actual.original_activated_at=le(p+308,8);actual.original_descriptor_sha256=bytes<32>(p+316);
 actual.original_descriptor_bytes=le(p+348,8);
 if(!actual.body||actual.body>JournalBytesMax||!time_valid(actual.deadline,now)||
    !actual.parent_pid||(!actual.birth_low&&!actual.birth_high)||!actual.session||
    !nonzero(actual.challenge)||!nonzero(actual.journal_sha256)||!nonzero(actual.image_sha256)||
    !actual.image.volume||!nonzero(actual.image.file)||!actual.guardian_process||
    actual.guardian_process==UINT64_MAX||!nonzero(actual.guardian_image_sha256)||
    actual.guardian_image.volume!=actual.image.volume||!nonzero(actual.guardian_image.file)||
    same_id(actual.guardian_image,actual.image)||!actual.image_bytes||actual.image_bytes>ImageMax||
    !actual.guardian_image_bytes||actual.guardian_image_bytes>ImageMax||!commit_ascii(actual.source_commit)||
    !nonzero(actual.original_journal_sha256)||!actual.original_activated_at||
    actual.original_activated_at>ActivationMax||!nonzero(actual.original_descriptor_sha256)||
    !actual.original_descriptor_bytes||actual.original_descriptor_bytes>DescriptorMax)return false;
 h=actual;return true;
}
inline bool parse_complete(const Byte* p,std::size_t n,Role selected,std::uint64_t now,Frame& output) {
 Header h{};
 if(n>FrameMax||!parse_header(p,n,selected,now,h)||
    n!=HeaderBytes+h.slots*SlotBytes+h.body)return false;
 Frame result{};result.header=h;
 for(std::size_t pos=0;pos<h.slots;++pos){
  const auto i=slot_index(h.role,pos);const auto* row=p+HeaderBytes+pos*SlotBytes;
  if(i>=result.slots.size()||row[0]!=static_cast<Byte>(i+1)||row[1]||row[2]||row[3])return false;
  const Slot actual{le(row+4,8),{le(row+12,8),bytes<16>(row+20)}};
  const auto expected_volume=i==4?h.image.volume:i?result.slots[0].identity.volume:actual.identity.volume;
  if(!actual.value||actual.value==UINT64_MAX||actual.value==h.guardian_process||
     !actual.identity.volume||!nonzero(actual.identity.file)||actual.identity.volume!=expected_volume||
     same_id(actual.identity,h.image)||same_id(actual.identity,h.guardian_image))return false;
  for(std::size_t q=0;q<pos;++q){
   const auto& prior=result.slots[slot_index(h.role,q)];
   if(prior.value==actual.value||same_id(prior.identity,actual.identity))return false;
  }
  result.slots[i]=actual;
 }
 result.journal.assign(reinterpret_cast<const char*>(p+HeaderBytes+h.slots*SlotBytes),h.body);
 output=std::move(result);return true;
}
} // namespace diagnostic_hub::windows_registration::guardian_child_wire
#endif
