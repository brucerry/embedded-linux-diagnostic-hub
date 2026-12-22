# Synthetic exact nested PowerShell image/profile/token witness.
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$phase='scope'
try {
  if ($env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or
      $env:GITHUB_REF -cne 'refs/heads/ci/v060-windows-stock-node-nested-trace-20261223' -or
      $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:GITHUB_RUN_ATTEMPT -cne '1') { throw 'Diagnostic scope refused.' }
  $current=[Diagnostics.Process]::GetCurrentProcess()
  $id=[Security.Principal.WindowsIdentity]::GetCurrent()
  $principal=[Security.Principal.WindowsPrincipal]::new($id)
  $phase='sid'
  if ($id.User.Value -cne $env:HUB_TEST_NODE_STANDARD_SID) { throw 'Nested user refused.' }
  $phase='admin'
  if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Nested admin role refused.' }
  $phase='session'
  if ($current.SessionId -ne [int]$env:HUB_TEST_NODE_SESSION) { throw 'Nested session refused.' }
  $phase='image'
  if ($current.MainModule.FileName -ine $env:HUB_TEST_NODE_PS51) { throw 'Nested image refused.' }
  # Match the loaded profile instead of trusting a guessed environment.
  $phase='profile-registry'
  $profileKey='HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\'+$id.User.Value
  $actualProfile=(Get-ItemProperty -LiteralPath $profileKey -Name ProfileImagePath).ProfileImagePath
  $actualProfile=[Environment]::ExpandEnvironmentVariables($actualProfile)
  $phase='profile-path'
  if ($actualProfile -ine $env:USERPROFILE -or -not (Test-Path -LiteralPath $actualProfile -PathType Container)) { throw 'Nested loaded profile refused.' }
  $phase='output'
  [Console]::WriteLine('HUB_WINDOWS_STOCK_MEMORY=nested-ps-exact-user-image')
  exit 0
} catch {
  if ($phase -cnotin @('scope','sid','admin','session','image','profile-registry','profile-path','output')) { $phase='scope' }
  [Console]::Error.WriteLine('HUB_WINDOWS_STOCK_NESTED_PS_FAIL='+$phase)
  exit 1
}
