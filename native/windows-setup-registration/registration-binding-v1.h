#ifndef DIAGNOSTIC_HUB_NATIVE_REGISTRATION_BINDING_V1_H
#define DIAGNOSTIC_HUB_NATIVE_REGISTRATION_BINDING_V1_H

// Dormant internal structural byte-encoding proposal only. No actual
// provider/IntentBinding constructor, original worker, registry, physical
// root, process, role, product/legacy admission or effect authority.
#include "private-generation-decoder.h"
#include "private-generation-digest.h"
#include <initializer_list>

namespace diagnostic_hub::windows_registration::registration_binding_v1 {
inline constexpr std::wstring_view ScopeDomain=L"dev.diagnostichub.windows-registration.scope.v1";
inline constexpr std::wstring_view ScopeView=L"HKCU:64";
inline constexpr std::size_t ScopeBytesMax=1024;
static_assert(sizeof(wchar_t)==2);
struct StructuralBinding {
 std::array<unsigned char,16> installation{},transaction{},operation{};
 std::array<unsigned char,32> scopeDigest{},canonicalDigest{};
};
namespace detail {
inline unsigned char digit(wchar_t c){return static_cast<unsigned char>(c<=L'9'?c-L'0':c-L'a'+10);}
template<std::size_t N> inline bool hex_bytes(std::wstring_view text,std::array<unsigned char,N>& bytes){
 if(text.size()!=N*2)return false;
 for(wchar_t ch:text)if(!ascii_lower_hex(ch))return false;
 for(std::size_t i=0;i<N;++i)bytes[i]=static_cast<unsigned char>((digit(text[2*i])<<4)|digit(text[2*i+1]));
 return true;
}
inline bool uuid_bytes(std::wstring_view text,std::array<unsigned char,16>& bytes){
 if(!uuid_v4(text))return false;
 std::array<wchar_t,32> hex{};std::size_t n=0;
 for(wchar_t ch:text)if(ch!=L'-'){
  if(n>=hex.size())return false;
  hex[n++]=ch;
 }
 return n==hex.size()&&hex_bytes(std::wstring_view(hex.data(),n),bytes);
}
inline bool append_component(std::string& out,std::wstring_view text){
 if(!utf16_text(text,240))return false;
 std::string bytes;
 for(std::size_t n=0;n<text.size();++n){
  std::uint32_t cp=static_cast<std::uint32_t>(text[n]);
  if(cp>=0xd800&&cp<=0xdbff){
   if(++n>=text.size())return false;
   const auto low=static_cast<std::uint32_t>(text[n]);
   if(low<0xdc00||low>0xdfff)return false;
   cp=0x10000U+((cp-0xd800U)<<10)+(low-0xdc00U);
  }
  generation_bytes_detail::append_utf8(bytes,cp);
  if(bytes.size()>ScopeBytesMax-4)return false;
 }
 if(bytes.empty()||bytes.size()>ScopeBytesMax-4||out.size()>ScopeBytesMax-4-bytes.size())return false;
 const auto length=static_cast<std::uint32_t>(bytes.size());
 // Network-order u32 UTF-8 BYTE length, then exact raw component bytes.
 for(const unsigned shift:{24U,16U,8U,0U})out.push_back(static_cast<char>((length>>shift)&0xffU));
 out+=bytes;
 return true;
}
}
inline std::optional<std::string> structural_scope_bytes(const GenerationIntentProjection& i){
 if(!valid_generation_projection(i))return std::nullopt;
 std::string out;
 // Scope is a stable binding, not a registry key selector. Existing
 // canonical (account, installation UUID) uniqueness and immutable root
 // checks remain mandatory. No locale/case/NFC/physical path rewriting.
 for(const std::wstring_view part:{ScopeDomain,std::wstring_view(i.account),
      std::wstring_view(i.public_plan.installation),std::wstring_view(i.public_plan.root),
      ScopeView,kPrivateScopeName})
  if(!detail::append_component(out,part))return std::nullopt;
 return out;
}

// Existing native exact canonical raw decoder and bounded CNG ledger,
// structural parity only. Actual trusted original issuer must prove same
// reviewed/held physical owner, accepted canonical root, exact original
// intent and phase before using this proposed mapping.
inline GenerationByteCheck project_structural_binding_once(std::string_view raw,
    GenerationDigestLedger& crypto,std::optional<StructuralBinding>& out){
 if(crypto.uncertain||crypto.algorithm||crypto.hash||(crypto.used&&!crypto.closed))return GenerationByteCheck::uncertain;
 if(out||crypto.used||crypto.closed||raw.empty()||raw.size()>kGenerationIntentMax)return GenerationByteCheck::refused;
 try{
  const std::string snapshot(raw);
  const auto decoded=decode_held_generation_intent(snapshot);
  if(!decoded)return GenerationByteCheck::refused;
  const auto scope=structural_scope_bytes(*decoded);
  StructuralBinding result{};
  if(!scope||scope->empty()||!detail::uuid_bytes(decoded->public_plan.installation,result.installation)||
     !detail::uuid_bytes(decoded->transaction,result.transaction)||!detail::uuid_bytes(decoded->operation,result.operation))
   return GenerationByteCheck::refused;
  GenerationHex scope_hex{},intent_hex{};
  if(!crypto.open_once()||!crypto.sha256(*scope,scope_hex)||!crypto.sha256(snapshot,intent_hex)||
      !crypto.close_known_once())return GenerationByteCheck::uncertain;
  if(!detail::hex_bytes(generation_hex_view(scope_hex),result.scopeDigest)||
     !detail::hex_bytes(generation_hex_view(intent_hex),result.canonicalDigest))
   return GenerationByteCheck::refused;
  out=result;return GenerationByteCheck::checked;
 }catch(...){
  return crypto.uncertain||crypto.algorithm||crypto.hash||(crypto.used&&!crypto.closed)?
      GenerationByteCheck::uncertain:GenerationByteCheck::refused;
 }
}
}
#endif
