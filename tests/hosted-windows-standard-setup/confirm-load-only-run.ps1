$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or $env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
    $env:RUNNER_ARCH -cne 'X64' -or -not [Environment]::UserInteractive) { throw 'Require disposable interactive GitHub-hosted Windows x64.' }
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'TargetToken.cs')
$accountName = 'hubs' + [Guid]::NewGuid().ToString('N').Substring(0,12)
$password = [Security.SecureString]::new()
$random = [Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
foreach ($c in ('Aa5!' + [Convert]::ToBase64String($random)).ToCharArray()) { $password.AppendChar($c) }
[Array]::Clear($random,0,$random.Length)
$password.MakeReadOnly()
$account = $null
$owned = $null
$root = $null
$rootCreated = $false
$record = $null
$stage = 'account-create'
try {
    $account = New-LocalUser -Name $accountName -Password $password -Description 'Disposable Hub standard-user installer test' -AccountExpires ((Get-Date).AddMinutes(15))
    if ($null -eq $account -or $account.Name -cne $accountName -or -not $account.SID) { throw 'Owned disposable account not confirmed.' }
    $accountSid = $account.SID.Value
    $stage = 'private-staging'
    $root = Join-Path $env:ProgramData ('HubCI-' + [Guid]::NewGuid().ToString('N'))
    if (Test-Path -LiteralPath $root) { throw 'Private staging slot exists.' }
    $rootItem = New-Item -Type Directory -Path $root
    $rootCreated = $true
    if ($rootItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Private staging root is aliased.' }
    $acl = Get-Acl -LiteralPath $root
    $acl.SetAccessRuleProtection($true,$false)
    $observerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    foreach ($principal in @($observerSid,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'),$account.SID)) {
        $rights = if ($principal -eq $account.SID) { 'ReadAndExecute' } else { 'FullControl' }
        $rule = [Security.AccessControl.FileSystemAccessRule]::new($principal,$rights,'ContainerInherit,ObjectInherit','None','Allow')
        $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $root -AclObject $acl
    foreach ($file in @('TargetToken.cs','ConfirmOpen.cs','ConfirmProbe.cs','ConfirmRelocation.cs','DebugImage.cs','ConfirmCaption.cs','ConfirmText.cs','ConfirmBounded.cs','confirm-load-only-core.ps1','confirm-load-only-child.ps1')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $root $file)
    }
    $scratch=New-Item -ItemType Directory -Path (Join-Path $root 'owned-output')
    $scratchAcl=Get-Acl -LiteralPath $scratch.FullName
    $scratchAcl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($account.SID,'Modify','ContainerInherit,ObjectInherit','None','Allow'))
    Set-Acl -LiteralPath $scratch.FullName -AclObject $scratchAcl
    $stage = 'credentialed-launch'
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = [IO.Path]::GetFullPath((Join-Path $PSHOME 'pwsh.exe'))
    $start.WorkingDirectory = $root
    $start.UseShellExecute = $false
    $start.UserName = $accountName
    $start.Domain = $env:COMPUTERNAME
    $start.Password = $password
    $start.LoadUserProfile = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    foreach ($arg in @('-NoLogo','-NoProfile','-NonInteractive','-STA','-File',(Join-Path $root 'confirm-load-only-child.ps1'),'-OwnedTemp',$scratch.FullName)) { $start.ArgumentList.Add($arg) }
    $bound = $start.FileName.Length + 2
    foreach ($arg in $start.ArgumentList) { $bound += $arg.Length + 3 }
    if ($bound -gt 900 -or $root -cnotmatch '^[A-Za-z]:\\[A-Za-z0-9_.\\-]+$') { throw 'Bounded credentialed launch refused.' }
    $owned = [Diagnostics.Process]::Start($start)
    if ($null -eq $owned -or $owned.SafeHandle.IsInvalid -or $owned.SafeHandle.IsClosed) { throw 'Owned test process unavailable.' }
    $out = $owned.StandardOutput.ReadToEndAsync()
    $err = $owned.StandardError.ReadToEndAsync()
    $stage = 'controller-token'
    $state = [HubHostedTargetToken]::Observe($owned)
    if ($state.pid -ne $owned.Id -or $state.image -ine $start.FileName -or $state.token.userSid -cne $accountSid -or
        $state.token.isElevated -or $state.token.hasAdministratorsSid -or $state.token.elevationType -ne 1 -or
        $state.token.integrityRid -ne 8192) { throw 'Controller process is not the selected standard account.' }
    if(-not $owned.WaitForExit(55000) -or -not $out.Wait(2000) -or -not $err.Wait(2000)){throw 'Bounded helper trial timed out.'}
    if($out.Result.Length -gt 4096 -or $err.Result.Length -gt 8192){throw 'Helper trial output exceeded bounds.'}
    $rows=@($out.Result -split '\r?\n' | Where-Object {$_ -cmatch '^HUB_CONFIRM_LOAD_ONLY (pass|phase=(entry|framework|uia-discovery|uia-load|reference-location|reference-census|emit|load-emitted|resolve-types); code=(CS[0-9]{4}|[A-Za-z]{1,40}))$'})
    if($rows.Count -ne 1){throw 'Missing bounded helper phase.'}
    Write-Output ('::notice title=Windows standard account helper only::'+$rows[0])
    if($owned.ExitCode -ne 0 -or $rows[0] -cne 'HUB_CONFIRM_LOAD_ONLY pass'){throw 'Standard account helper blocked.'}
} finally {
    try {
        if ($null -ne $owned) {
            if (-not $owned.HasExited) { $owned.Kill($true); if (-not $owned.WaitForExit(5000)) { throw 'Owned controller did not retire.' } }
            $owned.Dispose()
        }
    } finally {
        $password.Dispose()
        if ($null -ne $account) {
            Remove-LocalUser -SID $account.SID -ErrorAction Stop
            if (Get-LocalUser | Where-Object { $_.SID.Value -ceq $accountSid }) { throw 'Owned test account still present.' }
        }
        if ($rootCreated -and (Test-Path -LiteralPath $root)) { Remove-Item -LiteralPath $root -Recurse -Force }
    }
}
