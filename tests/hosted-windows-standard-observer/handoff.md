# Windows hosted standard-user test plan

Use a fresh, disposable hosted x64 Windows runner only. Require the interactive desktop and exact
frozen source d883ccc7af6c95bd2510eda1b1bbe9ab91bee330, Setup digest, payload manifest digest, and
per-user install path. Never use a personal machine, copy credentials, disable UAC, elevate the
installer, or accept a filtered administrator token. Seed the runner with a dedicated local
non-administrator test account in an isolated trial, with a short-lived credential kept in process
memory. Before Setup, run a harmless desktop/profile readiness probe using that same account.
Fail closed if the account cannot open the owned interactive desktop. Do not change desktop ACLs
or weaken the safety guard to make the hosted venue work.

Reuse reviewed window-stage checks and 72-file payload comparison from hosted-windows-setup-install.
The frozen NSIS manifest requests user execution. Independently inspect target tokens on retained
process handles for Setup and the launched installed executable, not the CI observer. Query
TokenUser, TokenElevation, TokenElevationType, TokenGroups including deny-only group entries, and
TokenIntegrityLevel using GetTokenInformation, reusing the repository's authority fixture predicates.
Require the expected SID, not elevated, no Administrators SID, Default elevation type, and medium
integrity. Bind process creation time and actual executable image/digest to the owned handle and
the independently selected package. Use the real application window on the owned desktop for
launch; verify both exits, owned helper retirement, and retained installed inventory. Do not launch
or test on the user's Windows or Mac. Distinguish Windows Server CI evidence from a Windows 10
desktop compatibility result.

The local validator tests use synthetic receipts. Next implement and compile the small native
target-token observer in a hosted build-only check; then run the disposable-account/desktop
readiness probe before the actual frozen installer trial. No release qualification inferred.
