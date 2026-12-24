#ifndef DIAGNOSTIC_HUB_GUARDIAN_FRESH_BEFORE_REPLY_H
#define DIAGNOSTIC_HUB_GUARDIAN_FRESH_BEFORE_REPLY_H

// Exact DHC-before v1 reply byte shape only. This is not a receipt,
// authentication mechanism, dynamic registry report or authority to
// create a fence. The actual separately admitted child and independently
// retired direct-child parent must both bind all fields to native facts.
#include "guardian-child-ingress-wire.h"
#include <initializer_list>
#include <optional>

namespace diagnostic_hub::windows_registration::guardian_fresh_before_reply {
namespace wire=guardian_child_wire;
using Digest=wire::Digest;
inline constexpr std::size_t Bytes=388;
static_assert(Bytes==8+7*4+3*8+40+9*32);
using Record=std::array<wire::Byte,Bytes>;
struct Binding {
 std::uint32_t guardian_pid=0,guardian_low=0,guardian_high=0;
 std::uint32_t witness_pid=0,witness_low=0,witness_high=0,session=0;
 std::uint64_t deadline=0,activated_at=0,descriptor_bytes=0;
 std::array<wire::Byte,40> source_commit{};
 Digest challenge{},canonical_journal{},original_journal{},intent{},original_descriptor{},candidate{},lock{},witness_image{},guardian_image{};
};
inline bool valid(const Binding& b){
 return b.guardian_pid&&b.witness_pid&&b.guardian_pid!=b.witness_pid&&
   (b.guardian_low||b.guardian_high)&&(b.witness_low||b.witness_high)&&b.session&&
   b.deadline&&b.activated_at&&b.activated_at<=wire::ActivationMax&&
   b.descriptor_bytes&&b.descriptor_bytes<=wire::DescriptorMax&&
   wire::commit_ascii(b.source_commit)&&wire::nonzero(b.challenge)&&wire::nonzero(b.canonical_journal)&&
   wire::nonzero(b.original_journal)&&wire::nonzero(b.intent)&&wire::nonzero(b.original_descriptor)&&
   wire::nonzero(b.candidate)&&wire::nonzero(b.lock)&&
   wire::nonzero(b.witness_image)&&wire::nonzero(b.guardian_image);
}
// An actual independently admitted ordinary-before witness can emit this
// fixed positive record ONLY after exact public absence and complete
// private installation-key absence (no head/receipt history), all ordinary
// keys acknowledged closed, then ingress recheck and exact known child
// handle closure except its one still-owned output pipe. Parent still
// requires actual normal direct-child retirement/EOF/no error and own
// paired original root/journal/lease recheck, not this text or digest alone.
inline std::optional<Record> encode_structural_unqualified(const Binding& b){
 if(!valid(b))return std::nullopt;
 Record out{};
 // DHR1, v1, before-witness role, fixed exact-absence result. This record
 // contains no raw registry values, key names, paths, handles or labels.
 out[0]='D';out[1]='H';out[2]='R';out[3]='1';out[4]=1;out[5]=2;out[6]=1;out[7]=0;
 std::size_t cursor=8;
 const auto put=[&](std::uint64_t value,std::size_t count){
  for(std::size_t i=0;i<count;++i){out[cursor++]=static_cast<wire::Byte>(value&0xffU);value>>=8U;}
 };
 put(b.guardian_pid,4);put(b.guardian_low,4);put(b.guardian_high,4);
 put(b.witness_pid,4);put(b.witness_low,4);put(b.witness_high,4);put(b.session,4);
 put(b.deadline,8);put(b.activated_at,8);put(b.descriptor_bytes,8);
 for(const auto x:b.source_commit)out[cursor++]=x;
 for(const auto* digest:{&b.challenge,&b.canonical_journal,&b.original_journal,&b.intent,
                         &b.original_descriptor,&b.candidate,&b.lock,&b.witness_image,&b.guardian_image})
  for(const auto x:*digest)out[cursor++]=x;
 return cursor==out.size()?std::optional<Record>(out):std::nullopt;
}
inline bool matches_structural_unqualified(std::string_view actual,const Binding& selected){
 if(actual.size()!=Bytes)return false;
 const auto expected=encode_structural_unqualified(selected);
 if(!expected)return false;
 for(std::size_t n=0;n<Bytes;++n)
  if(static_cast<wire::Byte>(actual[n])!=(*expected)[n])return false;
 return true;
}
}
#endif
