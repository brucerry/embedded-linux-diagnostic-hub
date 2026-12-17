param([Parameter(Mandatory)][ValidatePattern('^S-1-5-21-(?:[0-9]+-){3}[0-9]+$')][string]$AccountSid)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or $env:GITHUB_ACTIONS -cne 'true' -or
    $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or
    $env:RUNNER_ARCH -cne 'X64' -or $env:GITHUB_RUN_ATTEMPT -cne '1') { throw 'Hosted scope refused.' }
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if ($sid -cne $AccountSid) { throw 'Owned controller scope refused.' }
# Invoke only after the controller's existing Require-Standard on the same process.
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'Venue.cs')
$result = [HubHostedVenue]::Observe()
Write-Output ('HUB_OWN_DESKTOP ' + $result)
if ($result -cne 'own-default-interactive-desktop') { throw 'Passive desktop preflight refused.' }
