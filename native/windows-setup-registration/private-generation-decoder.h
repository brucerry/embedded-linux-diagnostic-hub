#ifndef DIAGNOSTIC_HUB_WINDOWS_PRIVATE_GENERATION_DECODER_H
#define DIAGNOSTIC_HUB_WINDOWS_PRIVATE_GENERATION_DECODER_H

// Native decoder for the exact held product intent/receipt/journal-selection
// bytes. No generic JSON parser, registry/FS acquisition, hashing, process,
// caller, effect, or authority. Complete canonical re-encode remains required.
#include "private-generation-journal-policy.h"
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <utility>

namespace diagnostic_hub::windows_registration {

inline constexpr std::size_t kJournalSelectionBytesMax = 4096;
static_assert(sizeof(wchar_t) == 2, "Windows UTF-16 code units required");

namespace generation_decode_detail {
class Cursor final {
    std::string_view raw_;
    std::size_t p_ = 0;
    bool next(std::uint32_t& byte) {
        if (p_ == raw_.size()) return false;
        byte = static_cast<unsigned char>(raw_[p_++]);
        return true;
    }
    bool utf8_scalar(std::uint32_t first,std::uint32_t& scalar) {
        if (first <= 0x7fU) { scalar=first; return true; }
        unsigned remaining=0;
        std::uint32_t lower=0;
        if (first >= 0xc2U && first <= 0xdfU) {
            scalar=first & 0x1fU; remaining=1; lower=0x80U;
        } else if (first >= 0xe0U && first <= 0xefU) {
            scalar=first & 0x0fU; remaining=2; lower=0x800U;
        } else if (first >= 0xf0U && first <= 0xf4U) {
            scalar=first & 0x07U; remaining=3; lower=0x10000U;
        } else return false;
        for (unsigned n=0;n<remaining;++n) {
            std::uint32_t b=0;
            if (!next(b) || b<0x80U || b>0xbfU) return false;
            scalar=(scalar<<6) | (b&0x3fU);
        }
        return scalar>=lower && scalar<=0x10ffffU && !(scalar>=0xd800U && scalar<=0xdfffU);
    }
    static bool append_scalar(std::wstring& s,std::uint32_t cp,std::size_t limit) {
        if (cp<0x20U || cp==0x7fU || cp>0x10ffffU ||
            (cp>=0xd800U && cp<=0xdfffU)) return false;
        if (cp<=0xffffU) {
            if (s.size()>=limit) return false;
            s.push_back(static_cast<wchar_t>(cp));
        } else {
            if (s.size()>limit || limit-s.size()<2) return false;
            const auto v=cp-0x10000U;
            s.push_back(static_cast<wchar_t>(0xd800U+(v>>10)));
            s.push_back(static_cast<wchar_t>(0xdc00U+(v&0x3ffU)));
        }
        return true;
    }
public:
    explicit Cursor(std::string_view raw):raw_(raw){}
    bool take(std::string_view literal) {
        if (literal.size()>raw_.size()-p_ || raw_.substr(p_,literal.size())!=literal) return false;
        p_+=literal.size();return true;
    }
    bool ended() const {return p_==raw_.size();}
    bool text(std::wstring& out,std::size_t max_units) {
        if (!take("\"")) return false;
        std::wstring s;
        while (p_<raw_.size()) {
            std::uint32_t b=0,cp=0;
            if (!next(b)) return false;
            if (b==0x22U) {
                if (!utf16_text(s,max_units)) return false;
                out=std::move(s);return true;
            }
            if (b==0x5cU) {
                if (!next(cp) || (cp!=0x22U && cp!=0x5cU)) return false;
                // The admitted field repertoire excludes JSON controls and
                // unpaired UTF16; canonical encoder only escapes these two.
            } else if (!utf8_scalar(b,cp)) return false;
            if (!append_scalar(s,cp,max_units)) return false;
        }
        return false;
    }
    bool positive_integer(std::uint64_t& out) {
        if (p_==raw_.size() || raw_[p_]<'1' || raw_[p_]>'9') return false;
        std::uint64_t value=0;
        while (p_<raw_.size() && raw_[p_]>='0' && raw_[p_]<='9') {
            const auto digit=static_cast<unsigned>(raw_[p_]-'0');
            if (value>(kMaxSafeInteger-digit)/10) return false;
            value=value*10+digit;++p_;
        }
        if (value==0 || value>kMaxSafeInteger) return false;
        out=value;return true;
    }
    bool nullable_text(std::optional<std::wstring>& out,std::size_t limit) {
        if (take("null")) {out.reset();return true;}
        std::wstring value;
        if (!text(value,limit)) return false;
        out.emplace(std::move(value));return true;
    }
    bool action(PublicAction& out) {
        if (take("\"fresh\"")) out=PublicAction::fresh;
        else if (take("\"repair\"")) out=PublicAction::repair;
        else if (take("\"remove\"")) out=PublicAction::remove;
        else if (take("\"inverse\"")) out=PublicAction::inverse;
        else return false;
        return true;
    }
    bool prior(std::optional<GenerationPointer>& out) {
        if (take("null")) {out.reset();return true;}
        GenerationPointer v{};
        if (!take("{\"generation\":") || !positive_integer(v.generation) ||
            !take(",\"operation\":") || !text(v.operation,36) ||
            !take(",\"receipt\":") || !text(v.receipt,64) || !take("}")) return false;
        out.emplace(std::move(v));return true;
    }
    bool image(std::optional<PublicImage>& out) {
        if (take("null")) {out.reset();return true;}
        if (!take("[")) return false;
        PublicImage v{};
        for (std::size_t n=0;n<kPublicNames.size();++n) {
            std::wstring name;
            if ((n!=0 && !take(",")) || !take("[") || !text(name,kMaxPublicNameUnits) ||
                std::wstring_view(name)!=kPublicNames[n] || !take(",\"REG_SZ\",") ||
                !text(v.values[n],kMaxPublicValueUnits) || !take("]")) return false;
        }
        if (!take("]")) return false;
        out.emplace(std::move(v));return true;
    }
    bool journal_kind(RegistrationJournalKind& out) {
        if (take("\"install\"")) out=RegistrationJournalKind::install;
        else if (take("\"remove\"")) out=RegistrationJournalKind::remove;
        else return false;
        return true;
    }
    bool journal_direction(RegistrationJournalDirection& out) {
        if (take("\"forward\"")) out=RegistrationJournalDirection::forward;
        else if (take("\"inverse\"")) out=RegistrationJournalDirection::inverse;
        else return false;
        return true;
    }
};

inline std::optional<std::string> exact_journal_selection_bytes(const JournalSelectionV1& j) {
    // Same field order as the actual JS current handoff SELECT array. This
    // only projects parsed bytes, not the original durable journal's
    // physical identity, phase or authentication.
    if (j.policy_version!=1 || !generation_account(j.account) ||
        !uuid_v4(j.installation_id) || !uuid_v4(j.transaction_id) ||
        j.installation_id==j.transaction_id || !lexical_root(j.root) ||
        !generation_digest(j.candidate_digest) || !version_text(j.candidate_version) ||
        j.old_digest.has_value()!=j.old_version.has_value() ||
        (j.old_digest && (!generation_digest(*j.old_digest) || !version_text(*j.old_version))) ||
        (j.kind!=RegistrationJournalKind::install && j.kind!=RegistrationJournalKind::remove) ||
        (j.direction!=RegistrationJournalDirection::forward && j.direction!=RegistrationJournalDirection::inverse))
        return std::nullopt;
    using generation_bytes_detail::append_string;
    std::string out="{\"policyVersion\":1,\"account\":";
    append_string(out,j.account);out+=",\"installationId\":";
    append_string(out,j.installation_id);out+=",\"transactionId\":";
    append_string(out,j.transaction_id);out+=",\"root\":";
    append_string(out,j.root);out+=",\"kind\":";
    out+=j.kind==RegistrationJournalKind::install?"\"install\"":"\"remove\"";
    out+=",\"direction\":";
    out+=j.direction==RegistrationJournalDirection::forward?"\"forward\"":"\"inverse\"";
    out+=",\"candidateDigest\":";
    append_string(out,j.candidate_digest);out+=",\"candidateVersion\":";
    append_string(out,j.candidate_version);out+=",\"oldDigest\":";
    if (j.old_digest) append_string(out,*j.old_digest); else out+="null";
    out+=",\"oldVersion\":";
    if (j.old_version) append_string(out,*j.old_version); else out+="null";
    out.push_back('}');
    if (out.size()>kJournalSelectionBytesMax) return std::nullopt;
    return out;
}
} // namespace generation_decode_detail

inline std::optional<GenerationIntentProjection> decode_held_generation_intent(std::string_view raw) {
    if (raw.empty() || raw.size()>kGenerationIntentMax) return std::nullopt;
    try {
        generation_decode_detail::Cursor c(raw);
        GenerationIntentProjection i{};
        if (!c.take("{\"schemaVersion\":1,\"account\":") || !c.text(i.account,52) ||
            !c.take(",\"installation\":") || !c.text(i.public_plan.installation,36) ||
            !c.take(",\"transaction\":") || !c.text(i.transaction,36) ||
            !c.take(",\"operation\":") || !c.text(i.operation,36) ||
            !c.take(",\"root\":") || !c.text(i.public_plan.root,240) ||
            !c.take(",\"view\":64,\"action\":") || !c.action(i.public_plan.action) ||
            !c.take(",\"prior\":") || !c.prior(i.prior) ||
            !c.take(",\"nextGeneration\":") || !c.positive_integer(i.next_generation) ||
            !c.take(",\"pre\":") || !c.image(i.public_plan.pre) ||
            !c.take(",\"post\":") || !c.image(i.public_plan.post) ||
            !c.take(",\"payload\":") || !c.text(i.payload,64) ||
            !c.take(",\"inverseOf\":") || !c.nullable_text(i.inverse_of,36) ||
            !c.take("}") || !c.ended()) return std::nullopt;
        const auto exact=canonical_generation_intent(i);
        if (!exact || std::string_view(*exact)!=raw) return std::nullopt;
        return i;
    } catch (...) {
        // Bounded decoder owns no acquired handle. Caller retains actual
        // original input and treats no value as refusal, never as no effect.
        return std::nullopt;
    }
}

inline std::optional<GenerationIntentProjection> decode_held_generation_receipt(std::string_view raw) {
    if (raw.size()<=kReceiptPrefix.size()+1 || raw.size()>kGenerationReceiptMax ||
        raw.substr(0,kReceiptPrefix.size())!=kReceiptPrefix || raw.back()!='}') return std::nullopt;
    try {
        auto i=decode_held_generation_intent(raw.substr(kReceiptPrefix.size(),raw.size()-kReceiptPrefix.size()-1));
        if (!i) return std::nullopt;
        const auto exact=canonical_generation_receipt(*i);
        if (!exact || std::string_view(*exact)!=raw) return std::nullopt;
        return i;
    } catch (...) {return std::nullopt;}
}

inline std::optional<JournalSelectionV1> decode_held_journal_selection_v1(std::string_view raw) {
    if (raw.empty() || raw.size()>kJournalSelectionBytesMax) return std::nullopt;
    try {
        generation_decode_detail::Cursor c(raw);
        JournalSelectionV1 j{};
        j.policy_version=1;
        if (!c.take("{\"policyVersion\":1,\"account\":") || !c.text(j.account,52) ||
            !c.take(",\"installationId\":") || !c.text(j.installation_id,36) ||
            !c.take(",\"transactionId\":") || !c.text(j.transaction_id,36) ||
            !c.take(",\"root\":") || !c.text(j.root,240) ||
            !c.take(",\"kind\":") || !c.journal_kind(j.kind) ||
            !c.take(",\"direction\":") || !c.journal_direction(j.direction) ||
            !c.take(",\"candidateDigest\":") || !c.text(j.candidate_digest,64) ||
            !c.take(",\"candidateVersion\":") || !c.text(j.candidate_version,128) ||
            !c.take(",\"oldDigest\":") || !c.nullable_text(j.old_digest,64) ||
            !c.take(",\"oldVersion\":") || !c.nullable_text(j.old_version,128) ||
            !c.take("}") || !c.ended()) return std::nullopt;
        const auto exact=generation_decode_detail::exact_journal_selection_bytes(j);
        if (!exact || std::string_view(*exact)!=raw) return std::nullopt;
        return j;
    } catch (...) {return std::nullopt;}
}

// Typed/raw byte equality only. Actual writer must decode ALL independently
// observed ordered retained receipts, verify names/history/root/journal
// physical custody and invoke pinned check_generation_bytes_once before
// constructing the still-undefined native product admission. Never adopt
// a bare parsed receipt or caller-provided projected state.
} // namespace diagnostic_hub::windows_registration
#endif
