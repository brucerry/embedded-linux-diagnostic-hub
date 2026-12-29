param(
    [Parameter(Mandatory)][ValidatePattern('^S-1-5-21-[0-9-]+$')][string]$ExpectedSid,
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$')][string]$InstallId,
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$')][string]$UnrelatedId,
    [Parameter(Mandatory)][ValidateSet('prepare','verify')][string]$Mode
)
$ErrorActionPreference='Stop'
if ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $ExpectedSid -or
    $InstallId -ceq $UnrelatedId -or -not [Environment]::Is64BitProcess) { throw 'Wrong HKCU witness scope.' }
$parent='Software\Microsoft\Windows\CurrentVersion\Uninstall\DiagnosticHub-'
$hive=[Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::CurrentUser,[Microsoft.Win32.RegistryView]::Registry64)
try {
    $owned=$hive.OpenSubKey($parent+$InstallId,$false)
    if ($Mode -ceq 'prepare') {
        if ($null -eq $owned) { throw 'Missing owned uninstall registration.' }
        $owned.Dispose()
        $prior=$hive.OpenSubKey($parent+$UnrelatedId,$false)
        if ($null -ne $prior) { $prior.Dispose(); throw 'Unrelated witness unexpectedly exists.' }
        $sentinel=$hive.CreateSubKey($parent+$UnrelatedId)
        try { $sentinel.SetValue('FixtureOnly',$UnrelatedId,[Microsoft.Win32.RegistryValueKind]::String) }
        finally { $sentinel.Dispose() }
    } else {
        if ($null -ne $owned) { $owned.Dispose(); throw 'Owned uninstall registration still exists.' }
        $sentinel=$hive.OpenSubKey($parent+$UnrelatedId,$false)
        if ($null -eq $sentinel) { throw 'Unrelated witness was removed.' }
        try {
            if ($sentinel.GetValueNames().Count -ne 1 -or
                $sentinel.GetValueKind('FixtureOnly') -ne [Microsoft.Win32.RegistryValueKind]::String -or
                $sentinel.GetValue('FixtureOnly') -cne $UnrelatedId) { throw 'Unrelated witness changed.' }
        } finally { $sentinel.Dispose() }
        $hive.DeleteSubKey($parent+$UnrelatedId,$true)
    }
    Write-Output $Mode
} finally { $hive.Dispose() }
