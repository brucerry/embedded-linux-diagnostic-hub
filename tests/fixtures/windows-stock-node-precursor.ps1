# Synthetic exact nested PowerShell image/profile/token witness.
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
try {
  if ($env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or
      $env:GITHUB_REF -cne 'refs/heads/ci/v060-windows-stock-node-execution-20261223' -or
      $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:GITHUB_RUN_ATTEMPT -cne '1') { throw 'Diagnostic scope refused.' }
  $current=[Diagnostics.Process]::GetCurrentProcess()
  $id=[Security.Principal.WindowsIdentity]::GetCurrent()
  $principal=[Security.Principal.WindowsPrincipal]::new($id)
  if ($id.User.Value -cne $env:HUB_TEST_NODE_STANDARD_SID -or
      $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -or
      $current.SessionId -ne [int]$env:HUB_TEST_NODE_SESSION -or
      $current.MainModule.FileName -ine $env:HUB_TEST_NODE_PS51) { throw 'Nested process user/image/session refused.' }
  # Match the loaded profile instead of trusting a guessed environment.
  $profileKey='HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\'+$id.User.Value
  $actualProfile=(Get-ItemProperty -LiteralPath $profileKey -Name ProfileImagePath).ProfileImagePath
  $actualProfile=[Environment]::ExpandEnvironmentVariables($actualProfile)
  if ($actualProfile -ine $env:USERPROFILE -or -not (Test-Path -LiteralPath $actualProfile -PathType Container)) { throw 'Nested loaded profile refused.' }
  [Console]::WriteLine('HUB_WINDOWS_STOCK_MEMORY=nested-ps-exact-user-image')
  exit 0
} catch {
  [Console]::Error.WriteLine('HUB_WINDOWS_STOCK_MEMORY=nested-ps-refused')
  exit 1
}
