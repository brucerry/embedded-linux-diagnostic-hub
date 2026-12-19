. (Join-Path $PSScriptRoot 'confirm-state.ps1')
function Assert-PlainRetentionDirectory([string]$Path) {
    $p=[IO.Path]::GetFullPath($Path)
    $item=Get-Item -LiteralPath $p -Force -ErrorAction Stop
    for($d=$item;$null -ne $d;$d=$d.Parent){
        if($d -isnot [IO.DirectoryInfo] -or -not $d.Exists -or ($d.Attributes -band [IO.FileAttributes]::ReparsePoint)){
            throw 'Retention directory identity refused.'
        }
    }
    return $p
}
function Get-ExactOwnedInstallPresence([string]$OwnedParent,[string]$Install) {
    $safeParent=Assert-PlainRetentionDirectory $OwnedParent
    $p=[IO.Path]::GetFullPath($Install)
    if(-not [IO.Path]::GetDirectoryName($p).Equals($safeParent,[StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFileName($p) -cne 'App') { throw 'Install location outside reviewed scope.' }
    # Enumerate only the owned parent successfully. Provider failure cannot mean absent.
    $entries=@(Get-ChildItem -LiteralPath $safeParent -Force -ErrorAction Stop | Where-Object { $_.Name -ieq 'App' })
    if($entries.Count -eq 0){return 'absent'}
    if($entries.Count -ne 1 -or $entries[0] -isnot [IO.DirectoryInfo] -or ($entries[0].Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Install entry identity refused.'}
    return 'present'
}
function Get-RetainedMarkerHash([string]$Root,[string]$Name) {
    if($Name -cnotmatch '^hub-ci-(settings|report)\.fixture$'){throw 'Unreviewed retention marker.'}
    $safeRoot=Assert-PlainRetentionDirectory $Root
    $path=Join-Path $safeRoot $Name
    $f=Get-Item -LiteralPath $path -Force -ErrorAction Stop
    if($f -isnot [IO.FileInfo] -or $f.Length -le 0 -or $f.Length -gt 1024 -or ($f.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Marker identity refused.'}
    $s=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    try {
        $digest=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($s))
        $v=Get-Item -LiteralPath $path -Force -ErrorAction Stop
        if($s.Length -ne $f.Length -or $v.Length -ne $f.Length -or $v.LastWriteTimeUtc -ne $f.LastWriteTimeUtc -or ($v.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Marker changed during read.'}
        return $digest
    } finally {$s.Dispose()}
}
function Get-OwnedUninstallRegistryPresence([string]$AccountSid,[string]$RegPath) {
    if(-not $IsWindows -or [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $AccountSid){throw 'Foreign registry context refused.'}
    $prefix='Software\Microsoft\Windows\CurrentVersion\Uninstall'
    if($RegPath -cnotmatch '^Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DiagnosticHub-[0-9a-f-]{36}$'){throw 'Registry path outside reviewed scope.'}
    $owned=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($prefix,$false)
    if($null -eq $owned){throw 'Registry parent unavailable.'}
    try {
       $key=$owned.OpenSubKey($RegPath.Substring($prefix.Length+1),$false)
       if($null -eq $key){return 'absent'}
       $key.Dispose()
       return 'present'
    } finally {$owned.Dispose()}
}
