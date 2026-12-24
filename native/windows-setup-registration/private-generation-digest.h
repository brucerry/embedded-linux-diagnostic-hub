#ifndef DIAGNOSTIC_HUB_WINDOWS_PRIVATE_GENERATION_DIGEST_H
#define DIAGNOSTIC_HUB_WINDOWS_PRIVATE_GENERATION_DIGEST_H

// Dormant native exact byte/hash correlation. No decoder, registry IO,
// process/physical admission, exported helper or effect capability.
// CNG handles belong to the caller-retained ledger; no implicit destructor.
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#endif
#include <windows.h>
#include <bcrypt.h>
#include <array>
#include <cstring>
#include <optional>
#include <string>
#include <string_view>
#include <vector>
#include <utility>
#include "private-generation-journal-policy.h"

namespace diagnostic_hub::windows_registration {

using GenerationHex = std::array<wchar_t, 64>;
inline std::wstring_view generation_hex_view(const GenerationHex& h) {
    return std::wstring_view(h.data(), h.size());
}

struct GenerationDigestLedger {
    BCRYPT_ALG_HANDLE algorithm = nullptr;
    BCRYPT_HASH_HANDLE hash = nullptr;
    DWORD object_length = 0;
    bool used = false, uncertain = false, closed = false;
    std::array<UCHAR, 65536> object{};
    std::array<UCHAR, kGenerationReceiptMax> input{};
    GenerationDigestLedger() = default;
    GenerationDigestLedger(const GenerationDigestLedger&) = delete;
    GenerationDigestLedger& operator=(const GenerationDigestLedger&) = delete;

    bool open_once() {
        if (used || algorithm || hash || uncertain || closed) { uncertain = true; return false; }
        used = true;
        const auto rc = BCryptOpenAlgorithmProvider(
            &algorithm, BCRYPT_SHA256_ALGORITHM, MS_PRIMITIVE_PROVIDER, 0);
        if (rc != 0 || !algorithm || algorithm == INVALID_HANDLE_VALUE) {
            uncertain = true; return false;
        }
        DWORD returned = 0;
        if (BCryptGetProperty(algorithm, BCRYPT_OBJECT_LENGTH,
                reinterpret_cast<PUCHAR>(&object_length), static_cast<ULONG>(sizeof(object_length)),
                &returned, 0) != 0 || returned != sizeof(object_length) ||
                object_length == 0 || object_length > object.size()) {
            uncertain = true; return false;
        }
        DWORD hash_length = 0;
        returned = 0;
        if (BCryptGetProperty(algorithm, BCRYPT_HASH_LENGTH,
                reinterpret_cast<PUCHAR>(&hash_length), static_cast<ULONG>(sizeof(hash_length)),
                &returned, 0) != 0 || returned != sizeof(hash_length) || hash_length != 32) {
            uncertain = true; return false;
        }
        return true;
    }

    bool sha256(std::string_view raw, GenerationHex& out) {
        if (!used || !algorithm || hash || uncertain || closed ||
                raw.empty() || raw.size() > input.size()) {
            uncertain = true; return false;
        }
        // Separate bounded mutable API input, never pass a pointer to the
        // caller's held immutable canonical bytes to BCryptHashData.
        std::memcpy(input.data(), raw.data(), raw.size());
        const auto created = BCryptCreateHash(
            algorithm, &hash, object.data(), object_length, nullptr, 0, 0);
        if (created != 0 || !hash || hash == INVALID_HANDLE_VALUE || hash == algorithm) {
            uncertain = true; return false;
        }
        if (BCryptHashData(hash, input.data(), static_cast<ULONG>(raw.size()), 0) != 0) {
            uncertain = true; return false;
        }
        std::array<UCHAR, 32> digest{};
        if (BCryptFinishHash(hash, digest.data(), static_cast<ULONG>(digest.size()), 0) != 0) {
            uncertain = true; return false;
        }
        if (BCryptDestroyHash(hash) != 0) { uncertain = true; return false; }
        hash = nullptr; // only acknowledged close frees the object buffer for reuse.
        constexpr std::wstring_view digits = L"0123456789abcdef";
        for (std::size_t i = 0; i < digest.size(); ++i) {
            out[2*i] = digits[digest[i] >> 4];
            out[2*i+1] = digits[digest[i] & 15U];
        }
        return true;
    }

    bool close_known_once() {
        if (!used || !algorithm || hash || uncertain || closed) { uncertain = true; return false; }
        if (BCryptCloseAlgorithmProvider(algorithm, 0) != 0) { uncertain = true; return false; }
        algorithm = nullptr;
        closed = true;
        return true;
    }
};

// Raw bytes must actually be independently held/named original records,
// not arbitrary caller/vendor memory. Typed projection is independently
// checked by full exact native canonical re-encoding against those bytes.
struct ObservedGenerationReceipt {
    GenerationIntentProjection typed;
    std::string raw_receipt;
};
struct GenerationByteInputs {
    GenerationIntentProjection proposed;
    JournalSelectionV1 selected_journal;
    std::string raw_intent;
    std::wstring expected_intent_digest;
    std::optional<std::string> raw_prior_head;
    std::vector<ObservedGenerationReceipt> retained;
};
struct VerifiedGenerationBytes {
    // This is a checked BYTE relation only. It grants no physical/registry
    // authority, cannot authenticate the source of supplied bytes, and
    // must never itself construct the private effect admission.
    std::optional<std::string> prior_head;
    std::vector<std::pair<std::wstring, std::string>> prior_receipts;
    std::string new_receipt, new_head, before_state, after_state;
    std::wstring intent_digest, receipt_digest, state_digest;
};
enum class GenerationByteCheck { refused, checked, uncertain };

namespace native_generation_digest_detail {
struct CanonicalRecord {
    std::string receipt, state;
    GenerationHex receipt_hash{}, state_hash{};
};
inline std::optional<CanonicalRecord> checked_record(const GenerationIntentProjection& i,
                                                      const std::string* expected) {
    const auto receipt = canonical_generation_receipt(i);
    const auto state = canonical_generation_state(i);
    if (!receipt || !state || (expected && *receipt != *expected)) return std::nullopt;
    CanonicalRecord out;
    out.receipt = *receipt;
    out.state = *state;
    return out;
}
} // namespace native_generation_digest_detail

inline GenerationByteCheck check_generation_bytes_once(
    const GenerationByteInputs& actual, GenerationDigestLedger& crypto,
    std::optional<VerifiedGenerationBytes>& output) {
    if (crypto.uncertain || crypto.algorithm || crypto.hash || (crypto.used && !crypto.closed))
        return GenerationByteCheck::uncertain;
    if (output || crypto.used || crypto.closed || actual.retained.size() >= kDraftGenerationHistoryMax ||
        (actual.retained.empty() != !actual.raw_prior_head) ||
        !generation_digest(actual.expected_intent_digest)) return GenerationByteCheck::refused;

    // Canonicalize bounded data before acquiring crypto handles. The actual
    // outer owner must retain all independent original physical/registry
    // views and catch an allocation failure; this routine performs no IO to
    // acquire those authorities and does not free them.
    const auto wanted_intent = canonical_generation_intent(actual.proposed);
    if (!wanted_intent || *wanted_intent != actual.raw_intent) return GenerationByteCheck::refused;
    std::vector<GenerationIntentProjection> typed;
    std::vector<native_generation_digest_detail::CanonicalRecord> records;
    typed.reserve(actual.retained.size());
    records.reserve(actual.retained.size());
    for (const auto& item : actual.retained) {
        auto r = native_generation_digest_detail::checked_record(item.typed, &item.raw_receipt);
        if (!r) return GenerationByteCheck::refused;
        typed.push_back(item.typed);
        records.push_back(std::move(*r));
    }
    // Cross-class/transaction-role and same-journal policy, exact typed public
    // structure, full current predecessor/state linkage (hashes still below).
    if (!journal_role_policy_v1_shape(typed, actual.proposed, actual.selected_journal))
        return GenerationByteCheck::refused;
    auto next = native_generation_digest_detail::checked_record(actual.proposed, nullptr);
    if (!next) return GenerationByteCheck::refused;
    GenerationHex intent_hash{};
    if (!crypto.open_once() || !crypto.sha256(actual.raw_intent, intent_hash))
        return GenerationByteCheck::uncertain;
    for (auto& item : records) {
        if (!crypto.sha256(item.receipt, item.receipt_hash) ||
                !crypto.sha256(item.state, item.state_hash)) return GenerationByteCheck::uncertain;
    }
    if (!crypto.sha256(next->receipt, next->receipt_hash) ||
        !crypto.sha256(next->state, next->state_hash) ||
        !crypto.close_known_once()) return GenerationByteCheck::uncertain;

    // All native cryptographic handles acknowledged closed before allocations
    // or any possible output of checked canonical records. Verify digest chain
    // from complete ordered raw receipts, not producer digest/label assertions.
    if (generation_hex_view(intent_hash) != std::wstring_view(actual.expected_intent_digest))
        return GenerationByteCheck::refused;
    for (std::size_t i = 1; i < records.size(); ++i) {
        if (!typed[i].prior ||
            std::wstring_view(typed[i].prior->receipt) != generation_hex_view(records[i-1].receipt_hash))
            return GenerationByteCheck::refused;
    }
    if (!records.empty()) {
        const auto& last = records.back();
        if (!actual.proposed.prior ||
            std::wstring_view(actual.proposed.prior->receipt) != generation_hex_view(last.receipt_hash))
            return GenerationByteCheck::refused;
        const auto head = canonical_generation_head_draft(typed.back(),
            generation_hex_view(last.receipt_hash), generation_hex_view(last.state_hash));
        if (!head || !actual.raw_prior_head || *head != *actual.raw_prior_head)
            return GenerationByteCheck::refused;
    } else if (actual.proposed.prior || actual.raw_prior_head) return GenerationByteCheck::refused;
    const auto next_head = canonical_generation_head_draft(actual.proposed,
        generation_hex_view(next->receipt_hash), generation_hex_view(next->state_hash));
    if (!next_head) return GenerationByteCheck::refused;
    VerifiedGenerationBytes result;
    result.prior_head = actual.raw_prior_head;
    result.prior_receipts.reserve(records.size());
    for (std::size_t i = 0; i < records.size(); ++i)
        result.prior_receipts.emplace_back(typed[i].operation, std::move(records[i].receipt));
    result.before_state = records.empty() ? "null" : std::move(records.back().state);
    result.after_state = std::move(next->state);
    result.new_receipt = std::move(next->receipt);
    result.new_head = *next_head;
    result.intent_digest = generation_hex_view(intent_hash);
    result.receipt_digest = generation_hex_view(next->receipt_hash);
    result.state_digest = generation_hex_view(next->state_hash);
    output.emplace(std::move(result));
    return GenerationByteCheck::checked;
}

// No caller, decoder, native effect or evidence registration. The future
// exact selected physical provider must retain input identities and ensure
// this verifier's typed/raw records came from the actual complete history.

} // namespace diagnostic_hub::windows_registration
#endif
