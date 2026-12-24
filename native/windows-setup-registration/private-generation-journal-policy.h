#ifndef DIAGNOSTIC_HUB_WINDOWS_PRIVATE_GENERATION_JOURNAL_POLICY_H
#define DIAGNOSTIC_HUB_WINDOWS_PRIVATE_GENERATION_JOURNAL_POLICY_H

// Dormant native logical role projection V1. Not a receipt reader, SHA
// verifier, registry adapter, complete native admission or phase authority.
// All history bytes/digests, owner/payload and journal facts must be obtained
// and independently verified by a future physical provider.
#include "private-generation-contract.h"
#include <map>
#include <set>
#include <vector>

namespace diagnostic_hub::windows_registration {

// Proposed fixed private scope initializer marker (one REG_BINARY exact UTF-8
// value, no NUL). Not written by this source, no preexisting scope adoption.
// Existing Software\DiagnosticHub is a shared prefix, never deleted or owned.
inline constexpr std::wstring_view kPrivateScopeSchemaName = L"Schema";
inline constexpr std::string_view kPrivateScopeSchemaV1 =
    "{\"schemaVersion\":1,\"journalPolicyVersion\":1,\"product\":\"dev.diagnostichub.desktop\"}";

enum class RegistrationJournalKind { install, remove };
enum class RegistrationJournalDirection { forward, inverse };

struct JournalSelectionV1 {
    unsigned policy_version;
    std::wstring account, installation_id, transaction_id, root;
    RegistrationJournalKind kind;
    RegistrationJournalDirection direction;
    std::wstring candidate_digest, candidate_version;
    std::optional<std::wstring> old_digest, old_version;
};

namespace journal_role_detail {
inline bool same_scope(const GenerationIntentProjection& a, const GenerationIntentProjection& b) {
    return a.account == b.account && a.public_plan.installation == b.public_plan.installation &&
        a.public_plan.root == b.public_plan.root;
}
inline bool version_is(const std::optional<PublicImage>& image, std::wstring_view expected) {
    return image && std::wstring_view(image->values[2]) == expected;
}
inline bool version_is_optional(const std::optional<PublicImage>& image,
                                const std::optional<std::wstring>& expected) {
    return image.has_value() == expected.has_value() && (!image || image->values[2] == *expected);
}

struct RoleLedger {
    std::set<std::wstring> operations;
    // false = first forward committed, true = exact immediate once-only inverse.
    std::map<std::wstring, bool> transactions;
};
inline bool accept_role(const GenerationIntentProjection& i,
                        const GenerationIntentProjection* previous, RoleLedger& roles) {
    if (roles.operations.count(i.transaction) || roles.operations.count(i.operation) ||
        roles.transactions.count(i.operation)) return false;
    const auto prior_tx = roles.transactions.find(i.transaction);
    if (i.public_plan.action == PublicAction::inverse) {
        if (!previous || prior_tx == roles.transactions.end() || prior_tx->second ||
            previous->transaction != i.transaction ||
            (previous->public_plan.action != PublicAction::fresh &&
             previous->public_plan.action != PublicAction::repair) ||
            !i.inverse_of || *i.inverse_of != previous->operation) return false;
        prior_tx->second = true;
    } else {
        if (prior_tx != roles.transactions.end()) return false;
        roles.transactions.emplace(i.transaction, false);
    }
    return roles.operations.emplace(i.operation).second;
}

inline bool link_shape(const GenerationIntentProjection& i, const GenerationIntentProjection* previous,
                       const GenerationIntentProjection* previous_before) {
    if (!canonical_generation_intent(i)) return false;
    if (!previous)
        return i.public_plan.action == PublicAction::fresh && !i.prior;
    // Logical linkage only, not hash validity. An independently verified
    // complete raw registry history and native digest replay are compulsory.
    if (!same_scope(i, *previous) || !i.prior ||
        i.prior->generation != previous->next_generation ||
        i.prior->operation != previous->operation ||
        i.public_plan.pre != previous->public_plan.post) return false;
    if (i.public_plan.action == PublicAction::inverse &&
        i.public_plan.post != previous->public_plan.pre) return false;
    if (!i.public_plan.post && i.payload != previous->payload) return false;
    if (i.public_plan.action == PublicAction::inverse && i.public_plan.post &&
        (!previous_before || i.payload != previous_before->payload)) return false;
    return true;
}

inline bool selection_matches(const GenerationIntentProjection& i, const GenerationIntentProjection* previous,
                              const GenerationIntentProjection* previous_before, const JournalSelectionV1& j) {
    if (j.policy_version != 1 || i.account != j.account ||
        i.public_plan.installation != j.installation_id ||
        i.public_plan.root != j.root || i.transaction != j.transaction_id ||
        !generation_digest(j.candidate_digest) || !version_text(j.candidate_version) ||
        j.old_digest.has_value() != j.old_version.has_value() ||
        (j.old_digest && (!generation_digest(*j.old_digest) || !version_text(*j.old_version))))
        return false;
    const auto& p = i.public_plan;
    if (j.kind == RegistrationJournalKind::remove) {
        return j.direction == RegistrationJournalDirection::forward && p.action == PublicAction::remove &&
            j.old_digest && *j.old_digest == j.candidate_digest && *j.old_version == j.candidate_version &&
            version_is(p.pre, j.candidate_version) && !p.post && previous &&
            previous->payload == *j.old_digest && i.payload == *j.old_digest;
    }
    if (j.kind != RegistrationJournalKind::install) return false;
    const auto initial = !j.old_digest;
    const auto forward_action = initial ? PublicAction::fresh : PublicAction::repair;
    if (j.direction == RegistrationJournalDirection::forward)
        return p.action == forward_action && version_is_optional(p.pre, j.old_version) &&
            version_is(p.post, j.candidate_version) && i.payload == j.candidate_digest &&
            (initial ? !previous : previous && previous->payload == *j.old_digest);
    if (j.direction != RegistrationJournalDirection::inverse) return false;
    return p.action == PublicAction::inverse && previous && previous->transaction == j.transaction_id &&
        previous->public_plan.action == forward_action && previous->payload == j.candidate_digest &&
        version_is(previous->public_plan.post, j.candidate_version) &&
        version_is_optional(previous->public_plan.pre, j.old_version) &&
        version_is(p.pre, j.candidate_version) && version_is_optional(p.post, j.old_version) &&
        i.payload == (initial ? j.candidate_digest : *j.old_digest) &&
        (initial ? !previous_before : previous_before && previous_before->payload == *j.old_digest);
}
} // namespace journal_role_detail

// Pure logical result only. Do not use as actual registry/owner or effect
// admission. In particular receipt SHA hashes in GenerationPointer must be
// separately matched to exact canonical raw native bytes; no provider here.
inline bool journal_role_policy_v1_shape(const std::vector<GenerationIntentProjection>& retained,
                                         const GenerationIntentProjection& proposed,
                                         const JournalSelectionV1& selected) {
    if (retained.size() >= kDraftGenerationHistoryMax) return false;
    using namespace journal_role_detail;
    RoleLedger roles;
    const GenerationIntentProjection* previous = nullptr;
    const GenerationIntentProjection* previous_before = nullptr;
    for (const auto& i : retained) {
        if (!link_shape(i, previous, previous_before) || !accept_role(i, previous, roles))
            return false;
        previous_before = previous;
        previous = &i;
    }
    return link_shape(proposed, previous, previous_before) &&
        accept_role(proposed, previous, roles) &&
        selection_matches(proposed, previous, previous_before, selected);
}

} // namespace diagnostic_hub::windows_registration
#endif
