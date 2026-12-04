# Read-only; caller is an already verified standard-user process for the hosted lane.
function Get-HubRemovalInventory([string]$Existing,[string]$InstallationId,[string]$SelectedSid,[string]$Phase) {
    if (-not $IsWindows -or -not [Environment]::UserInteractive -or
        [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $SelectedSid -or
        $InstallationId -cnotmatch '^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$' -or
        $Phase -cnotin @('before','after')) { throw 'Owned removal snapshot admission refused.' }
    $user = [IO.Path]::GetFullPath([Environment]::GetFolderPath('UserProfile'))
    $root = [IO.Path]::GetFullPath($Existing)
    $parent = [IO.Path]::GetDirectoryName($root)
    if ([IO.Path]::GetDirectoryName($parent) -ine $user -or
        [IO.Path]::GetFileName($parent) -cnotmatch '^Hub-CI-owned-[a-f0-9]{32}$' -or
        [IO.Path]::GetFileName($root) -cne 'App') { throw 'Unexpected disposal root.' }
    function Confirm-RemovalPath([string]$P, [bool]$RequireFile) {
        $raw = Get-Item -LiteralPath $P -Force -ErrorAction Stop
        if ($raw.Attributes -band [IO.FileAttributes]::ReparsePoint -or $raw.PSIsContainer -eq $RequireFile) {
            throw 'Unexpected alias or entry type in removal inventory.'
        }
        $owner = if ($RequireFile) { $raw.Directory } else { $raw }
        while ($null -ne $owner) {
            if ($owner.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Removal inventory ancestor alias.' }
            $owner = $owner.Parent
        }
        return $raw
    }
    [void](Confirm-RemovalPath $parent $false)
    $profile = Join-Path $env:APPDATA ('DiagnosticHub\profiles\' + $InstallationId)
    $link = Join-Path $env:APPDATA ('Microsoft\Windows\Start Menu\Programs\Diagnostic Hub\Diagnostic Hub (' + $InstallationId.Substring(0,8) + ').lnk')
    $reg = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\DiagnosticHub-' + $InstallationId
    $uninstall = Join-Path $root 'Uninstall Diagnostic Hub.exe'
    $record = Join-Path $root '.diagnostic-hub-installation.json'
    $payload = Join-Path $root 'Diagnostic Hub.exe'
    $files = [ordered]@{payload=$payload;ownerRecord=$record;uninstaller=$uninstall;startEntry=$link}
    $observed = [ordered]@{}
    foreach ($name in $files.Keys) {
        $found = $null
        try { $found = Confirm-RemovalPath $files[$name] $true }
        catch [System.Management.Automation.ItemNotFoundException] {}
        if ($Phase -ceq 'before') { if ($null -eq $found) { throw 'Expected owned entry is missing.' } }
        elseif ($null -ne $found) { throw 'Owned entry still exists after removal.' }
        $observed[$name] = $true
    }
    if ($Phase -ceq 'after' -and (Test-Path -LiteralPath $root -ErrorAction Stop)) {
        throw 'Owned installation root still exists.'
    }
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($reg,$false)
    try {
        if ($Phase -ceq 'before') {
            if ($null -eq $key -or $key.GetValue('InstallLocation') -cne $root -or
                $key.GetValue('UninstallString') -cne ('"' + $uninstall + '" /ROOT="' + $root + '"')) {
                throw 'Uninstaller registration does not belong to the observed application.'
            }
        } elseif ($null -ne $key) { throw 'Owned uninstall registration still exists.' }
        $observed['uninstallRegistration'] = $true
    } finally { if ($null -ne $key) { $key.Dispose() } }
    $markers = [ordered]@{}
    $markPaths = [ordered]@{profile=(Join-Path $profile 'hub-ci-removal-profile.txt');
        report=(Join-Path $profile 'reports\hub-ci-removal-report.txt');
        outsideSibling=(Join-Path $parent 'hub-ci-removal-sibling.txt')}
    foreach ($name in $markPaths.Keys) {
        $mark=Confirm-RemovalPath $markPaths[$name] $true
        if ($mark.Length -ne 48) { throw 'Invalid removal canary size.' }
        $markers[$name]=[ordered]@{bytes=48;sha256=(Get-FileHash -LiteralPath $mark.FullName -ErrorAction Stop).Hash.ToLowerInvariant()}
    }
    return [ordered]@{items=$observed;marks=$markers}
}
