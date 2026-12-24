#ifndef DIAGNOSTIC_HUB_WINDOWS_PRIVATE_GENERATION_CONTRACT_H
#define DIAGNOSTIC_HUB_WINDOWS_PRIVATE_GENERATION_CONTRACT_H

// Dormant pure native byte projection, not a registry decoder or SHA provider.
// The existing canonical intent's exact bytes must be independently held and
// compared against this projection. No caller supplied digest authorizes a
// transaction. Native hash verification, complete held history and physical
// admission are deliberately absent; this code cannot enable product effects.
#include "public-record-contract.h"
#include <string>
#include <string_view>
#include <optional>
#include <cstdint>

namespace diagnostic_hub::windows_registration {

inline constexpr std::size_t kGenerationIntentMax = 65536;
inline constexpr std::size_t kGenerationHeadMax = 2048;
inline constexpr std::size_t kDraftGenerationHistoryMax = 256;
inline constexpr std::string_view kReceiptPrefix =
    "{\"schemaVersion\":1,\"assertion\":\"transactional-postimage\",\"intent\":";
inline constexpr std::size_t kGenerationReceiptMax =
    kGenerationIntentMax + kReceiptPrefix.size() + 1;

// Proposed fixed storage schema. Scope parent is separately held under the
// current canonical account. These are not exported arbitrary path inputs.
// <installation UUID> has exactly Head REG_BINARY and child receipt keys.
// <operation UUID> has exactly Receipt REG_BINARY, no children, immutable.
// The private parent itself and its other installations are never modified
// or enumerated by this pure contract. No initialization authority here.
inline constexpr std::wstring_view kPrivateScopeName = L"SetupRegistrationReceiptsV1";
inline constexpr std::wstring_view kPrivateHeadName = L"Head";
inline constexpr std::wstring_view kPrivateReceiptName = L"Receipt";

struct GenerationPointer {
    std::uint64_t generation;
    std::wstring operation;
    std::wstring receipt; // canonical SHA-256 lowercase hex.
};
struct GenerationIntentProjection {
    std::wstring account;
    PublicPlan public_plan;
    std::wstring transaction;
    std::wstring operation;
    std::optional<GenerationPointer> prior;
    std::uint64_t next_generation;
    std::wstring payload;
    std::optional<std::wstring> inverse_of;
};

inline bool generation_digest(std::wstring_view s) {
    if (s.size() != 64) return false;
    for (const auto c : s) if (!ascii_lower_hex(c)) return false;
    return true;
}
inline bool generation_account(std::wstring_view s) {
    // Canonical exact subset already defined by the frozen corrected intent.
    constexpr std::wstring_view prefix = L"S-1-5-21-";
    if (s.size() < 16 || s.size() > 52 || s.substr(0, prefix.size()) != prefix) return false;
    std::size_t start = prefix.size(), count = 0;
    for (std::size_t pos = start; pos <= s.size(); ++pos) {
        if (pos != s.size() && s[pos] != L'-') continue;
        if (++count > 4 || pos == start || pos - start > 10 || s[start] == L'0')
            return false;
        std::uint64_t value = 0;
        for (std::size_t i = start; i < pos; ++i) {
            if (!ascii_digit(s[i])) return false;
            value = value * 10 + static_cast<unsigned>(s[i] - L'0');
        }
        if (value == 0 || value > 4294967295ULL) return false;
        start = pos + 1;
    }
    return count == 4;
}
inline bool valid_generation_projection(const GenerationIntentProjection& i) {
    const auto& p = i.public_plan;
    if (!generation_account(i.account) || !exact_public_projection(p) ||
        !uuid_v4(i.transaction) || !uuid_v4(i.operation) ||
        i.transaction == p.installation || i.operation == p.installation ||
        i.transaction == i.operation || !generation_digest(i.payload)) return false;
    if (i.next_generation == 0 || i.next_generation > kMaxSafeInteger) return false;
    if (i.prior) {
        if (i.prior->generation == 0 || i.prior->generation >= kMaxSafeInteger ||
            i.next_generation != i.prior->generation + 1 ||
            !uuid_v4(i.prior->operation) || i.prior->operation == i.operation ||
            !generation_digest(i.prior->receipt) || p.action == PublicAction::fresh)
            return false;
    } else if (i.next_generation != 1 || p.action != PublicAction::fresh) {
        return false;
    }
    if (p.action == PublicAction::inverse)
        return i.prior && i.inverse_of && *i.inverse_of == i.prior->operation;
    return !i.inverse_of;
}

namespace generation_bytes_detail {
inline void append_utf8(std::string& out, std::uint32_t cp) {
    if (cp <= 0x7f) out.push_back(static_cast<char>(cp));
    else if (cp <= 0x7ff) {
        out.push_back(static_cast<char>(0xc0 | (cp >> 6)));
        out.push_back(static_cast<char>(0x80 | (cp & 63)));
    } else if (cp <= 0xffff) {
        out.push_back(static_cast<char>(0xe0 | (cp >> 12)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 63)));
        out.push_back(static_cast<char>(0x80 | (cp & 63)));
    } else {
        out.push_back(static_cast<char>(0xf0 | (cp >> 18)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 63)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 63)));
        out.push_back(static_cast<char>(0x80 | (cp & 63)));
    }
}

// Exactly JSON.stringify string escaping for the already admitted field
// repertoire: controls and lone UTF-16 surrogates refused by utf16_text.
// Non-ASCII scalar values are literal UTF-8, including U+2028 and U+2029.
// This function is private to pure projection. No unvalidated raw JSON
// fragments are interpolated; only independently checked field strings.
inline void append_string(std::string& out, std::wstring_view s) {
    out.push_back('"');
    for (std::size_t n = 0; n < s.size(); ++n) {
        auto cp = static_cast<std::uint32_t>(s[n]);
        if (cp == '\\' || cp == '"') out.push_back('\\');
        if (cp >= 0xd800 && cp <= 0xdbff) {
            const auto low = static_cast<std::uint32_t>(s[++n]);
            cp = 0x10000 + ((cp - 0xd800) << 10) + (low - 0xdc00);
        }
        append_utf8(out, cp);
    }
    out.push_back('"');
}
inline std::string_view action(PublicAction a) {
    switch (a) {
        case PublicAction::fresh: return "\"fresh\"";
        case PublicAction::repair: return "\"repair\"";
        case PublicAction::remove: return "\"remove\"";
        case PublicAction::inverse: return "\"inverse\"";
    }
    return {};
}
inline void append_image(std::string& out, const std::optional<PublicImage>& image) {
    if (!image) { out += "null"; return; }
    out.push_back('[');
    for (std::size_t n = 0; n < kPublicNames.size(); ++n) {
        if (n != 0) out.push_back(',');
        out.push_back('[');
        append_string(out, kPublicNames[n]);
        out += ",\"REG_SZ\",";
        append_string(out, image->values[n]);
        out.push_back(']');
    }
    out.push_back(']');
}
inline void append_pointer(std::string& out, const std::optional<GenerationPointer>& prior) {
    if (!prior) { out += "null"; return; }
    out += "{\"generation\":" + std::to_string(prior->generation) + ",\"operation\":";
    append_string(out, prior->operation);
    out += ",\"receipt\":";
    append_string(out, prior->receipt);
    out.push_back('}');
}
} // namespace generation_bytes_detail

inline std::optional<std::string> canonical_generation_intent(const GenerationIntentProjection& i) {
    if (!valid_generation_projection(i)) return std::nullopt;
    using namespace generation_bytes_detail;
    std::string out = "{\"schemaVersion\":1,\"account\":";
    append_string(out, i.account);
    out += ",\"installation\":";
    append_string(out, i.public_plan.installation);
    out += ",\"transaction\":";
    append_string(out, i.transaction);
    out += ",\"operation\":";
    append_string(out, i.operation);
    out += ",\"root\":";
    append_string(out, i.public_plan.root);
    out += ",\"view\":64,\"action\":";
    out += action(i.public_plan.action);
    out += ",\"prior\":";
    append_pointer(out, i.prior);
    out += ",\"nextGeneration\":" + std::to_string(i.next_generation) + ",\"pre\":";
    append_image(out, i.public_plan.pre);
    out += ",\"post\":";
    append_image(out, i.public_plan.post);
    out += ",\"payload\":";
    append_string(out, i.payload);
    out += ",\"inverseOf\":";
    if (i.inverse_of) append_string(out, *i.inverse_of);
    else out += "null";
    out.push_back('}');
    if (out.size() > kGenerationIntentMax) return std::nullopt;
    return out;
}

inline std::optional<std::string> canonical_generation_receipt(const GenerationIntentProjection& i) {
    const auto intent = canonical_generation_intent(i);
    if (!intent) return std::nullopt;
    std::string out(kReceiptPrefix);
    out += *intent;
    out.push_back('}');
    if (out.size() > kGenerationReceiptMax) return std::nullopt;
    return out;
}

inline std::optional<std::string> canonical_generation_state(const GenerationIntentProjection& i) {
    if (!canonical_generation_intent(i)) return std::nullopt;
    std::string out;
    generation_bytes_detail::append_image(out, i.public_plan.post);
    return out;
}

inline std::optional<std::string> canonical_generation_head_draft(
    const GenerationIntentProjection& i, std::wstring_view receipt_sha256,
    std::wstring_view state_sha256) {
    if (!canonical_generation_intent(i) || !generation_digest(receipt_sha256) ||
        !generation_digest(state_sha256)) return std::nullopt;
    using generation_bytes_detail::append_string;
    std::string out = "{\"schemaVersion\":1,\"account\":";
    append_string(out, i.account);
    out += ",\"installation\":";
    append_string(out, i.public_plan.installation);
    out += ",\"root\":";
    append_string(out, i.public_plan.root);
    out += ",\"view\":64,\"generation\":" + std::to_string(i.next_generation) + ",\"operation\":";
    append_string(out, i.operation);
    out += ",\"receipt\":";
    append_string(out, receipt_sha256);
    out += ",\"state\":";
    append_string(out, state_sha256);
    out.push_back('}');
    if (out.size() > kGenerationHeadMax) return std::nullopt;
    return out;
}

// No decoder, native hashing, ledger, Win32 calls, commit or effect entry.
// Later native admission must obtain independent physical bytes and SHA-256,
// decode complete held history, compare canonical bytes and one-winner head;
// supplying this draft record alone never grants write or recovery authority.

} // namespace diagnostic_hub::windows_registration
#endif
