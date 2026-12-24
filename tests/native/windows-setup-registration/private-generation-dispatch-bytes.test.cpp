// Focused real native decoder/CNG/fence fixture, no registry/file/child
// operation and no effect/authority entry. Expected bytes constructed
// separately from JS JSON.stringify field order and independent SHA256.
#include "../../../native/windows-setup-registration/private-generation-dispatch-bytes.h"
#include <memory>
#include <initializer_list>
#include <string>
#include <optional>
#include <utility>

using namespace diagnostic_hub::windows_registration;
namespace {
const char fresh_intent[] =
    "{\"schemaVersion\":1,\"account\":\"S-1-5-21-1-2-3-4\",\"installation\":\"12345678-1234-4"
    "abc-8abc-000000000001\",\"transaction\":\"12345678-1234-4abc-8abc-000000000002\",\"opera"
    "tion\":\"12345678-1234-4abc-8abc-000000000003\",\"root\":\"C:\\\\\xe6""\xb8""\xac"""
    "\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\",\"view\":64,\"acti"
    "on\":\"fresh\",\"prior\":null,\"nextGeneration\":1,\"pre\":null,\"post\":[[\"DisplayIcon"
    "\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hu"
    "b\xe2""\x80""\xa8""\\\\Diagnostic Hub.exe\"],[\"DisplayName\",\"REG_SZ\",\"Diagnostic Hu"
    "b 0.6.0-qualification.1 (12345678)\"],[\"DisplayVersion\",\"REG_SZ\",\"0.6.0-qualificati"
    "on.1\"],[\"InstallLocation\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6"""
    "\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\"],[\"NoModify\",\"REG_SZ\",\"1\"],[\""
    "NoRepair\",\"REG_SZ\",\"1\"],[\"Publisher\",\"REG_SZ\",\"Diagnostic Hub contributors\"],"
    "[\"UninstallString\",\"REG_SZ\",\"\\\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0"""
    "\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Uninstall Diagnostic Hub.exe\\\" /ROOT=\\"
    "\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80"""
    "\xa8""\\\"\"]],\"payload\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    "aaaaa\",\"inverseOf\":null}";
const char fresh_journal[] =
    "{\"policyVersion\":1,\"account\":\"S-1-5-21-1-2-3-4\",\"installationId\":\"12345678-1234"
    "-4abc-8abc-000000000001\",\"transactionId\":\"12345678-1234-4abc-8abc-000000000002\",\"r"
    "oot\":\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2"""
    "\x80""\xa8""\",\"kind\":\"install\",\"direction\":\"forward\",\"candidateDigest\":\"aaaa"
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\",\"candidateVersion\":\"0."
    "6.0-qualification.1\",\"oldDigest\":null,\"oldVersion\":null}";
const char fresh_fence[] =
    "{\"schemaVersion\":1,\"product\":\"dev.diagnostichub.desktop\",\"policyVersion\":1,\"acc"
    "ount\":\"S-1-5-21-1-2-3-4\",\"installation\":\"12345678-1234-4abc-8abc-000000000001\",\""
    "root\":\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2"""
    "\x80""\xa8""\",\"transaction\":\"12345678-1234-4abc-8abc-000000000002\",\"operation\":\""
    "12345678-1234-4abc-8abc-000000000003\",\"journalSelectionSHA256\":\"8d4138472dfebb1eb07d"
    "f68d3dfd0d23cd4f9b96bd8dc6c3a525fefcc702da35\",\"intentSHA256\":\"bbdecbe0782c08c81b92cf"
    "6548436169fd38772cdf402a1fb5f058400cf0686f\",\"originalHeadSHA256\":null,\"originalRecei"
    "ptsSHA256\":\"4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945\",\"origi"
    "nalStateSHA256\":\"74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b\",\""
    "nextHeadSHA256\":\"3c39197c153c561c105843d931ef48ee04d61d88f7d9dd6340e999d9ab07f680\",\""
    "nextReceiptSHA256\":\"034af6a4829ab028dcb3fe40bc6548d6b0567fefb9078110fac59a7c92b7e165\""
    ",\"nextStateSHA256\":\"a350ac5ef5dd692fcf02325c81ee3eaff930edfa8cbb439f2bfb5d5ab883fc5d"
    "\"}";
const char fresh_head[] =
    "{\"schemaVersion\":1,\"account\":\"S-1-5-21-1-2-3-4\",\"installation\":\"12345678-1234-4"
    "abc-8abc-000000000001\",\"root\":\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0"""
    "\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\",\"view\":64,\"generation\":1,\"operation\""
    ":\"12345678-1234-4abc-8abc-000000000003\",\"receipt\":\"034af6a4829ab028dcb3fe40bc6548d6"
    "b0567fefb9078110fac59a7c92b7e165\",\"state\":\"a350ac5ef5dd692fcf02325c81ee3eaff930edfa8"
    "cbb439f2bfb5d5ab883fc5d\"}";
const char fresh_receipt[] =
    "{\"schemaVersion\":1,\"assertion\":\"transactional-postimage\",\"intent\":{\"schemaVersi"
    "on\":1,\"account\":\"S-1-5-21-1-2-3-4\",\"installation\":\"12345678-1234-4abc-8abc-00000"
    "0000001\",\"transaction\":\"12345678-1234-4abc-8abc-000000000002\",\"operation\":\"12345"
    "678-1234-4abc-8abc-000000000003\",\"root\":\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6"""
    "\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\",\"view\":64,\"action\":\"fresh\",\"p"
    "rior\":null,\"nextGeneration\":1,\"pre\":null,\"post\":[[\"DisplayIcon\",\"REG_SZ\",\"C:"
    "\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80"""
    "\xa8""\\\\Diagnostic Hub.exe\"],[\"DisplayName\",\"REG_SZ\",\"Diagnostic Hub 0.6.0-quali"
    "fication.1 (12345678)\"],[\"DisplayVersion\",\"REG_SZ\",\"0.6.0-qualification.1\"],[\"In"
    "stallLocation\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f"""
    "\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\"],[\"NoModify\",\"REG_SZ\",\"1\"],[\"NoRepair\","
    "\"REG_SZ\",\"1\"],[\"Publisher\",\"REG_SZ\",\"Diagnostic Hub contributors\"],[\"Uninstal"
    "lString\",\"REG_SZ\",\"\\\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98"""
    "\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Uninstall Diagnostic Hub.exe\\\" /ROOT=\\\"C:\\\\"
    "\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\"
    "\"\"]],\"payload\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\","
    "\"inverseOf\":null}}";
const char fresh_state[] =
    "[[\"DisplayIcon\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f"""
    "\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Diagnostic Hub.exe\"],[\"DisplayName\",\"REG_SZ"
    "\",\"Diagnostic Hub 0.6.0-qualification.1 (12345678)\"],[\"DisplayVersion\",\"REG_SZ\","
    "\"0.6.0-qualification.1\"],[\"InstallLocation\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac"""
    "\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\"],[\"NoModify\",\"R"
    "EG_SZ\",\"1\"],[\"NoRepair\",\"REG_SZ\",\"1\"],[\"Publisher\",\"REG_SZ\",\"Diagnostic Hu"
    "b contributors\"],[\"UninstallString\",\"REG_SZ\",\"\\\"C:\\\\\xe6""\xb8""\xac""\xe8"""
    "\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Uninstall Diagnostic Hu"
    "b.exe\\\" /ROOT=\\\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\"
    "\\Hub\xe2""\x80""\xa8""\\\"\"]]";
const char repair_head[] =
    "{\"schemaVersion\":1,\"account\":\"S-1-5-21-1-2-3-4\",\"installation\":\"12345678-1234-4"
    "abc-8abc-000000000001\",\"root\":\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0"""
    "\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\",\"view\":64,\"generation\":2,\"operation\""
    ":\"12345678-1234-4abc-8abc-000000000005\",\"receipt\":\"efca92cf48f8ca0ffa4a333459f86c7a"
    "6f34f747e42fd555a0cb6d40bfa0c539\",\"state\":\"496112480f29b8f965f07f1f4f1470141afd74c86"
    "18a003c669dc71647412a54\"}";
const char repair_receipt[] =
    "{\"schemaVersion\":1,\"assertion\":\"transactional-postimage\",\"intent\":{\"schemaVersi"
    "on\":1,\"account\":\"S-1-5-21-1-2-3-4\",\"installation\":\"12345678-1234-4abc-8abc-00000"
    "0000001\",\"transaction\":\"12345678-1234-4abc-8abc-000000000004\",\"operation\":\"12345"
    "678-1234-4abc-8abc-000000000005\",\"root\":\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6"""
    "\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\",\"view\":64,\"action\":\"repair\",\""
    "prior\":{\"generation\":1,\"operation\":\"12345678-1234-4abc-8abc-000000000003\",\"recei"
    "pt\":\"034af6a4829ab028dcb3fe40bc6548d6b0567fefb9078110fac59a7c92b7e165\"},\"nextGenerat"
    "ion\":2,\"pre\":[[\"DisplayIcon\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9"""
    "\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Diagnostic Hub.exe\"],[\"Disp"
    "layName\",\"REG_SZ\",\"Diagnostic Hub 0.6.0-qualification.1 (12345678)\"],[\"DisplayVers"
    "ion\",\"REG_SZ\",\"0.6.0-qualification.1\"],[\"InstallLocation\",\"REG_SZ\",\"C:\\\\"
    "\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\"]"
    ",[\"NoModify\",\"REG_SZ\",\"1\"],[\"NoRepair\",\"REG_SZ\",\"1\"],[\"Publisher\",\"REG_SZ"
    "\",\"Diagnostic Hub contributors\"],[\"UninstallString\",\"REG_SZ\",\"\\\"C:\\\\\xe6"""
    "\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Unins"
    "tall Diagnostic Hub.exe\\\" /ROOT=\\\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0"""
    "\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\"\"]],\"post\":[[\"DisplayIcon\",\"REG_SZ"
    "\",\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2"""
    "\x80""\xa8""\\\\Diagnostic Hub.exe\"],[\"DisplayName\",\"REG_SZ\",\"Diagnostic Hub 0.6.0"
    " (12345678)\"],[\"DisplayVersion\",\"REG_SZ\",\"0.6.0\"],[\"InstallLocation\",\"REG_SZ\""
    ",\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80"""
    "\xa8""\"],[\"NoModify\",\"REG_SZ\",\"1\"],[\"NoRepair\",\"REG_SZ\",\"1\"],[\"Publisher\""
    ",\"REG_SZ\",\"Diagnostic Hub contributors\"],[\"UninstallString\",\"REG_SZ\",\"\\\"C:\\"
    "\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8"""
    "\\\\Uninstall Diagnostic Hub.exe\\\" /ROOT=\\\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9"""
    "\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\"\"]],\"payload\":\"bbbbbbbbbb"
    "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\",\"inverseOf\":null}}";
const char repair_state[] =
    "[[\"DisplayIcon\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f"""
    "\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Diagnostic Hub.exe\"],[\"DisplayName\",\"REG_SZ"
    "\",\"Diagnostic Hub 0.6.0 (12345678)\"],[\"DisplayVersion\",\"REG_SZ\",\"0.6.0\"],[\"Ins"
    "tallLocation\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98"""
    "\x80""\\\\Hub\xe2""\x80""\xa8""\"],[\"NoModify\",\"REG_SZ\",\"1\"],[\"NoRepair\",\"REG_S"
    "Z\",\"1\"],[\"Publisher\",\"REG_SZ\",\"Diagnostic Hub contributors\"],[\"UninstallString"
    "\",\"REG_SZ\",\"\\\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\"
    "\\Hub\xe2""\x80""\xa8""\\\\Uninstall Diagnostic Hub.exe\\\" /ROOT=\\\"C:\\\\\xe6""\xb8"""
    "\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\"\"]]";
const char noop_intent[] =
    "{\"schemaVersion\":1,\"account\":\"S-1-5-21-1-2-3-4\",\"installation\":\"12345678-1234-4"
    "abc-8abc-000000000001\",\"transaction\":\"12345678-1234-4abc-8abc-000000000006\",\"opera"
    "tion\":\"12345678-1234-4abc-8abc-000000000007\",\"root\":\"C:\\\\\xe6""\xb8""\xac"""
    "\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\",\"view\":64,\"acti"
    "on\":\"repair\",\"prior\":{\"generation\":2,\"operation\":\"12345678-1234-4abc-8abc-0000"
    "00000005\",\"receipt\":\"efca92cf48f8ca0ffa4a333459f86c7a6f34f747e42fd555a0cb6d40bfa0c53"
    "9\"},\"nextGeneration\":3,\"pre\":[[\"DisplayIcon\",\"REG_SZ\",\"C:\\\\\xe6""\xb8"""
    "\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Diagnostic "
    "Hub.exe\"],[\"DisplayName\",\"REG_SZ\",\"Diagnostic Hub 0.6.0 (12345678)\"],[\"DisplayVe"
    "rsion\",\"REG_SZ\",\"0.6.0\"],[\"InstallLocation\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac"""
    "\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\"],[\"NoModify\",\"R"
    "EG_SZ\",\"1\"],[\"NoRepair\",\"REG_SZ\",\"1\"],[\"Publisher\",\"REG_SZ\",\"Diagnostic Hu"
    "b contributors\"],[\"UninstallString\",\"REG_SZ\",\"\\\"C:\\\\\xe6""\xb8""\xac""\xe8"""
    "\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Uninstall Diagnostic Hu"
    "b.exe\\\" /ROOT=\\\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\"
    "\\Hub\xe2""\x80""\xa8""\\\"\"]],\"post\":[[\"DisplayIcon\",\"REG_SZ\",\"C:\\\\\xe6"""
    "\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Diagn"
    "ostic Hub.exe\"],[\"DisplayName\",\"REG_SZ\",\"Diagnostic Hub 0.6.0 (12345678)\"],[\"Dis"
    "playVersion\",\"REG_SZ\",\"0.6.0\"],[\"InstallLocation\",\"REG_SZ\",\"C:\\\\\xe6""\xb8"""
    "\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\"],[\"NoModify"
    "\",\"REG_SZ\",\"1\"],[\"NoRepair\",\"REG_SZ\",\"1\"],[\"Publisher\",\"REG_SZ\",\"Diagnos"
    "tic Hub contributors\"],[\"UninstallString\",\"REG_SZ\",\"\\\"C:\\\\\xe6""\xb8""\xac"""
    "\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Uninstall Diagnos"
    "tic Hub.exe\\\" /ROOT=\\\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98"""
    "\x80""\\\\Hub\xe2""\x80""\xa8""\\\"\"]],\"payload\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\",\"inverseOf\":null}";
const char noop_journal[] =
    "{\"policyVersion\":1,\"account\":\"S-1-5-21-1-2-3-4\",\"installationId\":\"12345678-1234"
    "-4abc-8abc-000000000001\",\"transactionId\":\"12345678-1234-4abc-8abc-000000000006\",\"r"
    "oot\":\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2"""
    "\x80""\xa8""\",\"kind\":\"install\",\"direction\":\"forward\",\"candidateDigest\":\"bbbb"
    "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\",\"candidateVersion\":\"0."
    "6.0\",\"oldDigest\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\""
    ",\"oldVersion\":\"0.6.0\"}";
const char noop_fence[] =
    "{\"schemaVersion\":1,\"product\":\"dev.diagnostichub.desktop\",\"policyVersion\":1,\"acc"
    "ount\":\"S-1-5-21-1-2-3-4\",\"installation\":\"12345678-1234-4abc-8abc-000000000001\",\""
    "root\":\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2"""
    "\x80""\xa8""\",\"transaction\":\"12345678-1234-4abc-8abc-000000000006\",\"operation\":\""
    "12345678-1234-4abc-8abc-000000000007\",\"journalSelectionSHA256\":\"ebc428d8f541238a28c3"
    "3225e9225075e55de1768bebbbcddea53c0c7887096c\",\"intentSHA256\":\"27f45d33d434ad621bfff8"
    "b477d0e641a6c237cf9aae42a1bcbd68544cae0aaf\",\"originalHeadSHA256\":\"1002849c83c3aca723"
    "e1ccaf14517fffa843735cc3dcf28218c7a824438f12eb\",\"originalReceiptsSHA256\":\"94e65f3df9"
    "e7d6c158eb198401ec13a0fe68b71f2bb9e36572ae3c6599c532ac\",\"originalStateSHA256\":\"49611"
    "2480f29b8f965f07f1f4f1470141afd74c8618a003c669dc71647412a54\",\"nextHeadSHA256\":\"c51d3"
    "1f070ba7adad10a53cfe409aa44b7a325f7d8b2118238b44cf004bce43b\",\"nextReceiptSHA256\":\"af"
    "fccda9ec1a77345f61688da367b2a4d533f4675c0375e43b8ad486ab5b59b8\",\"nextStateSHA256\":\"4"
    "96112480f29b8f965f07f1f4f1470141afd74c8618a003c669dc71647412a54\"}";
const char noop_head[] =
    "{\"schemaVersion\":1,\"account\":\"S-1-5-21-1-2-3-4\",\"installation\":\"12345678-1234-4"
    "abc-8abc-000000000001\",\"root\":\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0"""
    "\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\",\"view\":64,\"generation\":3,\"operation\""
    ":\"12345678-1234-4abc-8abc-000000000007\",\"receipt\":\"affccda9ec1a77345f61688da367b2a4"
    "d533f4675c0375e43b8ad486ab5b59b8\",\"state\":\"496112480f29b8f965f07f1f4f1470141afd74c86"
    "18a003c669dc71647412a54\"}";
const char noop_receipt[] =
    "{\"schemaVersion\":1,\"assertion\":\"transactional-postimage\",\"intent\":{\"schemaVersi"
    "on\":1,\"account\":\"S-1-5-21-1-2-3-4\",\"installation\":\"12345678-1234-4abc-8abc-00000"
    "0000001\",\"transaction\":\"12345678-1234-4abc-8abc-000000000006\",\"operation\":\"12345"
    "678-1234-4abc-8abc-000000000007\",\"root\":\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6"""
    "\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\",\"view\":64,\"action\":\"repair\",\""
    "prior\":{\"generation\":2,\"operation\":\"12345678-1234-4abc-8abc-000000000005\",\"recei"
    "pt\":\"efca92cf48f8ca0ffa4a333459f86c7a6f34f747e42fd555a0cb6d40bfa0c539\"},\"nextGenerat"
    "ion\":3,\"pre\":[[\"DisplayIcon\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9"""
    "\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Diagnostic Hub.exe\"],[\"Disp"
    "layName\",\"REG_SZ\",\"Diagnostic Hub 0.6.0 (12345678)\"],[\"DisplayVersion\",\"REG_SZ\""
    ",\"0.6.0\"],[\"InstallLocation\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6"""
    "\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\"],[\"NoModify\",\"REG_SZ\",\"1\"],[\""
    "NoRepair\",\"REG_SZ\",\"1\"],[\"Publisher\",\"REG_SZ\",\"Diagnostic Hub contributors\"],"
    "[\"UninstallString\",\"REG_SZ\",\"\\\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0"""
    "\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Uninstall Diagnostic Hub.exe\\\" /ROOT=\\"
    "\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80"""
    "\xa8""\\\"\"]],\"post\":[[\"DisplayIcon\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac""\xe8"""
    "\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Diagnostic Hub.exe\"],["
    "\"DisplayName\",\"REG_SZ\",\"Diagnostic Hub 0.6.0 (12345678)\"],[\"DisplayVersion\",\"RE"
    "G_SZ\",\"0.6.0\"],[\"InstallLocation\",\"REG_SZ\",\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9"""
    "\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\"],[\"NoModify\",\"REG_SZ\",\"1"
    "\"],[\"NoRepair\",\"REG_SZ\",\"1\"],[\"Publisher\",\"REG_SZ\",\"Diagnostic Hub contribut"
    "ors\"],[\"UninstallString\",\"REG_SZ\",\"\\\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6"""
    "\xf0""\x9f""\x98""\x80""\\\\Hub\xe2""\x80""\xa8""\\\\Uninstall Diagnostic Hub.exe\\\" /R"
    "OOT=\\\"C:\\\\\xe6""\xb8""\xac""\xe8""\xa9""\xa6""\xf0""\x9f""\x98""\x80""\\\\Hub\xe2"""
    "\x80""\xa8""\\\"\"]],\"payload\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    "bbbbbbbbbbb\",\"inverseOf\":null}}";
constexpr std::wstring_view fresh_intent_sha = L"bbdecbe0782c08c81b92cf6548436169fd38772cdf402a1fb5f058400cf0686f";
constexpr std::wstring_view fresh_fence_sha = L"8d2fece5951cd8a174d274d7fea03cd98f7d13d6ff20de09308fc5fe1d1ff63e";
constexpr std::wstring_view noop_intent_sha = L"27f45d33d434ad621bfff8b477d0e641a6c237cf9aae42a1bcbd68544cae0aaf";
constexpr std::wstring_view noop_fence_sha = L"7a287f0ac499f64188d881da48eddd7f5b1c8c3f54a833dc0e5bd26e9f3b68c5";
constexpr std::wstring_view fresh_operation = L"12345678-1234-4abc-8abc-000000000003";
constexpr std::wstring_view repair_operation = L"12345678-1234-4abc-8abc-000000000005";
constexpr std::wstring_view noop_operation = L"12345678-1234-4abc-8abc-000000000007";

HeldGenerationDispatchBytes fresh_input() {
    return {fresh_intent,std::wstring(fresh_intent_sha),fresh_journal,fresh_fence,
        std::nullopt,{},"null"};
}
HeldGenerationDispatchBytes noop_input() {
    // Intentionally reversed actual enumerator order; native verifier must
    // decode actual leaf names and canonical generation order before replay.
    return {noop_intent,std::wstring(noop_intent_sha),noop_journal,noop_fence,
        std::string(repair_head),{{std::wstring(repair_operation),repair_receipt},
         {std::wstring(fresh_operation),fresh_receipt}},repair_state};
}
bool known_closed_or_unused(const GenerationDigestLedger& x) {
    return !generation_dispatch_detail::unresolved(x) && (!x.used || x.closed);
}
[[noreturn]] void park_crypto_unknown() {
    // Preserve owning ledgers in their still-live caller stack. No explicit
    // close, retry, registry operation or process termination. Disposable
    // hosted job timeout containment is separate from passing evidence.
    for (;;) Sleep(INFINITE);
}
bool check(const HeldGenerationDispatchBytes& raw,bool positive,std::wstring_view fence_hash,
           const char* head,const char* receipt,const char* expected_state) {
    auto generation=std::make_unique<GenerationDigestLedger>();
    auto fence=std::make_unique<GenerationDigestLedger>();
    std::optional<CheckedHeldGenerationDispatch> result;
    const auto status=check_held_dispatch_generation_bytes_once(raw,*generation,*fence,result);
    if (status==GenerationByteCheck::uncertain ||
        !known_closed_or_unused(*generation) || !known_closed_or_unused(*fence))
        park_crypto_unknown();
    if (!positive) return status==GenerationByteCheck::refused && !result;
    if (status!=GenerationByteCheck::checked || !result ||
        !generation->closed || !fence->closed ||
        std::wstring_view(result->fence_sha256)!=fence_hash ||
        result->bytes.new_head!=head || result->bytes.new_receipt!=receipt ||
        result->bytes.after_state!=expected_state ||
        result->bytes.before_state!=raw.actual_before_public_state ||
        result->bytes.prior_head!=raw.raw_before_head ||
        result->bytes.prior_receipts.size()!=raw.actual_before_receipts.size()) return false;
    if (raw.actual_before_receipts.size()==2)
        return std::wstring_view(result->bytes.prior_receipts[0].first)==fresh_operation &&
            result->bytes.prior_receipts[0].second==fresh_receipt &&
            std::wstring_view(result->bytes.prior_receipts[1].first)==repair_operation &&
            result->bytes.prior_receipts[1].second==repair_receipt;
    return raw.actual_before_receipts.empty() && result->bytes.prior_receipts.empty();
}
bool refused(const HeldGenerationDispatchBytes& raw) {
    return check(raw,false,L"",nullptr,nullptr,nullptr);
}
} // namespace

int main() {
    auto fresh=fresh_input();
    auto second=noop_input();
    if (!check(fresh,true,fresh_fence_sha,fresh_head,fresh_receipt,fresh_state)) return 1;
    if (!check(second,true,noop_fence_sha,noop_head,noop_receipt,repair_state)) return 2;
    // Decode and exact canonical reencode standalone for actual receipt rows.
    const auto decoded=decode_held_generation_receipt(fresh_receipt);
    if (!decoded || std::wstring_view(decoded->operation)!=fresh_operation ||
        canonical_generation_receipt(*decoded)!=std::optional<std::string>(fresh_receipt)) return 3;
    const auto noop=decode_held_generation_intent(noop_intent);
    if (!noop || std::wstring_view(noop->operation)!=noop_operation || noop->next_generation!=3) return 4;
    auto bad=fresh;bad.raw_intent.push_back(' ');
    if (!refused(bad)) return 5;
    bad=fresh;bad.raw_intent.insert(1,"\"schemaVersion\":1,");
    if (!refused(bad)) return 6;
    bad=fresh;
    { const auto pos=bad.raw_intent.find("\"nextGeneration\":1");
      if (pos==std::string::npos) return 7;
      bad.raw_intent.insert(pos+17,"0"); }
    if (!refused(bad)) return 8;
    bad=fresh;
    { const auto pos=bad.raw_intent.find("\xe6");
      if (pos==std::string::npos) return 9;
      bad.raw_intent[pos]=static_cast<char>(0xc0); } // overlong leading byte.
    if (!refused(bad)) return 10;
    bad=fresh;
    { const auto pos=bad.raw_intent.find("\\\\");
      if (pos==std::string::npos) return 11;
      bad.raw_intent.replace(pos,2,"\\u005c"); } // valid JSON, not canonical escape.
    if (!refused(bad)) return 12;
    bad=fresh;bad.raw_intent.insert(bad.raw_intent.size()-1,",\"extra\":true");
    if (!refused(bad)) return 13;
    bad=fresh;
    { constexpr std::string_view old="\"pre\":null,\"post\":";
      const auto pos=bad.raw_intent.find(old);
      if (pos==std::string::npos) return 14;
      bad.raw_intent.replace(pos,old.size(),"\"post\":null,\"pre\":"); }
    if (!refused(bad)) return 15;
    bad=fresh;bad.raw_journal_selection.push_back('\n');
    if (!refused(bad)) return 16;
    bad=fresh;
    { const std::string marker="\"candidateDigest\":\"";
      const auto pos=bad.raw_journal_selection.find(marker);
      if (pos==std::string::npos) return 17;
      auto& digit=bad.raw_journal_selection[pos+marker.size()];digit=digit=='a'?'b':'a'; }
    if (!refused(bad)) return 18;
    bad=fresh;bad.intent_sha256[0]=bad.intent_sha256[0]==L'a'?L'b':L'a';
    if (!refused(bad)) return 19;
    bad=fresh;bad.actual_before_public_state=fresh_state;
    if (!refused(bad)) return 20;
    // Mutate all sixteen actual fence fields (including the non-null original
    // head with two prior receipts), without changing authentic intent,
    // original raw receipts/journal or actual ordinary preimage.
    for (const auto* key:{"schemaVersion","product","policyVersion","account","installation","root",
                          "transaction","operation","journalSelectionSHA256","intentSHA256",
                          "originalHeadSHA256","originalReceiptsSHA256","originalStateSHA256",
                          "nextHeadSHA256","nextReceiptSHA256","nextStateSHA256"}) {
        bad=second;
        const auto marker=std::string("\"")+key+"\":";
        const auto pos=bad.raw_fence.find(marker);
        if (pos==std::string::npos || pos+marker.size()>=bad.raw_fence.size()) return 21;
        auto at=pos+marker.size();
        if (bad.raw_fence[at]=='"') ++at;
        if (at>=bad.raw_fence.size()) return 22;
        auto& digit=bad.raw_fence[at];
        digit=(digit>='0' && digit<='9')?(digit=='1'?'2':'1'):(digit=='a'?'b':'a');
        if (!refused(bad)) return 23;
    }
    bad=second;bad.actual_before_receipts[0].operation_name=std::wstring(fresh_operation);
    if (!refused(bad)) return 24;
    bad=second;bad.actual_before_receipts.pop_back();
    if (!refused(bad)) return 25;
    bad=second;bad.actual_before_receipts.push_back(bad.actual_before_receipts.back());
    if (!refused(bad)) return 26;
    bad=second;bad.raw_before_head=std::string(fresh_head);
    if (!refused(bad)) return 27;
    bad=second;bad.raw_before_head->pop_back();
    if (!refused(bad)) return 28;
    bad=second;bad.actual_before_receipts[0].raw_receipt.push_back('\n');
    if (!refused(bad)) return 29;
    bad=second;bad.raw_fence.push_back(' ');
    if (!refused(bad)) return 30;
    // Shared crypto ledger refused before any CNG acquisition.
    {
        auto crypto=std::make_unique<GenerationDigestLedger>();
        std::optional<CheckedHeldGenerationDispatch> output;
        if (check_held_dispatch_generation_bytes_once(fresh,*crypto,*crypto,output)!=GenerationByteCheck::refused ||
            output || crypto->used) return 31;
    }
    return 0;
}
