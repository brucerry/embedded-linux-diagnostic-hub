param(
    [Parameter(Mandatory)][ValidatePattern('^S-1-5-21-(?:[0-9]+-){3}[0-9]+$')][string]$AccountSid,
    [Parameter(Mandatory)][ValidatePattern('^[1-9][0-9]{1,19}$')][string]$RunId,
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Controller,
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ScopeDigest
)
$ErrorActionPreference = 'Stop'
$stage = 'scope'
try {
    if (-not $IsWindows) { throw 'Windows required.' }
    if ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $AccountSid) { throw 'Disposable owner refused.' }
    # The guarded workflow parent creates this file in its read-only-for-child staging root.
    $receipt = Join-Path $PSScriptRoot 'hosted-venue-scope.txt'
    $item = Get-Item -LiteralPath $receipt -Force
    if ($item -isnot [IO.FileInfo] -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Scope receipt is not ordinary.' }
    $b = [byte[]]::new(512)
    $stream = [IO.File]::Open($receipt,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    try {
        if ($stream.Length -lt 1 -or $stream.Length -ge $b.Length) { throw 'Scope receipt length.' }
        $count = [int]$stream.Length
        $stream.ReadExactly($b,0,$count)
    } finally { $stream.Dispose() }
    $actual = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([byte[]]$b[0..($count-1)])).ToLowerInvariant()
    $expected = 'hub-hosted-venue-v1|github-hosted|Windows|X64|1|brucerry/embedded-linux-diagnostic-hub|'+$RunId+'|'+$Controller+'|'+$AccountSid
    if ($actual -cne $ScopeDigest -or [Text.Encoding]::ASCII.GetString($b,0,$count) -cne $expected) { throw 'Scope receipt mismatch.' }

    $stage = 'token'
    Add-Type -LiteralPath (Join-Path $PSScriptRoot 'TargetToken.cs')
    $self = Get-Process -Id $PID
    $image = [IO.Path]::GetFullPath((Join-Path $PSHOME 'pwsh.exe'))
    $state = [HubHostedTargetToken]::Observe($self)
    if ($state.pid -ne $self.Id -or $state.image -ine $image -or $state.token.userSid -cne $AccountSid -or
        $state.token.isElevated -or $state.token.hasAdministratorsSid -or $state.token.elevationType -ne 1 -or
        $state.token.integrityRid -ne 8192) { throw 'Owned standard controller token refused.' }

    $stage = 'desktop'
    $result = & (Join-Path $PSScriptRoot 'check.ps1')
    if ($result -cnotmatch '^(own-default-interactive-desktop|noninteractive|session-refused|station-refused|desktop-refused|platform-refused)$') { throw 'Unexpected desktop observation.' }
    Write-Output ('HUB_OWN_VENUE desktop:'+ $result)
    if ($result -cne 'own-default-interactive-desktop') { exit 2 }
    exit 0
} catch {
    Write-Output ('HUB_OWN_VENUE '+$stage+':refused')
    exit 2
}
