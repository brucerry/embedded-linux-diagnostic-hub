param(
    [Parameter(Mandatory)][ValidatePattern('^S-1-5-21-[0-9-]+$')][string]$ExpectedSid,
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9-]{36}$')][string]$InstallId,
    [Parameter(Mandatory)][string]$Menu
)
$ErrorActionPreference='Stop'
if ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $ExpectedSid) { throw 'Wrong HKCU owner' }
$entry=Get-Item -LiteralPath $Menu -Force
if ($entry.PSIsContainer -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected menu entry' }
$lnk=(New-Object -ComObject WScript.Shell).CreateShortcut($entry.FullName)
$key='Software\Microsoft\Windows\CurrentVersion\Uninstall\DiagnosticHub-'+$InstallId
$sub=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($key,$false)
if ($null -eq $sub) { throw 'Missing owned registration' }
try {
    $values=[ordered]@{}
    foreach ($name in $sub.GetValueNames()) {
        if ($sub.GetValueKind($name) -ne [Microsoft.Win32.RegistryValueKind]::String) { throw 'Wrong value type' }
        $values[$name]=$sub.GetValue($name,$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    }
    @{key=$key;values=$values;shortcut=@{target=$lnk.TargetPath;cwd=$lnk.WorkingDirectory}} | ConvertTo-Json -Compress -Depth 4
} finally { $sub.Dispose() }
