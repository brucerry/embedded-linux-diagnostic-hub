#ifndef DIAGNOSTIC_HUB_GUARDIAN_MISSING_UNINSTALL_BEFORE_REPLY_H
#define DIAGNOSTIC_HUB_GUARDIAN_MISSING_UNINSTALL_BEFORE_REPLY_H

// Dormant, separate missing-shared-parent observation byte shape only.
// No actual emitter, parser-driven authority, receipt, fence, transaction,
// product decision, generic path, or effect. Existing DHR1 remains the
// present-parent-only branch and must never accept this distinct record.
#include "guardian-fresh-before-reply.h"

namespace diagnostic_hub::windows_registration::guardian_missing_uninstall_before_reply {
namespace present=guardian_fresh_before_reply;
namespace wire=guardian_child_wire;
using Binding=present::Binding; // structural common fields only.
inline constexpr std::size_t Bytes=388;
static_assert(Bytes==present::Bytes&&Bytes==8+7*4+3*8+40+9*32);
struct Record final {
 std::array<wire::Byte,Bytes> bytes{};
};
// No common success enum or implicit conversion to present::Record. The
// two records are intentionally different types and exact byte shapes.
inline std::optional<Record> encode_structural_unqualified(const Binding& selected){
 if(!present::valid(selected))return std::nullopt;
 Record out{};
 auto& bytes=out.bytes;
 // DHM1, version 1, missing-only before role 4, distinct local missing shared
 // parent AND exact selected private absence class 2, reserved zero.
 // Fixed identifiers/digests only. No registry names/paths/HKEYs/values.
 bytes[0]='D';bytes[1]='H';bytes[2]='M';bytes[3]='1';
 bytes[4]=1;bytes[5]=static_cast<wire::Byte>(wire::Role::missing_before_witness);bytes[6]=2;bytes[7]=0;
 std::size_t cursor=8;
 const auto put=[&](std::uint64_t value,std::size_t count){
  for(std::size_t n=0;n<count;++n){bytes[cursor++]=static_cast<wire::Byte>(value&0xffU);value>>=8U;}
 };
 put(selected.guardian_pid,4);put(selected.guardian_low,4);put(selected.guardian_high,4);
 put(selected.witness_pid,4);put(selected.witness_low,4);put(selected.witness_high,4);put(selected.session,4);
 put(selected.deadline,8);put(selected.activated_at,8);put(selected.descriptor_bytes,8);
 for(const auto x:selected.source_commit)bytes[cursor++]=x;
 for(const auto* digest:{&selected.challenge,&selected.canonical_journal,&selected.original_journal,
                         &selected.intent,&selected.original_descriptor,&selected.candidate,
                         &selected.lock,&selected.witness_image,&selected.guardian_image})
  for(const auto x:*digest)bytes[cursor++]=x;
 return cursor==bytes.size()?std::optional<Record>(out):std::nullopt;
}
// Must compare the raw exact private reply against independent actually
// selected binding, never decode caller-provided bytes as expected fields.
// Match is only structural. Real normal custody/receipt still unavailable.
inline bool matches_structural_unqualified(std::string_view actual,const Binding& selected){
 if(actual.size()!=Bytes)return false;
 const auto expected=::diagnostic_hub::windows_registration::guardian_missing_uninstall_before_reply::encode_structural_unqualified(selected);
 if(!expected)return false;
 for(std::size_t n=0;n<Bytes;++n){
  if(static_cast<wire::Byte>(actual[n])!=expected->bytes[n])return false;
 }
 return true;
}
} // namespace diagnostic_hub::windows_registration::guardian_missing_uninstall_before_reply
#endif
