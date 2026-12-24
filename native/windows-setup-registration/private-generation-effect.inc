// Included ONLY inside public-effect-core.cc's existing anonymous namespace.
// Dormant fixed private generation operations on the SAME independently
// admitted live KTM as public effect. No entry, transaction creation,
// commit/abort, physical admission or ordinary witness invocation here.
enum class PrivateValue { schema, head, receipt };

std::wstring_view private_value_name(PrivateValue v) {
    switch (v) {
        case PrivateValue::schema: return kPrivateScopeSchemaName;
        case PrivateValue::head: return kPrivateHeadName;
        case PrivateValue::receipt: return kPrivateReceiptName;
    }
    return {};
}
std::size_t private_value_bound(PrivateValue v) {
    switch (v) {
        case PrivateValue::schema: return kPrivateScopeSchemaV1.size();
        case PrivateValue::head: return kGenerationHeadMax;
        case PrivateValue::receipt: return kGenerationReceiptMax;
    }
    return 0;
}
bool private_value_bytes(PrivateValue kind, std::string_view bytes) {
    const auto bound = private_value_bound(kind);
    return !bytes.empty() && bytes.size() <= bound &&
        (kind != PrivateValue::schema || bytes == kPrivateScopeSchemaV1);
}

// Internal fixed one-value REG_BINARY leaf or installation/scope record.
// Exact named value, no alternate type/terminator, no extra/default/link.
// Scope children are not enumerated (other installations); their count and
// timestamps still bracket this exact single value read, not ownership.
ReadResult compare_private_binary(HKEY h, PrivateValue kind, std::string_view expected,
                                 std::optional<DWORD> children) {
    if (!private_value_bytes(kind, expected)) return ReadResult::refused;
    const auto link = transacted_not_link(h);
    if (link != ReadResult::exact) return link;
    DWORD c = 0, v = 0, max_name = 0, max_data = 0;
    FILETIME first{}, last{};
    auto rc = RegQueryInfoKeyW(h, nullptr, nullptr, nullptr, &c, nullptr, nullptr,
                               &v, &max_name, &max_data, nullptr, &first);
    if (rc != ERROR_SUCCESS) return class_read(rc);
    if (v != 1 || max_name > kMaxPublicNameUnits ||
        max_data > private_value_bound(kind) || (children && c != *children))
        return ReadResult::refused;

    std::array<wchar_t, kMaxPublicNameUnits + 1> name{};
    DWORD units = static_cast<DWORD>(name.size()), type = 0, count = 0;
    rc = RegEnumValueW(h, 0, name.data(), &units, nullptr, &type, nullptr, &count);
    if (rc != ERROR_SUCCESS) return class_read(rc);
    const auto expected_name = private_value_name(kind);
    if (!units || units >= name.size() || std::wstring_view(name.data(), units) != expected_name ||
        type != REG_BINARY || count != expected.size()) return ReadResult::refused;

    std::array<BYTE, kGenerationReceiptMax> raw{};
    count = static_cast<DWORD>(raw.size()); type = 0;
    rc = RegQueryValueExW(h, expected_name.data(), nullptr, &type, raw.data(), &count);
    if (rc != ERROR_SUCCESS) return class_read(rc);
    if (type != REG_BINARY || count != expected.size() ||
        std::memcmp(raw.data(), expected.data(), expected.size()) != 0) return ReadResult::refused;
    DWORD after_c = 0, after_v = 0;
    rc = RegQueryInfoKeyW(h, nullptr, nullptr, nullptr, &after_c, nullptr, nullptr,
                         &after_v, nullptr, nullptr, nullptr, &last);
    if (rc != ERROR_SUCCESS) return class_read(rc);
    if (after_c != c || after_v != 1 || CompareFileTime(&first, &last) != 0)
        return ReadResult::refused;
    return transacted_not_link(h);
}
LSTATUS write_private_binary(HKEY h, PrivateValue kind, std::string_view exact_bytes) {
    if (!private_value_bytes(kind, exact_bytes)) return ERROR_INVALID_DATA;
    return RegSetValueExW(h, private_value_name(kind).data(), 0, REG_BINARY,
        reinterpret_cast<const BYTE*>(exact_bytes.data()), static_cast<DWORD>(exact_bytes.size()));
}

// Exact selected installation children only. Do not enumerate any other
// account/installation key or use a history guessed from timestamps.
ReadResult compare_private_receipt_names(HKEY installation, const VerifiedGenerationBytes& checked,
                                         const std::optional<std::wstring_view>& extra) {
    if (checked.prior_receipts.size() >= kDraftGenerationHistoryMax)
        return ReadResult::refused;
    DWORD c = 0, v = 0, max_sub = 0;
    FILETIME first{}, last{};
    const auto link = transacted_not_link(installation);
    if (link != ReadResult::exact) return link;
    auto rc = RegQueryInfoKeyW(installation, nullptr, nullptr, nullptr, &c, &max_sub,
                               nullptr, &v, nullptr, nullptr, nullptr, &first);
    if (rc != ERROR_SUCCESS) return class_read(rc);
    const auto wanted = checked.prior_receipts.size() + (extra ? 1U : 0U);
    if (c != wanted || v != 1 || max_sub > 36) return ReadResult::refused;
    std::array<bool, kDraftGenerationHistoryMax> seen{};
    for (DWORD n = 0; n < c; ++n) {
        std::array<wchar_t, 37> name{};
        DWORD count = static_cast<DWORD>(name.size());
        rc = RegEnumKeyExW(installation,n,name.data(),&count,nullptr,nullptr,nullptr,nullptr);
        if (rc != ERROR_SUCCESS) return class_read(rc);
        if (count != 36 || count >= name.size()) return ReadResult::refused;
        const std::wstring_view actual(name.data(), count);
        if (!uuid_v4(actual)) return ReadResult::refused;
        std::size_t i = 0;
        for (; i < checked.prior_receipts.size(); ++i)
            if (actual == std::wstring_view(checked.prior_receipts[i].first)) break;
        if (i == checked.prior_receipts.size() && (!extra || actual != *extra))
            return ReadResult::refused;
        if (i >= wanted || seen[i]) return ReadResult::refused;
        seen[i] = true;
    }
    for (std::size_t i = 0; i < wanted; ++i) if (!seen[i]) return ReadResult::refused;
    DWORD after_c = 0, after_v = 0;
    rc = RegQueryInfoKeyW(installation,nullptr,nullptr,nullptr,&after_c,nullptr,nullptr,
                          &after_v,nullptr,nullptr,nullptr,&last);
    if (rc != ERROR_SUCCESS) return class_read(rc);
    if (after_c != c || after_v != 1 || CompareFileTime(&first,&last) != 0)
        return ReadResult::refused;
    return transacted_not_link(installation);
}

struct PrivateGenerationAnchors {
    HKEY software = nullptr; // exact held own HKEY_USERS/SID/Software, not pseudo root.
    HKEY prefix = nullptr;   // existing fixed DiagnosticHub prefix, if admitted present.
    HKEY scope = nullptr;    // existing fixed SetupRegistrationReceiptsV1, if present.
    HKEY installation = nullptr; // existing selected installation UUID, if present.
    std::array<HKEY, kDraftGenerationHistoryMax> prior_receipts{};
    std::size_t receipt_count = 0;
};

class AdmittedPrivateGeneration final {
    friend class FutureProductAdmission;
    AdmittedPrivateGeneration(GenerationIntentProjection i, VerifiedGenerationBytes checked,
                              PrivateGenerationAnchors anchors, const GenerationTransactionBinding& binding)
        : intent_(std::move(i)), checked_(std::move(checked)),
          anchors_(std::move(anchors)), binding_(binding) {}
    GenerationIntentProjection intent_;
    VerifiedGenerationBytes checked_;
    PrivateGenerationAnchors anchors_;
    const GenerationTransactionBinding binding_;
public:
    AdmittedPrivateGeneration(const AdmittedPrivateGeneration&) = delete;
    AdmittedPrivateGeneration& operator=(const AdmittedPrivateGeneration&) = delete;
    const GenerationIntentProjection& intent() const { return intent_; }
    const VerifiedGenerationBytes& checked() const { return checked_; }
    const PrivateGenerationAnchors& anchors() const { return anchors_; }
    HANDLE transaction() const { return binding_.transaction; }
    const GenerationTransactionBinding& transaction_binding() const { return binding_; }
};

struct EnlistedPrivateGeneration {
    SharedGenerationKeys& shared;
    HKEY software = nullptr, prefix = nullptr, scope = nullptr, installation = nullptr;
    HKEY missing_prefix = nullptr, missing_scope = nullptr, missing_installation = nullptr;
    HKEY missing_new_receipt = nullptr, new_receipt = nullptr;
    std::array<HKEY, kDraftGenerationHistoryMax> prior_receipts{};
    bool used = false;
    explicit EnlistedPrivateGeneration(SharedGenerationKeys& s) : shared(s) {}
    EnlistedPrivateGeneration(const EnlistedPrivateGeneration&) = delete;
    EnlistedPrivateGeneration& operator=(const EnlistedPrivateGeneration&) = delete;
    bool empty() const {
        if (software || prefix || scope || installation || missing_prefix || missing_scope ||
            missing_installation || missing_new_receipt || new_receipt) return false;
        for (const auto h : prior_receipts) if (h) return false;
        return true;
    }
};

constexpr REGSAM kPrivateInstallationAccess = kParentAccess | KEY_SET_VALUE;
enum class GenerationStep {
    not_issued, generation_effect_checked, abort_required, conflict_abort_required, uncertain
};
GenerationStep generation_failure(LSTATUS status) {
    return status == ERROR_TRANSACTIONAL_CONFLICT ?
        GenerationStep::conflict_abort_required : GenerationStep::abort_required;
}
GenerationStep generation_failure(ReadResult result) {
    return result == ReadResult::conflict ?
        GenerationStep::conflict_abort_required : GenerationStep::abort_required;
}
GenerationStep generation_failure(OpenResult result) {
    return result.known ? generation_failure(result.status) : GenerationStep::uncertain;
}

// Fixed-name helpers internal to the exact private coordinator. All named
// names supplied below are literal product names or validated selected UUID;
// future named-link/replace and borrowed named-key identity proof remains
// required, no generic endpoint. Returned handles go through shared ledger.
OpenResult private_reopen(EnlistedPrivateGeneration& k, HKEY& slot, HKEY ordinary,
                          REGSAM access, const AdmittedPrivateGeneration& a) {
    if (!k.shared.can_acquire(slot,a.transaction()) || !ordinary ||
        !k.shared.has_borrowed(ordinary)) {
        k.shared.uncertain = true; return {false,ERROR_INVALID_HANDLE};
    }
    HKEY raw = nullptr;
    const auto rc = RegOpenKeyTransactedW(ordinary,L"",0,access,&raw,a.transaction(),nullptr);
    if (!k.shared.record(slot,raw) || (rc == ERROR_SUCCESS ? !slot : slot != nullptr)) {
        k.shared.uncertain = true; return {false,rc};
    }
    return {true,rc};
}

OpenResult private_absent(EnlistedPrivateGeneration& k, HKEY& candidate, HKEY parent,
                          const std::wstring& name, const AdmittedPrivateGeneration& a) {
    if (!k.shared.can_acquire(candidate,a.transaction()) || !parent ||
        !k.shared.has_acquired(parent)) {
        k.shared.uncertain = true; return {false,ERROR_INVALID_HANDLE};
    }
    HKEY raw = nullptr;
    const auto rc = RegOpenKeyTransactedW(parent,name.c_str(),0,kRead,&raw,a.transaction(),nullptr);
    if (!k.shared.record(candidate,raw) || (rc == ERROR_SUCCESS ? !candidate : candidate != nullptr)) {
        k.shared.uncertain = true; return {false,rc};
    }
    // Only exact not-found qualifies. Found handle retained, not inspected.
    if (rc == ERROR_FILE_NOT_FOUND) return {true,ERROR_SUCCESS};
    if (rc == ERROR_SUCCESS) return {true,ERROR_ALREADY_EXISTS};
    return {true,rc};
}

OpenResult private_create(EnlistedPrivateGeneration& k, HKEY& slot, HKEY parent,
                          const std::wstring& name, REGSAM access,
                          const AdmittedPrivateGeneration& a) {
    if (!k.shared.can_acquire(slot,a.transaction()) || !parent ||
        !k.shared.has_acquired(parent)) {
        k.shared.uncertain = true; return {false,ERROR_INVALID_HANDLE};
    }
    HKEY raw = nullptr;
    DWORD disposition = 0;
    const auto rc = RegCreateKeyTransactedW(parent,name.c_str(),0,nullptr,REG_OPTION_NON_VOLATILE,
        access,nullptr,&raw,&disposition,a.transaction(),nullptr);
    if (!k.shared.record(slot,raw) || (rc == ERROR_SUCCESS ? !slot : slot != nullptr)) {
        k.shared.uncertain = true; return {false,rc};
    }
    if (rc == ERROR_SUCCESS && disposition != REG_CREATED_NEW_KEY)
        return {true,ERROR_ALREADY_EXISTS}; // never write to occupied name.
    return {true,rc};
}

bool same_public_plan(const PublicPlan& left,const PublicPlan& right) {
    return left.action == right.action && left.installation == right.installation &&
        left.root == right.root && left.pre == right.pre && left.post == right.post;
}
bool valid_private_admission_shape(const AdmittedPrivateGeneration& a,const AdmittedPublicEffect& p,
                                   const SharedGenerationKeys& shared) {
    const auto& i = a.intent();
    const auto& proof = a.checked();
    const auto& ordinary = a.anchors();
    if (!shared.bound(a.transaction()) || a.transaction() != p.transaction() ||
        !same_public_plan(i.public_plan,p.plan()) || !valid_generation_projection(i) ||
        !ordinary.software || !shared.has_borrowed(ordinary.software) ||
        (!ordinary.prefix && ordinary.scope) || (!ordinary.scope && ordinary.installation) ||
        (ordinary.prefix && !shared.has_borrowed(ordinary.prefix)) ||
        (ordinary.scope && !shared.has_borrowed(ordinary.scope)) ||
        (ordinary.installation && !shared.has_borrowed(ordinary.installation)) ||
        ordinary.receipt_count != proof.prior_receipts.size() ||
        ordinary.receipt_count >= kDraftGenerationHistoryMax ||
        (proof.prior_head.has_value() != (ordinary.installation != nullptr)) ||
        (proof.prior_head.has_value() != (ordinary.receipt_count != 0)) ||
        (i.public_plan.action == PublicAction::fresh ? ordinary.installation != nullptr :
            ordinary.installation == nullptr)) return false;
    // Require exact COMPLETE borrowed inventory, unique HKEY values across
    // both scopes before first use; a deduplicated alias across capabilities
    // is itself refusal, not evidence of separate named identities.
    std::array<HKEY,kMaxGenerationKeys> expected_anchors{};
    std::size_t expected_count = 0;
    const auto add_anchor = [&](HKEY h) {
        if (!h) return true;
        if (!shared.has_borrowed(h) || expected_count >= expected_anchors.size()) return false;
        for (std::size_t k = 0; k < expected_count; ++k)
            if (expected_anchors[k] == h) return false;
        expected_anchors[expected_count++] = h;
        return true;
    };
    if (!add_anchor(p.ordinary_parent()) || !add_anchor(p.ordinary_target()) ||
        !add_anchor(ordinary.software) || !add_anchor(ordinary.prefix) ||
        !add_anchor(ordinary.scope) || !add_anchor(ordinary.installation)) return false;
    for (std::size_t n = 0; n < ordinary.prior_receipts.size(); ++n) {
        if (n < ordinary.receipt_count) {
            if (!ordinary.prior_receipts[n] || !add_anchor(ordinary.prior_receipts[n]) ||
                !uuid_v4(proof.prior_receipts[n].first) ||
                !private_value_bytes(PrivateValue::receipt,proof.prior_receipts[n].second))
                return false;
        } else if (ordinary.prior_receipts[n]) return false;
    }
    if (expected_count != shared.borrowed_count) return false;
    const auto receipt = canonical_generation_receipt(i);
    const auto head = canonical_generation_head_draft(i,proof.receipt_digest,proof.state_digest);
    return receipt && head && *receipt == proof.new_receipt && *head == proof.new_head &&
        private_value_bytes(PrivateValue::receipt,proof.new_receipt) &&
        private_value_bytes(PrivateValue::head,proof.new_head);
    // This is only defense-in-depth; FutureProductAdmission remains absent
    // and must independently bind exact actual CNG verified/raw held bytes,
    // journal/source/SID and named ordinary anchors. No promotion by shape.
}

// Sole effect/finish owner. No externally supplied GenerationStep, second
// ledger, raw receipt, or separately callable commit transition is admitted.
// Future product admission still has to independently acquire/retain exact
// ordinary scope, physical lock and CNG checked inputs before beginning;
// capability binding below is not a substitute for that proof.
enum class GenerationTransactionEnd { not_started, committed_closed, aborted_closed, uncertain };
class OwnedGenerationTransaction final {
    HANDLE transaction_ = nullptr;
    GUID uow_{};
    bool used_ = false, uncertain_ = false, closed_ = false;
    bool binding_issued_ = false, effect_invoked_ = false, terminal_invoked_ = false;
    SharedGenerationKeys shared_;
    EnlistedPrivateGeneration priv_{shared_};
    EnlistedPublicKeys pub_{shared_};

    // No friend of this owner and no mutable ledger/key accessor. The
    // future typed capability issuer borrows one HANDLE+UOW binding only.
    bool live() const {
        return transaction_ && transaction_ != INVALID_HANDLE_VALUE && !closed_;
    }
    bool observe_current(DWORD& outcome) const {
        GUID actual{};
        return live() && GetTransactionId(transaction_,&actual) &&
            std::memcmp(&actual,&uow_,sizeof(GUID)) == 0 &&
            GetTransactionInformation(transaction_,&outcome,nullptr,nullptr,nullptr,0,nullptr) != 0;
    }
    bool bound_capability(const GenerationTransactionBinding& b) const {
        return live() && b.owner == this && b.transaction == transaction_ &&
            std::memcmp(&b.uow,&uow_,sizeof(GUID)) == 0;
    }
    GenerationTransactionEnd held_refusal() {
        uncertain_ = true;
        return GenerationTransactionEnd::uncertain;
    }
    bool empty_enlistment() const {
        return !shared_.initialized && !shared_.uncertain && !shared_.closed &&
            !shared_.transaction && !shared_.borrowed_count && !shared_.acquired_count &&
            !shared_.emergency && !priv_.used && !pub_.used && !pub_.uncertain &&
            priv_.empty() && pub_.empty();
    }
    bool prepare_enlistment(const AdmittedPrivateGeneration& a,const AdmittedPublicEffect& p) {
        const auto& anchors = a.anchors();
        if (!empty_enlistment() || anchors.receipt_count >= anchors.prior_receipts.size()) return false;
        // Same exact complete ordinary borrowed inventory selected by both
        // immutable capability objects. The owner builds and keeps its OWN
        // ledger and slot objects; no second caller-owned ledger can finish.
        std::array<HKEY,kMaxGenerationKeys> selected{};
        std::size_t n = 0;
        selected[n++] = p.ordinary_parent();
        selected[n++] = p.ordinary_target();
        selected[n++] = anchors.software;
        selected[n++] = anchors.prefix;
        selected[n++] = anchors.scope;
        selected[n++] = anchors.installation;
        for (std::size_t i = 0; i < anchors.prior_receipts.size(); ++i) {
            if (i < anchors.receipt_count) {
                if (!anchors.prior_receipts[i] || n >= selected.size()) return false;
                selected[n++] = anchors.prior_receipts[i];
            } else if (anchors.prior_receipts[i]) return false;
        }
        return shared_.initialize(transaction_,selected.data(),n);
    }
    static GenerationStep apply_generation_effect_once(
        const AdmittedPrivateGeneration& a,const AdmittedPublicEffect& p,
        EnlistedPrivateGeneration& priv,EnlistedPublicKeys& pub);

    GenerationTransactionEnd close_known_transaction(bool checked_effect) {
        // Only internally called once AFTER a completed known effect or an
        // explicit no-effect path. Re-observe this exact live UOW; impossible
        // outcome is uncertainty, never evidence of rollback/commit.
        DWORD outcome = 0;
        if (!terminal_invoked_ || uncertain_ || closed_ || !observe_current(outcome))
            return held_refusal();
        if (effect_invoked_) {
            if (!shared_.closed || shared_.uncertain || shared_.emergency || pub_.uncertain ||
                shared_.acquired_count != 0 || !priv_.empty() || !pub_.empty())
                return held_refusal();
        } else if (checked_effect || !empty_enlistment()) return held_refusal();
        if (checked_effect) {
            if (outcome != TransactionOutcomeUndetermined ||
                !CommitTransaction(transaction_) || !observe_current(outcome) ||
                outcome != TransactionOutcomeCommitted) return held_refusal();
            // Failed CommitTransaction is not proof of abort. No compensate,
            // retry or close unknown. Parent must retain this owner.
        } else {
            if (outcome == TransactionOutcomeUndetermined) {
                if (!RollbackTransaction(transaction_) || !observe_current(outcome))
                    return held_refusal();
            }
            if (outcome != TransactionOutcomeAborted) return held_refusal();
        }
        if (!CloseHandle(transaction_)) return held_refusal();
        transaction_ = nullptr;
        closed_ = true;
        // Transaction handle closure only. Ordinary anchors, root/lock,
        // process/stream closure and independent witness remain outside.
        return checked_effect ? GenerationTransactionEnd::committed_closed :
            GenerationTransactionEnd::aborted_closed;
    }

public:
    OwnedGenerationTransaction() = default;
    OwnedGenerationTransaction(const OwnedGenerationTransaction&) = delete;
    OwnedGenerationTransaction& operator=(const OwnedGenerationTransaction&) = delete;

    [[maybe_unused]] bool begin_once() {
        if (used_ || transaction_ || uncertain_ || closed_) { uncertain_ = true; return false; }
        used_ = true;
        // Exact previously exercised nonpromotable transaction ceiling.
        // No timeout widening. Physical/CNG proof must precede begin.
        transaction_ = CreateTransaction(nullptr,nullptr,TRANSACTION_DO_NOT_PROMOTE,0,0,12000,nullptr);
        if (transaction_ == INVALID_HANDLE_VALUE) { transaction_ = nullptr; return false; }
        if (!live()) { uncertain_ = true; return false; }
        const GUID zero{};
        DWORD outcome = 0;
        if (!GetTransactionId(transaction_,&uow_) ||
            std::memcmp(&uow_,&zero,sizeof(GUID)) == 0 ||
            !observe_current(outcome) || outcome != TransactionOutcomeUndetermined) {
            uncertain_ = true; return false;
        }
        return true;
    }

    [[maybe_unused]] std::optional<GenerationTransactionBinding> bind_for_admission_once() {
        DWORD outcome = 0;
        if (!used_ || uncertain_ || closed_ || effect_invoked_ || terminal_invoked_ ||
            binding_issued_ || !empty_enlistment() || !observe_current(outcome) ||
            outcome != TransactionOutcomeUndetermined) {
            uncertain_ = true; return std::nullopt;
        }
        binding_issued_ = true;
        return GenerationTransactionBinding{this,transaction_,uow_};
    }

    // Any known refusal prior to entering the effect path can use this
    // separate explicit abort operation. It cannot accept external success
    // and cannot commit, close enlisted keys or retry a used effect.
    [[maybe_unused]] GenerationTransactionEnd abort_before_effect_once() {
        if (!used_ || uncertain_ || closed_ || !live() || effect_invoked_ ||
            terminal_invoked_ || !empty_enlistment()) return held_refusal();
        terminal_invoked_ = true;
        return close_known_transaction(false);
    }

    [[maybe_unused]] GenerationTransactionEnd apply_and_finish_once(
        const AdmittedPrivateGeneration& a,const AdmittedPublicEffect& p) {
        if (!used_ || uncertain_ || closed_ || !live() || !binding_issued_ ||
            effect_invoked_ || terminal_invoked_) return held_refusal();
        // Latch before validation. A stale, mismatched or throwing admission
        // cannot turn into an alternate attempt, rollback or late success.
        effect_invoked_ = true;
        DWORD outcome = 0;
        if (!bound_capability(a.transaction_binding()) || !bound_capability(p.transaction_binding()) ||
            !observe_current(outcome) || outcome != TransactionOutcomeUndetermined ||
            !prepare_enlistment(a,p) || !shared_.bound(transaction_)) return held_refusal();
        try {
            // No externally supplied enum; this result exists only in this
            // call, for this owner, its live UOW, and its exact own ledgers.
            const GenerationStep step = apply_generation_effect_once(a,p,priv_,pub_);
            if (step != GenerationStep::generation_effect_checked &&
                step != GenerationStep::not_issued && step != GenerationStep::abort_required &&
                step != GenerationStep::conflict_abort_required)
                return held_refusal();
            if (shared_.uncertain || pub_.uncertain ||
                (step == GenerationStep::generation_effect_checked &&
                 (!priv_.used || !pub_.used || !shared_.acquired_count || priv_.empty() || pub_.empty())) ||
                (step == GenerationStep::not_issued &&
                 (priv_.used || pub_.used || shared_.acquired_count || !priv_.empty() || !pub_.empty())))
                return held_refusal();
            // The same owner latches terminal transition and closes exactly
            // its own enlisted ledger, with identity rechecked before AND
            // after closure. No ordinary anchor closes in this operation.
            terminal_invoked_ = true;
            if (!observe_current(outcome) ||
                (step == GenerationStep::generation_effect_checked ?
                    outcome != TransactionOutcomeUndetermined :
                    (outcome != TransactionOutcomeUndetermined && outcome != TransactionOutcomeAborted)) ||
                !shared_.bound(transaction_) || !shared_.close_known_enlisted_once() || !shared_.closed ||
                shared_.acquired_count != 0 || !priv_.empty() || !pub_.empty())
                return held_refusal();
            return close_known_transaction(step == GenerationStep::generation_effect_checked);
        } catch (...) {
            // Any unexpected effect/retirement exception preserves every
            // existing handle and slot in this owned object. No destructor
            // close, rollback, signal, retry, another effect, or promotion.
            return held_refusal();
        }
    }
    // No implicit transaction close; future provider must retain this whole
    // noncopyable object and independently held ordinary anchors on unknown.
};

GenerationStep OwnedGenerationTransaction::apply_generation_effect_once(
    const AdmittedPrivateGeneration& a, const AdmittedPublicEffect& public_effect,
    EnlistedPrivateGeneration& priv, EnlistedPublicKeys& pub) {
    if (&priv.shared != &pub.shared || priv.used || pub.used || !priv.empty() || !pub.empty() ||
        !priv.shared.bound(a.transaction()) || a.transaction() != public_effect.transaction()) {
        priv.shared.uncertain = true;
        pub.shared.uncertain = true;
        return GenerationStep::uncertain;
    }
    if (!valid_private_admission_shape(a,public_effect,priv.shared)) return GenerationStep::not_issued;
    priv.used = true;
    const auto& ordinary = a.anchors();
    const auto& i = a.intent();
    const auto& proof = a.checked();
    const std::wstring prefix_name = L"DiagnosticHub", scope_name(kPrivateScopeName);
    const auto& install_name = i.public_plan.installation;
    const auto& operation = i.operation;
    OpenResult opened{false,ERROR_INVALID_HANDLE};
    ReadResult check=ReadResult::refused;
    LSTATUS rc=ERROR_INVALID_DATA;

    // Fixed shared prefix may be created ONLY as part of first fresh selected
    // product transaction, no existing values/children touched/deleted.
    if (ordinary.prefix) {
        opened=private_reopen(priv,priv.prefix,ordinary.prefix,
            ordinary.scope?kRead:kParentAccess,a);
        if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
        check=transacted_not_link(priv.prefix);
        if (check != ReadResult::exact) return generation_failure(check);
    } else {
        if (i.public_plan.action != PublicAction::fresh) return GenerationStep::abort_required;
        opened=private_reopen(priv,priv.software,ordinary.software,kParentAccess,a);
        if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
        check=transacted_not_link(priv.software);
        if (check != ReadResult::exact) return generation_failure(check);
        opened=private_absent(priv,priv.missing_prefix,priv.software,prefix_name,a);
        if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
        opened=private_create(priv,priv.prefix,priv.software,prefix_name,kParentAccess,a);
        if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
        check=compare_new_empty(priv.prefix);
        if (check != ReadResult::exact) return generation_failure(check);
    }

    if (ordinary.scope) {
        opened=private_reopen(priv,priv.scope,ordinary.scope,
            ordinary.installation?kRead:kParentAccess,a);
        if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
        check=compare_private_binary(priv.scope,PrivateValue::schema,kPrivateScopeSchemaV1,std::nullopt);
        if (check != ReadResult::exact) return generation_failure(check);
    } else {
        if (i.public_plan.action != PublicAction::fresh) return GenerationStep::abort_required;
        opened=private_absent(priv,priv.missing_scope,priv.prefix,scope_name,a);
        if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
        opened=private_create(priv,priv.scope,priv.prefix,scope_name,kPrivateInstallationAccess,a);
        if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
        check=compare_new_empty(priv.scope);
        if (check != ReadResult::exact) return generation_failure(check);
        rc=write_private_binary(priv.scope,PrivateValue::schema,kPrivateScopeSchemaV1);
        if (rc != ERROR_SUCCESS) return generation_failure(rc);
        check=compare_private_binary(priv.scope,PrivateValue::schema,kPrivateScopeSchemaV1,DWORD{0});
        if (check != ReadResult::exact) return generation_failure(check);
    }

    if (ordinary.installation) {
        opened=private_reopen(priv,priv.installation,ordinary.installation,kPrivateInstallationAccess,a);
        if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
        if (!proof.prior_head) return GenerationStep::abort_required;
        check=compare_private_binary(priv.installation,PrivateValue::head,*proof.prior_head,
                                     static_cast<DWORD>(ordinary.receipt_count));
        if (check != ReadResult::exact) return generation_failure(check);
        check=compare_private_receipt_names(priv.installation,proof,std::nullopt);
        if (check != ReadResult::exact) return generation_failure(check);
        // Held exact existing ordinary receipt handles; no new arbitrary
        // named selection or ordinary access while any keys are enlisted.
        for (std::size_t n = 0; n < ordinary.receipt_count; ++n) {
            opened=private_reopen(priv,priv.prior_receipts[n],ordinary.prior_receipts[n],kRead,a);
            if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
            check=compare_private_binary(priv.prior_receipts[n],PrivateValue::receipt,
                                         proof.prior_receipts[n].second,DWORD{0});
            if (check != ReadResult::exact) return generation_failure(check);
        }
    } else {
        opened=private_absent(priv,priv.missing_installation,priv.scope,install_name,a);
        if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
        opened=private_create(priv,priv.installation,priv.scope,install_name,kPrivateInstallationAccess,a);
        if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
        check=compare_new_empty(priv.installation);
        if (check != ReadResult::exact) return generation_failure(check);
    }

    // New immutable receipt -> existing actual public effect (which compares
    // its exact typed preimage BEFORE any public write) -> head advance.
    // Every step remains uncommitted in the SAME transaction. If the public
    // effect refuses after the receipt write, explicit known abort required;
    // neither success string nor partial typed readback permits commit.
    opened=private_absent(priv,priv.missing_new_receipt,priv.installation,operation,a);
    if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
    opened=private_create(priv,priv.new_receipt,priv.installation,operation,kLeafWrite,a);
    if (!opened.known || opened.status != ERROR_SUCCESS) return generation_failure(opened);
    check=compare_new_empty(priv.new_receipt);
    if (check != ReadResult::exact) return generation_failure(check);
    rc=write_private_binary(priv.new_receipt,PrivateValue::receipt,proof.new_receipt);
    if (rc != ERROR_SUCCESS) return generation_failure(rc);
    check=compare_private_binary(priv.new_receipt,PrivateValue::receipt,proof.new_receipt,DWORD{0});
    if (check != ReadResult::exact) return generation_failure(check);

    const auto applied=apply_public_effect_once(public_effect,pub);
    if (applied != PublicStep::public_effect_checked) {
        if (applied == PublicStep::uncertain || priv.shared.uncertain) return GenerationStep::uncertain;
        if (applied == PublicStep::conflict_abort_required) return GenerationStep::conflict_abort_required;
        return GenerationStep::abort_required;
    }

    rc=write_private_binary(priv.installation,PrivateValue::head,proof.new_head);
    if (rc != ERROR_SUCCESS) return generation_failure(rc);
    check=compare_private_binary(priv.installation,PrivateValue::head,proof.new_head,
                                 static_cast<DWORD>(ordinary.receipt_count+1));
    if (check != ReadResult::exact) return generation_failure(check);
    check=compare_private_receipt_names(priv.installation,proof,std::wstring_view(operation));
    if (check != ReadResult::exact) return generation_failure(check);
    for (std::size_t n = 0; n < ordinary.receipt_count; ++n) {
        check=compare_private_binary(priv.prior_receipts[n],PrivateValue::receipt,
                                     proof.prior_receipts[n].second,DWORD{0});
        if (check != ReadResult::exact) return generation_failure(check);
    }
    check=compare_private_binary(priv.new_receipt,PrivateValue::receipt,proof.new_receipt,DWORD{0});
    if (check != ReadResult::exact) return generation_failure(check);
    check=compare_private_binary(priv.scope,PrivateValue::schema,kPrivateScopeSchemaV1,std::nullopt);
    if (check != ReadResult::exact) return generation_failure(check);
    return GenerationStep::generation_effect_checked;
    // Outer owner only: shared ledger acknowledged close, exact explicit
    // same-handle KTM commit/abort outcome, ordinary anchors closed, helper
    // retired and independent ordinary public/private witness. No current
    // invocation or effect authority.
}
