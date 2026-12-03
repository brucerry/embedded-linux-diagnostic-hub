$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or $env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
    $env:RUNNER_ARCH -cne 'X64' -or -not [Environment]::UserInteractive) {
    throw 'Require a disposable interactive GitHub-hosted Windows x64 runner.'
}
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'TargetToken.cs') -ErrorAction Stop
$accountName = 'hubs' + [Guid]::NewGuid().ToString('N').Substring(0,12)
$title = 'Hub CI standard desktop ' + [Guid]::NewGuid().ToString('N')
[Security.SecureString]$password = [Security.SecureString]::new()
$random = [Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
foreach ($c in ('Aa5!' + [Convert]::ToBase64String($random)).ToCharArray()) { $password.AppendChar($c) }
[Array]::Clear($random,0,$random.Length)
$password.MakeReadOnly()
$account = $null
$owned = $null
$accepted = $false
$stage = 'account-create'
try {
    $stage = 'account-create'
    $account = New-LocalUser -Name $accountName -Password $password -Description 'Disposable Hub CI desktop readiness probe' -AccountExpires ((Get-Date).AddMinutes(15))
    if ($null -eq $account -or $account.Name -cne $accountName -or -not $account.SID) { throw 'Owned account not confirmed.' }
    $accountSid = $account.Sid.Value
    $child = @'
$ErrorActionPreference = 'Stop'
if (-not [Environment]::UserInteractive -or $env:USERNAME -cne '__USER__' -or
    -not [IO.Directory]::Exists([Environment]::GetFolderPath('LocalApplicationData'))) { exit 71 }
Add-Type -AssemblyName System.Windows.Forms
$form = [Windows.Forms.Form]::new()
$form.Text = '__TITLE__'
$form.Width = 360
$form.Height = 130
$timer = [Windows.Forms.Timer]::new()
$timer.Interval = 30000
$timer.Add_Tick({ $timer.Stop(); $form.Close() })
try { $timer.Start(); [void]$form.ShowDialog() }
finally { $timer.Dispose(); $form.Dispose() }
'@
    $child = $child.Replace('__USER__',$accountName).Replace('__TITLE__',$title)
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($child))
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = [IO.Path]::GetFullPath((Join-Path $env:WINDIR "System32\WindowsPowerShell\v1.0\powershell.exe"))
    $start.WorkingDirectory = Join-Path $env:WINDIR 'System32'
    $start.UseShellExecute = $false
    $start.UserName = $accountName
    $start.Domain = $env:COMPUTERNAME
    $start.Password = $password
    $start.LoadUserProfile = $true
    foreach ($arg in @('-NoLogo','-NoProfile','-NonInteractive','-STA','-EncodedCommand',$encoded)) { $start.ArgumentList.Add($arg) }
    $stage = 'credentialed-launch'
    $owned = [Diagnostics.Process]::Start($start)
    if ($null -eq $owned) { throw 'Owned probe process did not start.' }
    if ($owned.SafeHandle.IsInvalid -or $owned.SafeHandle.IsClosed) { throw 'Owned process handle unavailable.' }
    $stage = 'owned-window'
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        $owned.Refresh()
        if ($owned.HasExited) { throw ('Owned test application exited before window: ' + $owned.ExitCode) }
        if ($timer.ElapsedMilliseconds -gt 18000) { throw 'Standard-account desktop did not expose the owned test window.' }
        if ($owned.MainWindowHandle -ne [IntPtr]::Zero -and $owned.MainWindowTitle -ceq $title) { break }
        Start-Sleep -Milliseconds 100
    } while ($true)
    $stage = 'target-token'
    $state = [HubHostedTargetToken]::Observe($owned)
    if ($state.pid -ne $owned.Id -or $state.image -ine $start.FileName -or $state.token.userSid -cne $accountSid -or
        $state.token.isElevated -or $state.token.hasAdministratorsSid -or $state.token.elevationType -ne 1 -or
        $state.token.integrityRid -ne 8192) { throw 'Actual window process is not the selected standard user.' }
    $stage = 'window-exit'
    if ($owned.MainWindowTitle -cne $title -or -not $owned.CloseMainWindow() -or -not $owned.WaitForExit(5000) -or
        $owned.ExitCode -ne 0) { throw 'Bound normal window exit not observed.' }
    $accepted = $true
} catch {
    $errorType = $_.Exception.GetType().Name
    $nativeCode = if ($_.Exception -is [ComponentModel.Win32Exception]) { $_.Exception.NativeErrorCode } else { 0 }
    # Stage labels are literals; no exception messages, credentials, paths, or user SID are emitted.
    Write-Output ('::error title=Hub hosted readiness::stage=' + $stage + '; errorType=' + $errorType + '; nativeCode=' + $nativeCode)
    throw
} finally {
    try {
        if ($null -ne $owned) {
            if (-not $owned.HasExited) {
                $owned.Kill()
                if (-not $owned.WaitForExit(5000)) { throw 'Owned readiness process did not retire.' }
            }
            $owned.Dispose()
        }
    } finally {
        $password.Dispose()
        if ($null -ne $account) {
            Remove-LocalUser -SID $account.SID -ErrorAction Stop
            if (Get-LocalUser | Where-Object { $_.SID.Value -ceq $accountSid }) { throw 'Owned readiness account still present.' }
        }
    }
}
if (-not $accepted) { throw 'Readiness proof incomplete.' }
$result = @{profileLoaded=$true; ownedWindowObserved=$true; actualProcessStandard=$true; cleanExit=$true; ownedAccountRemoved=$true; installerExecuted=$false; releaseAcceptance=$false}
Write-Output ('::notice title=Disposable standard-account desktop readiness::' + ($result | ConvertTo-Json -Compress))
