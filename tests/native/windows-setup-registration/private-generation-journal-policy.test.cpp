// Pure dormant native role-shape controls. Receipt pointer digests below
// are deliberately lexical constants, NOT authenticated native SHA evidence.
// Actual native canonical record/hash replay remains separately required.
#include "../../../native/windows-setup-registration/private-generation-journal-policy.h"
#include <utility>

using namespace diagnostic_hub::windows_registration;
namespace {
const std::wstring root = L"C:\\Hub";
const std::wstring account = L"S-1-5-21-1-2-3-4";
const std::wstring v1 = L"0.6.0-qualification.1", v2 = L"0.6.0";
const std::wstring a(64, L'a'), b(64, L'b'), c(64, L'c');
std::wstring id(std::uint64_t n) {
    auto tail = std::to_wstring(n);
    return L"12345678-1234-4abc-8abc-" + std::wstring(12 - tail.size(), L'0') + tail;
}
GenerationPointer pointer(const GenerationIntentProjection& previous) {
    return {previous.next_generation, previous.operation, std::wstring(64, L'1')};
}
JournalSelectionV1 select(const GenerationIntentProjection& i, const std::wstring& digest,
                          const std::wstring& version, std::optional<std::wstring> old_digest,
                          std::optional<std::wstring> old_version,
                          RegistrationJournalKind kind = RegistrationJournalKind::install,
                          RegistrationJournalDirection direction = RegistrationJournalDirection::forward) {
    return {1, account, i.public_plan.installation, i.transaction, root, kind, direction,
            digest, version, std::move(old_digest), std::move(old_version)};
}
int checks = 0;
bool ok(bool condition) { ++checks; return condition; }
} // namespace

int main() {
    const GenerationIntentProjection fresh{
        account, PublicPlan{PublicAction::fresh,id(1),root,std::nullopt,derive_public_image(root,id(1),v1)},
        id(2),id(3),std::nullopt,1,a,std::nullopt
    };
    const auto jf=select(fresh,a,v1,std::nullopt,std::nullopt);
    if (!ok(journal_role_policy_v1_shape({},fresh,jf))) return 1;

    auto repair=fresh;
    repair.public_plan={PublicAction::repair,id(1),root,fresh.public_plan.post,derive_public_image(root,id(1),v2)};
    repair.transaction=id(4); repair.operation=id(5); repair.prior=pointer(fresh);
    repair.next_generation=2; repair.payload=b;
    const auto jr=select(repair,b,v2,a,v1);
    if (!ok(journal_role_policy_v1_shape({fresh},repair,jr))) return 2;

    auto inverse=repair;
    inverse.public_plan={PublicAction::inverse,id(1),root,repair.public_plan.post,repair.public_plan.pre};
    inverse.operation=id(6); inverse.prior=pointer(repair); inverse.next_generation=3;
    inverse.payload=a; inverse.inverse_of=repair.operation;
    const auto ji=select(inverse,b,v2,a,v1,RegistrationJournalKind::install,RegistrationJournalDirection::inverse);
    if (!ok(journal_role_policy_v1_shape({fresh,repair},inverse,ji))) return 3;

    auto noop=inverse;
    noop.public_plan={PublicAction::repair,id(1),root,inverse.public_plan.post,inverse.public_plan.post};
    noop.transaction=id(7); noop.operation=id(8); noop.prior=pointer(inverse); noop.next_generation=4;
    noop.inverse_of.reset();
    const auto jn=select(noop,a,v1,a,v1);
    if (!ok(journal_role_policy_v1_shape({fresh,repair,inverse},noop,jn))) return 4;

    auto remove=noop;
    remove.public_plan={PublicAction::remove,id(1),root,noop.public_plan.post,std::nullopt};
    remove.transaction=id(9); remove.operation=id(10); remove.prior=pointer(noop); remove.next_generation=5;
    const auto jm=select(remove,a,v1,a,v1,RegistrationJournalKind::remove);
    const std::vector<GenerationIntentProjection> before_remove{fresh,repair,inverse,noop};
    if (!ok(journal_role_policy_v1_shape(before_remove,remove,jm))) return 5;

    auto undo_fresh=fresh;
    undo_fresh.public_plan={PublicAction::inverse,id(1),root,fresh.public_plan.post,std::nullopt};
    undo_fresh.operation=id(11); undo_fresh.prior=pointer(fresh); undo_fresh.next_generation=2;
    undo_fresh.inverse_of=fresh.operation;
    const auto ju=select(undo_fresh,a,v1,std::nullopt,std::nullopt,
        RegistrationJournalKind::install,RegistrationJournalDirection::inverse);
    if (!ok(journal_role_policy_v1_shape({fresh},undo_fresh,ju))) return 6;

    auto bad=inverse; bad.transaction=id(12);
    auto wrong=ji; wrong.transaction_id=bad.transaction;
    if (!ok(!journal_role_policy_v1_shape({fresh,repair},bad,wrong))) return 7;
    bad=remove; bad.public_plan={PublicAction::inverse,id(1),root,std::nullopt,remove.public_plan.pre};
    bad.operation=id(13); bad.prior=pointer(remove); bad.next_generation=6; bad.inverse_of=remove.operation;
    wrong=select(bad,a,v1,a,v1,RegistrationJournalKind::remove,RegistrationJournalDirection::inverse);
    if (!ok(!journal_role_policy_v1_shape({fresh,repair,inverse,noop,remove},bad,wrong))) return 8;
    bad=inverse; bad.public_plan={PublicAction::inverse,id(1),root,inverse.public_plan.post,inverse.public_plan.pre};
    bad.operation=id(14); bad.prior=pointer(inverse); bad.next_generation=4; bad.payload=b; bad.inverse_of=inverse.operation;
    wrong=select(bad,a,v1,b,v2,RegistrationJournalKind::install,RegistrationJournalDirection::inverse);
    if (!ok(!journal_role_policy_v1_shape({fresh,repair,inverse},bad,wrong))) return 9;
    bad=noop; bad.transaction=inverse.transaction;
    wrong=select(bad,a,v1,a,v1);
    if (!ok(!journal_role_policy_v1_shape({fresh,repair,inverse},bad,wrong))) return 10;
    bad=noop; bad.transaction=fresh.operation;
    wrong=select(bad,a,v1,a,v1);
    if (!ok(!journal_role_policy_v1_shape({fresh,repair,inverse},bad,wrong))) return 11;
    bad=noop; bad.operation=fresh.transaction;
    if (!ok(!journal_role_policy_v1_shape({fresh,repair,inverse},bad,jn))) return 12;
    auto invalid_history=repair;
    invalid_history.transaction=fresh.operation;
    bad=noop;
    bad.public_plan={PublicAction::repair,id(1),root,repair.public_plan.post,repair.public_plan.post};
    bad.prior=pointer(invalid_history); bad.next_generation=3; bad.payload=b;
    wrong=select(bad,b,v2,b,v2);
    if (!ok(!journal_role_policy_v1_shape({fresh,invalid_history},bad,wrong))) return 13;
    wrong=jr; wrong.old_digest=c;
    if (!ok(!journal_role_policy_v1_shape({fresh},repair,wrong))) return 14;
    wrong=jr; wrong.candidate_digest=c;
    if (!ok(!journal_role_policy_v1_shape({fresh},repair,wrong))) return 15;
    wrong=jr; wrong.policy_version=2;
    if (!ok(!journal_role_policy_v1_shape({fresh},repair,wrong))) return 16;
    wrong=jr; wrong.root=L"C:\\Other";
    if (!ok(!journal_role_policy_v1_shape({fresh},repair,wrong))) return 17;
    wrong=jr; wrong.old_version=L"0.5.2";
    if (!ok(!journal_role_policy_v1_shape({fresh},repair,wrong))) return 18;
    wrong=jm; wrong.kind=RegistrationJournalKind::install;
    if (!ok(!journal_role_policy_v1_shape(before_remove,remove,wrong))) return 19;
    wrong=ju; wrong.candidate_digest=b;
    if (!ok(!journal_role_policy_v1_shape({fresh},undo_fresh,wrong))) return 20;
    return checks == 20 ? 0 : 21;
}
