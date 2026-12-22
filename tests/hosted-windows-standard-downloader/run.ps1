# Isolated CI fixture only. No real HTTP or executable launch by the downloader.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or
    $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or
    $env:RUNNER_ARCH -cne 'X64' -or $env:GITHUB_RUN_ATTEMPT -cne '1' -or
    -not [Environment]::UserInteractive) { throw 'Require disposable interactive GitHub-hosted Windows x64.' }
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'TargetToken.cs')
$accountName = 'hubd' + [Guid]::NewGuid().ToString('N').Substring(0,12)
$password = [Security.SecureString]::new()
$random = [Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
foreach ($c in ('Aa5!' + [Convert]::ToBase64String($random)).ToCharArray()) { $password.AppendChar($c) }
[Array]::Clear($random,0,$random.Length)
$password.MakeReadOnly()
$account = $null
$root = $null
$rootCreated = $false
$owned = $null
$stage = 'account-create'
try {
    $account = New-LocalUser -Name $accountName -Password $password -Description 'Disposable Hub downloader mock test' -AccountExpires ((Get-Date).AddMinutes(15))
    if ($null -eq $account -or $account.Name -cne $accountName -or -not $account.SID) { throw 'Disposable account identity absent.' }
    $sid = $account.SID.Value
    $stage = 'private-staging'
    $root = Join-Path $env:ProgramData ('HubDownloaderCI-' + [Guid]::NewGuid().ToString('N'))
    if (Test-Path -LiteralPath $root) { throw 'Scratch root exists.' }
    $rootItem = New-Item -Type Directory -Path $root
    $rootCreated = $true
    if ($rootItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Scratch root aliased.' }
    $acl = Get-Acl -LiteralPath $root
    $acl.SetAccessRuleProtection($true,$false)
    $observer = [Security.Principal.WindowsIdentity]::GetCurrent().User
    foreach ($principal in @($observer,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'),$account.SID)) {
        $rights = if ($principal -eq $account.SID) { 'ReadAndExecute' } else { 'FullControl' }
        $rule = [Security.AccessControl.FileSystemAccessRule]::new($principal,$rights,'ContainerInherit,ObjectInherit','None','Allow')
        $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $root -AclObject $acl
    [void][IO.Directory]::CreateDirectory((Join-Path $root 'tests'))
    [void][IO.Directory]::CreateDirectory((Join-Path $root 'public'))
    $sources = [ordered]@{
        'check.ps1' = (Join-Path $PSScriptRoot 'check.ps1')
        'tests/windows-downloader.ps1' = (Join-Path $PWD 'tests/windows-downloader.ps1')
        'public/download-run.ps1' = (Join-Path $PWD 'public/download-run.ps1')
    }
    foreach ($relative in $sources.Keys) {
        $source = Get-Item -LiteralPath $sources[$relative]
        if ($source.Attributes -band [IO.FileAttributes]::ReparsePoint -or $source.Length -gt 262144) { throw 'Fixture source unsafe.' }
        $dest = Join-Path $root $relative
        Copy-Item -LiteralPath $source.FullName -Destination $dest
        if ((Get-FileHash -LiteralPath $source.FullName).Hash -cne (Get-FileHash -LiteralPath $dest).Hash) { throw 'Fixture copy differed.' }
    }
    foreach ($noninteractive in @($false,$true)) {
        $stage = if ($noninteractive) { 'noninteractive-refusal' } else { 'standard-user-fixture' }
        $start = [Diagnostics.ProcessStartInfo]::new()
        $start.FileName = [IO.Path]::GetFullPath((Join-Path $env:WINDIR 'System32/WindowsPowerShell/v1.0/powershell.exe'))
        $start.WorkingDirectory = $root
        $start.UseShellExecute = $false
        $start.UserName = $accountName
        $start.Domain = $env:COMPUTERNAME
        $start.Password = $password
        $start.LoadUserProfile = $true
        $start.RedirectStandardOutput = $true
        $start.RedirectStandardError = $true
        foreach ($arg in @('-NoLogo','-NoProfile')) { $start.ArgumentList.Add($arg) }
        if ($noninteractive) { $start.ArgumentList.Add('-NonInteractive') }
        foreach ($arg in @('-File',(Join-Path $root 'check.ps1'),'-ExpectedSid',$sid)) { $start.ArgumentList.Add($arg) }
        if ($noninteractive) { $start.ArgumentList.Add('-NoninteractiveProbe') }
        $owned = [Diagnostics.Process]::Start($start)
        if ($null -eq $owned -or $owned.SafeHandle.IsInvalid -or $owned.SafeHandle.IsClosed) { throw 'Owned child unavailable.' }
        $out = $owned.StandardOutput.ReadToEndAsync()
        $err = $owned.StandardError.ReadToEndAsync()
        $state = [HubHostedTargetToken]::Observe($owned)
        if ($state.pid -ne $owned.Id -or $state.image -ine $start.FileName -or $state.token.userSid -cne $sid -or
            $state.token.isElevated -or $state.token.hasAdministratorsSid -or $state.token.elevationType -ne 1 -or
            $state.token.integrityRid -ne 8192) { throw 'Child is not selected standard account.' }
        if (-not $owned.WaitForExit(90000) -or -not $out.Wait(3000) -or -not $err.Wait(3000)) { throw 'Child exceeded time bound.' }
        if ($out.Result.Length -gt 16384 -or $err.Result.Length -gt 16384) { throw 'Child output exceeded bound.' }
        foreach ($line in ($out.Result -split '\r?\n')) {
            if ($line -cmatch '^HUB_DOWNLOADER_[A-Z_]+$' -or $line -cmatch '^HUB_DOWNLOADER_FIXTURE_CASE_FAILURE name=[A-Za-z0-9-]{1,48} kind=(owner|approval|other)$') { Write-Output $line }
        }
        if ($owned.ExitCode -ne 0 -or $err.Result.Length -ne 0 -or
            $out.Result -notmatch 'HUB_DOWNLOADER_STANDARD_USER_TEMP_OWNER_VERIFIED') { throw 'Child test failed.' }
        $expected = if ($noninteractive) { 'Noninteractive full-helper refusal passed before network or launch.' } else { 'Windows full helper mocked qualification passed: 28 cases, no network or executable interaction.' }
        if (-not ($out.Result -split '\r?\n' | Where-Object { $_ -ceq $expected })) { throw 'Expected fixture result not observed.' }
        Write-Output $expected
        $owned.Dispose(); $owned = $null
    }
} catch {
    Write-Output ('HUB_STANDARD_DOWNLOADER_FAILURE stage=' + $stage)
    throw 'Hosted standard-user downloader verification failed.'
} finally {
    if ($null -ne $owned) {
        if (-not $owned.HasExited) { $owned.Kill(); if (-not $owned.WaitForExit(5000)) { throw 'Owned child did not retire.' } }
        $owned.Dispose()
    }
    if ($null -ne $account) {
        Remove-LocalUser -SID $account.SID -ErrorAction Stop
        if (Get-LocalUser | Where-Object { $_.SID.Value -ceq $sid }) { throw 'Owned scratch account still present.' }
    }
    if ($rootCreated) {
        $item=Get-Item -LiteralPath $root
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint -or $item.Name -cnotmatch '^HubDownloaderCI-[a-f0-9]{32}$') { throw 'Scratch root changed.' }
        $entries=@(Get-ChildItem -LiteralPath $root -Force -Recurse)
        if ($entries.Count -ne 5 -or @($entries | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }).Count -ne 0) { throw 'Scratch tree changed.' }
        foreach($relative in $sources.Keys) {
            $dest=Join-Path $root $relative
            if ((Get-FileHash -LiteralPath $sources[$relative]).Hash -cne (Get-FileHash -LiteralPath $dest).Hash) { throw 'Scratch file changed.' }
            [IO.File]::Delete($dest)
        }
        [IO.Directory]::Delete((Join-Path $root 'tests'),$false)
        [IO.Directory]::Delete((Join-Path $root 'public'),$false)
        [IO.Directory]::Delete($root,$false)
    }
    $password.Dispose()
}
Write-Output 'HUB_STANDARD_DOWNLOADER_COMPLETE'
