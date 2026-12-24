// Pure projection control only. Does not import Windows or call effect/witness.
// Proposed compile-only/ordinary non-native controls; not executed here.
#include "../../../native/windows-setup-registration/public-record-contract.h"
#include <cstddef>
#include <initializer_list>
#include <optional>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

using namespace diagnostic_hub::windows_registration;

int main() {
    const std::wstring id = L"12345678-1234-4123-8123-123456789abc";
    const std::wstring root = L"C:\\Users\\Example\\Diagnostic Hub";
    unsigned checked = 0;
    const auto require = [&](bool ok) {
        if (!ok) throw std::runtime_error("Public record control refused.");
        ++checked;
    };
    const auto final = derive_public_image(root, id, L"0.6.0");
    const auto prior = derive_public_image(root, id, L"0.6.0-qualification.1");
    require(final.has_value() && prior.has_value() && *final != *prior);
    const PublicImage exact_final{{
        L"C:\\Users\\Example\\Diagnostic Hub\\Diagnostic Hub.exe",
        L"Diagnostic Hub 0.6.0 (12345678)",
        L"0.6.0",
        L"C:\\Users\\Example\\Diagnostic Hub",
        L"1",
        L"1",
        L"Diagnostic Hub contributors",
        L"\"C:\\Users\\Example\\Diagnostic Hub\\Uninstall Diagnostic Hub.exe\" /ROOT=\"C:\\Users\\Example\\Diagnostic Hub\""
    }};
    require(*final == exact_final);
    require(public_child_name(id) == std::optional<std::wstring>(L"DiagnosticHub-12345678-1234-4123-8123-123456789abc"));
    const auto plan = [&](PublicAction action, std::optional<PublicImage> before,
                         std::optional<PublicImage> after) {
        return PublicPlan{action, id, root, std::move(before), std::move(after)};
    };
    require(exact_public_projection(plan(PublicAction::fresh, {}, final)));
    require(exact_public_projection(plan(PublicAction::repair, final, final)));
    require(exact_public_projection(plan(PublicAction::repair, prior, final)));
    require(exact_public_projection(plan(PublicAction::remove, final, {})));
    require(exact_public_projection(plan(PublicAction::inverse, final, prior)));
    require(exact_public_projection(plan(PublicAction::inverse, final, {})));
    require(exact_public_projection(plan(PublicAction::inverse, {}, final)));
    require(!exact_public_projection(plan(PublicAction::fresh, prior, final)));
    require(!exact_public_projection(plan(PublicAction::fresh, {}, {})));
    require(!exact_public_projection(plan(PublicAction::repair, {}, final)));
    require(!exact_public_projection(plan(PublicAction::repair, final, {})));
    require(!exact_public_projection(plan(PublicAction::remove, final, prior)));
    require(!exact_public_projection(plan(PublicAction::remove, {}, {})));
    require(!exact_public_projection(plan(PublicAction::inverse, {}, {})));
    require(!exact_public_projection(plan(static_cast<PublicAction>(99), prior, final)));
    for (std::size_t i = 0; i < kPublicNames.size(); ++i) {
        PublicImage changed = *final;
        changed.values[i] += L"!";
        require(!exact_public_projection(plan(PublicAction::fresh, {}, changed)));
        require(!exact_public_projection(plan(PublicAction::remove, changed, {})));
    }
    auto foreign_root = plan(PublicAction::repair, prior, final);
    foreign_root.root = L"C:\\Users\\Other";
    require(!exact_public_projection(foreign_root));
    auto foreign_uuid = plan(PublicAction::repair, prior, final);
    foreign_uuid.installation = L"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    require(!exact_public_projection(foreign_uuid));
    require(!public_child_name(L"12345678-1234-4123-8123-123456789abC"));
    require(!public_child_name(L"12345678-1234-4123-7123-123456789abc"));
    require(!public_child_name(L"../foreign"));
    for (const auto* value : {L"C:\\", L"C:\\Users\\..\\Hub",
                              L"C:\\Users\\.\\Hub", L"C:\\Users\\Hub\\",
                              L"C:\\Users\\Hub. ", L"C:/Users/Hub",
                              L"\\\\host\\share\\Hub", L"C:\\Users\\\"Hub",
                              L"C:\\Users\\\\Hub"}) {
        require(!derive_public_image(value, id, L"0.6.0"));
    }
    for (const auto* value : {L"v0.6.0", L"00.6.0", L"0.6",
                              L"0.6.0.1", L"0.6.0-", L"0.6.0-a..b",
                              L"0.6.0-01", L"0.6.0-a!", L"0.6.0+build",
                              L"9007199254740992.6.0"}) {
        require(!derive_public_image(root, id, value));
    }
    require(!utf16_text(std::wstring(1, static_cast<wchar_t>(0xd800)), 8));
    require(!utf16_text(std::wstring(1, static_cast<wchar_t>(0xdc00)), 8));
    require(!utf16_text(std::wstring(1, L'\0'), 8));
    require(!utf16_text(std::wstring(1, static_cast<wchar_t>(0x7f)), 8));
    require(utf16_text(std::wstring{static_cast<wchar_t>(0xd83d),
                                   static_cast<wchar_t>(0xde00)}, 8));
    require(checked == 63);
    return 0;
}
