param([Parameter(Mandatory)][string]$ExpectedSid, [switch]$NoninteractiveProbe)
$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
if ($identity.User.Value -cne $ExpectedSid -or
    ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'HUB_DOWNLOADER_CHILD_IDENTITY_REFUSED'
}
if ($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1) {
    throw 'HUB_DOWNLOADER_CHILD_RUNTIME_REFUSED'
}
$profile = [Environment]::GetFolderPath('LocalApplicationData')
if (-not $profile -or -not [IO.Directory]::Exists($profile)) {
    throw 'HUB_DOWNLOADER_CHILD_PROFILE_UNAVAILABLE'
}
$tempRoot = Join-Path $profile ('HubDownloader-' + [Guid]::NewGuid().ToString('N'))
$oldTemp = $env:TEMP
$oldTmp = $env:TMP
[IO.Directory]::CreateDirectory($tempRoot) | Out-Null
try {
    $entry = Get-Item -LiteralPath $tempRoot
    $owner = (Get-Acl -LiteralPath $tempRoot).GetOwner([Security.Principal.SecurityIdentifier]).Value
    if ($owner -cne $ExpectedSid -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'HUB_DOWNLOADER_CHILD_TEMP_OWNER_REFUSED'
    }
    $env:TEMP = $tempRoot
    $env:TMP = $tempRoot
    Write-Output 'HUB_DOWNLOADER_STANDARD_USER_TEMP_OWNER_VERIFIED'
    $fixture = Join-Path $PSScriptRoot 'tests/windows-downloader.ps1'
    & $fixture -NoninteractiveProbe:$NoninteractiveProbe
} catch {
    $message = $_.Exception.Message
    if ($message -match '^Case ([A-Za-z0-9-]{1,48}) (failed|did not refuse)') {
        $case = $Matches[1]
        $kind = if ($message -match 'owned by your current user') { 'owner' } elseif ($message -match 'approval surface') { 'approval' } else { 'other' }
        Write-Output "HUB_DOWNLOADER_FIXTURE_CASE_FAILURE name=$case kind=$kind"
    } elseif ($message -cmatch '^HUB_DOWNLOADER_[A-Z_]+$') {
        Write-Output $message
    }
    throw 'HUB_DOWNLOADER_STANDARD_USER_FIXTURE_FAILED'
} finally {
    $env:TEMP = $oldTemp
    $env:TMP = $oldTmp
    if ((Get-ChildItem -LiteralPath $tempRoot -Force | Measure-Object).Count -ne 0) {
        throw 'HUB_DOWNLOADER_CHILD_TEMP_NOT_EMPTY'
    }
    [IO.Directory]::Delete($tempRoot,$false)
}
