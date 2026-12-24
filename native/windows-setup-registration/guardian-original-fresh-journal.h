#ifndef DIAGNOSTIC_HUB_GUARDIAN_ORIGINAL_FRESH_JOURNAL_H
#define DIAGNOSTIC_HUB_GUARDIAN_ORIGINAL_FRESH_JOURNAL_H

// Exact first-public forward fresh candidate-active journal projection.
// Raw bytes must come from actual independently retained journal.json,
// not a supplied fixture, wire projection, or bare registry postimage.
// This closes byte correspondence only; no file/root/owner/effect authority.
#include "private-generation-decoder.h"
#include <optional>
#include <string>
#include <string_view>
#include <utility>

namespace diagnostic_hub::windows_registration::guardian_original_fresh_journal {
inline constexpr std::size_t OriginalJournalMax=16384;
struct Fields {
 std::wstring transaction,installation,root,candidate_digest,candidate_version;
 std::uint64_t activated_at=0;
};
struct ExpectedFresh {
 // Separately selected actual original worker's current ordinary operation
 // under its same held original root/lock plus active candidate package.
 std::wstring authenticated_account,root,transaction,installation,candidate_digest,candidate_version,original_raw_sha256;
 std::uint64_t candidate_activated_at=0;
};
struct CorrelatedFresh {
 Fields exact_original;
 JournalSelectionV1 selected;
 std::string canonical_projection;
};
inline bool valid_fields(const Fields& f){
 return uuid_v4(f.transaction)&&uuid_v4(f.installation)&&f.transaction!=f.installation&&
   lexical_root(f.root)&&generation_digest(f.candidate_digest)&&version_text(f.candidate_version)&&
   f.activated_at&&f.activated_at<=kMaxSafeInteger;
}
inline std::optional<std::string> exact_original_bytes(const Fields& f){
 if(!valid_fields(f))return std::nullopt;
 using generation_bytes_detail::append_string;
 // Frozen SetupTransaction creates the fields in this order, then savePhase
 // updates existing phase and appends candidateActivatedAt; atomicSetupJSON
 // uses JSON.stringify(value,null,2), UTF-8, terminal '}' with no LF.
 std::string raw="{\n  \"schemaVersion\": 1,\n  \"product\": \"dev.diagnostichub.desktop\",\n  \"transactionId\": ";
 append_string(raw,f.transaction);raw+=",\n  \"installationId\": ";
 append_string(raw,f.installation);raw+=",\n  \"root\": ";
 append_string(raw,f.root);raw+=",\n  \"candidateDigest\": ";
 append_string(raw,f.candidate_digest);raw+=",\n  \"candidateVersion\": ";
 append_string(raw,f.candidate_version);
 raw+=",\n  \"oldDigest\": null,\n  \"phase\": \"candidate-active\",\n  \"candidateActivatedAt\": ";
 raw+=std::to_string(f.activated_at);raw+="\n}";
 return raw.size()<=OriginalJournalMax?std::optional<std::string>(std::move(raw)):std::nullopt;
}
inline std::optional<Fields> decode_observed_original(std::string_view raw){
 if(raw.empty()||raw.size()>OriginalJournalMax)return std::nullopt;
 try{
  generation_decode_detail::Cursor c(raw);Fields f{};
  if(!c.take("{\n  \"schemaVersion\": 1,\n  \"product\": \"dev.diagnostichub.desktop\",\n  \"transactionId\": ")||
     !c.text(f.transaction,36)||!c.take(",\n  \"installationId\": ")||!c.text(f.installation,36)||
     !c.take(",\n  \"root\": ")||!c.text(f.root,240)||!c.take(",\n  \"candidateDigest\": ")||
     !c.text(f.candidate_digest,64)||!c.take(",\n  \"candidateVersion\": ")||!c.text(f.candidate_version,128)||
     !c.take(",\n  \"oldDigest\": null,\n  \"phase\": \"candidate-active\",\n  \"candidateActivatedAt\": ")||
     !c.positive_integer(f.activated_at)||!c.take("\n}")||!c.ended())return std::nullopt;
  const auto rebuilt=exact_original_bytes(f);
  if(!rebuilt||std::string_view(*rebuilt)!=raw)return std::nullopt;
  return f;
 }catch(...){return std::nullopt;}
}
inline std::optional<CorrelatedFresh> correlate_first_forward(
    std::string_view actual_original_raw,std::wstring_view actual_original_raw_sha256,
    const ExpectedFresh& actual_expected,std::string_view raw_frame_projection,
    const GenerationIntentProjection& actual_intent){
 try{
  auto original=decode_observed_original(actual_original_raw);
  if(!original||!generation_account(actual_expected.authenticated_account)||
     !generation_digest(actual_expected.original_raw_sha256)||
     actual_original_raw_sha256!=std::wstring_view(actual_expected.original_raw_sha256)||
     original->activated_at!=actual_expected.candidate_activated_at||
     original->transaction!=actual_expected.transaction||original->installation!=actual_expected.installation||
     original->root!=actual_expected.root||original->candidate_digest!=actual_expected.candidate_digest||
     original->candidate_version!=actual_expected.candidate_version)return std::nullopt;
  JournalSelectionV1 selected{1,actual_expected.authenticated_account,original->installation,
    original->transaction,original->root,RegistrationJournalKind::install,
    RegistrationJournalDirection::forward,original->candidate_digest,original->candidate_version,
    std::nullopt,std::nullopt};
  auto exact=generation_decode_detail::exact_journal_selection_bytes(selected);
  if(!exact||std::string_view(*exact)!=raw_frame_projection||
     !valid_generation_projection(actual_intent)||actual_intent.prior||actual_intent.inverse_of||
     actual_intent.next_generation!=1||
     !journal_role_detail::selection_matches(actual_intent,nullptr,nullptr,selected))return std::nullopt;
  return CorrelatedFresh{std::move(*original),std::move(selected),std::move(*exact)};
 }catch(...){return std::nullopt;}
}
// Only this exact first-forward fresh route is addressed. OldDigest != null,
// update/repair, inverse/rollback and remove require their separately
// retained actual prior candidate/old manifest/version/cleanup state and
// raw original phase decoder. They are not waived or coerced into fresh.
} // namespace diagnostic_hub::windows_registration::guardian_original_fresh_journal
#endif
