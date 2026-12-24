#ifndef DIAGNOSTIC_HUB_WINDOWS_PRIVATE_GENERATION_DISPATCH_BYTES_H
#define DIAGNOSTIC_HUB_WINDOWS_PRIVATE_GENERATION_DISPATCH_BYTES_H

// Exact native binder for the pending product registration dispatch fence.
// No file/registry acquisition, process launch, effect, owner constructor or
// retry. The caller must actually retain independently selected raw bytes,
// actual ordinary namespace/key anchors and physical/journal custody.
#include "private-generation-decoder.h"
#include "private-generation-digest.h"
#include <algorithm>
#include <optional>
#include <string>
#include <utility>
#include <vector>

namespace diagnostic_hub::windows_registration {

inline constexpr std::size_t kGenerationDispatchFenceMax = 8192;

struct RawNamedGenerationReceipt {
    std::wstring operation_name;  // exact actual retained leaf name, not guessed from body.
    std::string raw_receipt;      // exact independently observed REG_BINARY bytes.
};
struct HeldGenerationDispatchBytes {
    std::string raw_intent;       // actual held fixed registration-intent.json.
    std::wstring intent_sha256;   // separately selected actual held intent digest; independently checked.
    std::string raw_journal_selection; // exact independently selected durable original journal projection.
    std::string raw_fence;        // actual held fixed registration-dispatch.json.
    std::optional<std::string> raw_before_head;
    std::vector<RawNamedGenerationReceipt> actual_before_receipts; // complete ordinary namespace, any order.
    std::string actual_before_public_state; // independent observed exact typed state; not a claimed postimage.
};
struct CheckedHeldGenerationDispatch {
    // BYTE qualification only, never an authority or process outcome.
    GenerationIntentProjection intent;
    JournalSelectionV1 journal;
    VerifiedGenerationBytes bytes;
    std::wstring fence_sha256;
};

namespace generation_dispatch_detail {
inline bool unresolved(const GenerationDigestLedger& crypto) {
    return crypto.uncertain || crypto.algorithm || crypto.hash || (crypto.used && !crypto.closed);
}
inline std::optional<GenerationByteInputs> decode_inputs(const HeldGenerationDispatchBytes& raw) {
    if (raw.raw_intent.empty() || raw.raw_intent.size()>kGenerationIntentMax ||
        !generation_digest(raw.intent_sha256) ||
        raw.raw_journal_selection.empty() || raw.raw_journal_selection.size()>kJournalSelectionBytesMax ||
        raw.raw_fence.empty() || raw.raw_fence.size()>kGenerationDispatchFenceMax ||
        (raw.raw_before_head && (raw.raw_before_head->empty() || raw.raw_before_head->size()>kGenerationHeadMax)) ||
        raw.actual_before_receipts.size()>=kDraftGenerationHistoryMax ||
        (raw.actual_before_receipts.empty()!=!raw.raw_before_head) ||
        raw.actual_before_public_state.empty() || raw.actual_before_public_state.size()>kGenerationIntentMax)
        return std::nullopt;
    auto intent=decode_held_generation_intent(raw.raw_intent);
    auto journal=decode_held_journal_selection_v1(raw.raw_journal_selection);
    if (!intent || !journal) return std::nullopt;
    GenerationByteInputs actual{std::move(*intent),std::move(*journal),raw.raw_intent,
        raw.intent_sha256,raw.raw_before_head,{}};
    actual.retained.reserve(raw.actual_before_receipts.size());
    for (const auto& item:raw.actual_before_receipts) {
        if (!uuid_v4(item.operation_name) || item.raw_receipt.empty() ||
            item.raw_receipt.size()>kGenerationReceiptMax) return std::nullopt;
        auto typed=decode_held_generation_receipt(item.raw_receipt);
        if (!typed || typed->operation!=item.operation_name) return std::nullopt;
        actual.retained.push_back({std::move(*typed),item.raw_receipt});
    }
    // The actual ordinary key enumerator must prove completeness and retain
    // corresponding handles by exact operation name; order here is based on
    // parsed generation, not registry enumeration order, external index or
    // supplied sequence. Native digest/role verifier checks all linkage.
    std::sort(actual.retained.begin(),actual.retained.end(),[](const auto& l,const auto& r){
        return l.typed.next_generation<r.typed.next_generation;
    });
    for (std::size_t n=0;n<actual.retained.size();++n)
        if (actual.retained[n].typed.next_generation!=static_cast<std::uint64_t>(n)+1)
            return std::nullopt;
    std::string expected_pre;
    generation_bytes_detail::append_image(expected_pre,actual.proposed.public_plan.pre);
    if (expected_pre!=raw.actual_before_public_state) return std::nullopt;
    return actual;
}

inline std::optional<std::string> expected_fence(
    const GenerationIntentProjection& i,const VerifiedGenerationBytes& checked,
    const GenerationHex& journal_hash,const std::optional<GenerationHex>& before_head_hash,
    const GenerationHex& before_receipts_hash,const GenerationHex& before_state_hash,
    const GenerationHex& next_head_hash) {
    if (!valid_generation_projection(i) || !generation_digest(checked.intent_digest) ||
        !generation_digest(checked.receipt_digest) || !generation_digest(checked.state_digest) ||
        checked.prior_head.has_value()!=before_head_hash.has_value()) return std::nullopt;
    using generation_bytes_detail::append_string;
    // Byte-compatible exact current handoff makeFence key order.
    std::string out="{\"schemaVersion\":1,\"product\":\"dev.diagnostichub.desktop\",\"policyVersion\":1,\"account\":";
    append_string(out,i.account);out+=",\"installation\":";
    append_string(out,i.public_plan.installation);out+=",\"root\":";
    append_string(out,i.public_plan.root);out+=",\"transaction\":";
    append_string(out,i.transaction);out+=",\"operation\":";
    append_string(out,i.operation);out+=",\"journalSelectionSHA256\":";
    append_string(out,generation_hex_view(journal_hash));out+=",\"intentSHA256\":";
    append_string(out,checked.intent_digest);out+=",\"originalHeadSHA256\":";
    if (before_head_hash) append_string(out,generation_hex_view(*before_head_hash)); else out+="null";
    out+=",\"originalReceiptsSHA256\":";
    append_string(out,generation_hex_view(before_receipts_hash));out+=",\"originalStateSHA256\":";
    append_string(out,generation_hex_view(before_state_hash));out+=",\"nextHeadSHA256\":";
    append_string(out,generation_hex_view(next_head_hash));out+=",\"nextReceiptSHA256\":";
    append_string(out,checked.receipt_digest);out+=",\"nextStateSHA256\":";
    append_string(out,checked.state_digest);out.push_back('}');
    if (out.size()>kGenerationDispatchFenceMax) return std::nullopt;
    return out;
}
} // namespace generation_dispatch_detail

inline GenerationByteCheck check_held_dispatch_generation_bytes_once(
    const HeldGenerationDispatchBytes& raw,
    GenerationDigestLedger& generation_crypto,GenerationDigestLedger& fence_crypto,
    std::optional<CheckedHeldGenerationDispatch>& output) {
    using namespace generation_dispatch_detail;
    if (unresolved(generation_crypto) || unresolved(fence_crypto)) return GenerationByteCheck::uncertain;
    if (&generation_crypto==&fence_crypto || output || generation_crypto.used || generation_crypto.closed ||
        fence_crypto.used || fence_crypto.closed) return GenerationByteCheck::refused;
    try {
        auto actual=decode_inputs(raw);
        if (!actual) return GenerationByteCheck::refused;
        std::optional<VerifiedGenerationBytes> checked;
        // Exactly the previously reviewed native canonical/CNG predecessor,
        // state, product journal role and immutable receipt/head verifier.
        const auto state=check_generation_bytes_once(*actual,generation_crypto,checked);
        if (state!=GenerationByteCheck::checked) return state;
        if (!checked || unresolved(generation_crypto) || !generation_crypto.closed ||
            checked->before_state!=raw.actual_before_public_state ||
            checked->prior_head!=raw.raw_before_head || checked->prior_receipts.size()!=actual->retained.size())
            return unresolved(generation_crypto)?GenerationByteCheck::uncertain:GenerationByteCheck::refused;
        for (std::size_t n=0;n<checked->prior_receipts.size();++n)
            if (checked->prior_receipts[n].first!=actual->retained[n].typed.operation ||
                checked->prior_receipts[n].second!=actual->retained[n].raw_receipt)
                return GenerationByteCheck::refused;

        GenerationHex journal_hash{},before_receipts_hash{},before_state_hash{},next_head_hash{},fence_hash{};
        std::optional<GenerationHex> before_head_hash;
        // This second explicitly owned CNG ledger is for actual raw complete
        // immutable fence correspondence; every SHA input is bounded.
        if (!fence_crypto.open_once() ||
            !fence_crypto.sha256(raw.raw_journal_selection,journal_hash) ||
            !fence_crypto.sha256(raw.actual_before_public_state,before_state_hash) ||
            !fence_crypto.sha256(checked->new_head,next_head_hash)) return GenerationByteCheck::uncertain;
        if (raw.raw_before_head) {
            before_head_hash.emplace();
            if (!fence_crypto.sha256(*raw.raw_before_head,*before_head_hash))
                return GenerationByteCheck::uncertain;
        }
        // JS originalReceiptsSHA256 = SHA256(JSON.stringify(
        //   ordered raw receipt SHA256 values)); no lengths or caller index
        // admitted in place of this independently recomputed byte list.
        std::string index="[";
        for (std::size_t n=0;n<checked->prior_receipts.size();++n) {
            GenerationHex digest{};
            if (!fence_crypto.sha256(checked->prior_receipts[n].second,digest))
                return GenerationByteCheck::uncertain;
            if (n!=0) index.push_back(',');
            generation_bytes_detail::append_string(index,generation_hex_view(digest));
        }
        index.push_back(']');
        if (!fence_crypto.sha256(index,before_receipts_hash)) return GenerationByteCheck::uncertain;
        const auto expected=expected_fence(actual->proposed,*checked,journal_hash,before_head_hash,
            before_receipts_hash,before_state_hash,next_head_hash);
        if (!expected || *expected!=raw.raw_fence) {
            // Exact ordinary mismatch is not authority. A known crypto
            // close is the only cleanup here; unknown close is retained.
            return fence_crypto.close_known_once()?GenerationByteCheck::refused:GenerationByteCheck::uncertain;
        }
        if (!fence_crypto.sha256(raw.raw_fence,fence_hash) || !fence_crypto.close_known_once())
            return GenerationByteCheck::uncertain;

        CheckedHeldGenerationDispatch verified{std::move(actual->proposed),std::move(actual->selected_journal),
            std::move(*checked),std::wstring(generation_hex_view(fence_hash))};
        output.emplace(std::move(verified));
        return GenerationByteCheck::checked;
    } catch (...) {
        // If an allocation/other exception happened with native crypto live,
        // keep its original owning ledger. Never implicitly close or retry.
        return unresolved(generation_crypto)||unresolved(fence_crypto)?
            GenerationByteCheck::uncertain:GenerationByteCheck::refused;
    }
}

// Actual guarded writer must construct this input from its independently
// retained fixed-slot byte/identity proof and complete ordinary named keys,
// then keep both CNG ledgers and every anchor alive on uncertainty. No
// caller-provided projection/fence string, source-shaped receipt or parse
// result alone grants the FutureProductAdmission constructor or effect.
} // namespace diagnostic_hub::windows_registration
#endif
