param([Parameter(Mandatory)][ValidatePattern('^S-1-5-21-(?:[0-9]+-){3}[0-9]+$')][string]$AccountSid)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or $env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
    $env:RUNNER_OS -cne 'Windows' -or $env:RUNNER_ARCH -cne 'X64' -or $env:GITHUB_RUN_ATTEMPT -cne '1') { throw 'Hosted scope refused.' }
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'TargetToken.cs')
function Require-Standard([Diagnostics.Process]$Process,[string]$Exe) {
    $state = [HubHostedTargetToken]::Observe($Process)
    if ($state.pid -ne $Process.Id -or $state.image -ine $Exe -or $state.token.userSid -cne $AccountSid -or
        $state.token.isElevated -or $state.token.hasAdministratorsSid -or $state.token.elevationType -ne 1 -or
        $state.token.integrityRid -ne 8192) { throw 'Live process did not match owned standard token and image.' }
}
$self = Get-Process -Id $PID
Require-Standard $self ([IO.Path]::GetFullPath((Join-Path $PSHOME 'pwsh.exe')))

& (Join-Path $PSScriptRoot 'check.ps1') -AccountSid $AccountSid
