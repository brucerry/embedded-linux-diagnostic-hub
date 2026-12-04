param([Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Source,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedManifest,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedSetup,
      [Parameter(Mandatory)][ValidatePattern('^S-1-5-21-(?:[0-9]+-){3}[0-9]+$')][string]$AccountSid)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or -not [Environment]::UserInteractive) { throw 'Interactive Windows required.' }
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'TargetToken.cs')
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'observer.cs')
Add-Type -Path @((Join-Path $PSScriptRoot 'CallbackCapture.cs'), (Join-Path $PSScriptRoot 'NativeLogEvidence.cs'))
function Require-Standard([Diagnostics.Process]$Process,[string]$Exe) {
    $state = [HubHostedTargetToken]::Observe($Process)
    if ($state.pid -ne $Process.Id -or $state.image -ine $Exe -or $state.token.userSid -cne $AccountSid -or
        $state.token.isElevated -or $state.token.hasAdministratorsSid -or $state.token.elevationType -ne 1 -or
        $state.token.integrityRid -ne 8192) { throw 'Live process did not match owned standard token and image.' }
}
$self = Get-Process -Id $PID
Require-Standard $self ([IO.Path]::GetFullPath((Join-Path $PSHOME 'pwsh.exe')))
if ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $AccountSid) { throw 'Profile context differs from the selected account.' }
$env:USERPROFILE = [Environment]::GetFolderPath('UserProfile')
$env:LOCALAPPDATA = [Environment]::GetFolderPath('LocalApplicationData')
$env:APPDATA = [Environment]::GetFolderPath('ApplicationData')
foreach ($folder in @($env:USERPROFILE,$env:LOCALAPPDATA,$env:APPDATA)) {
    if (-not $folder -or -not (Test-Path -LiteralPath $folder -PathType Container)) { throw 'Loaded account profile unavailable.' }
}
$env:TEMP = Join-Path $env:LOCALAPPDATA 'Temp'
$env:TMP = $env:TEMP
[void][IO.Directory]::CreateDirectory($env:TEMP)
$env:RUNNER_TEMP = $env:TEMP
Set-Location -LiteralPath $PSScriptRoot
$file = Join-Path $PWD 'release/Diagnostic-Hub-Windows-x64-Setup.exe'
$infoPath = $file + '.info.json'
$metaItem = Get-Item -LiteralPath $infoPath
if ($metaItem.Length -le 0 -or $metaItem.Length -gt 2048 -or ($metaItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Descriptor bound failed.' }
$info = Get-Content -LiteralPath $infoPath -Raw | ConvertFrom-Json
if ($info.commit -cne $Source -or $info.version -cne '0.6.0' -or $info.asset -cne 'Diagnostic-Hub-Windows-x64-Setup.exe' -or $info.sha256 -cne $ExpectedSetup -or $info.payloadManifestSHA256 -cne $ExpectedManifest) { throw 'Incorrect Setup identity.' }
function Require-SetupIdentity([string]$Path) {
    $f = Get-Item -LiteralPath $Path
    if ($f.PSIsContainer -or ($f.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $f.Length -le 0 -or $f.Length -gt 268435456 -or $f.Length -ne $info.bytes -or (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() -cne $info.sha256) {
        throw 'Setup bytes did not match the checked descriptor.'
    }
}
Require-SetupIdentity $file
$root = Join-Path $env:RUNNER_TEMP ('hub-cancel-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root | Out-Null
if ((Get-Item -LiteralPath $root).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Runner scratch cannot be a reparse point.' }
$nativeLog = Join-Path $root 'native-chromium.log'
$setup = Join-Path $root 'Diagnostic-Hub-Windows-x64-Setup.exe'
Copy-Item -LiteralPath $file -Destination $setup
Require-SetupIdentity $setup
$desktop = [Environment]::GetFolderPath('DesktopDirectory')
$startMenu = [Environment]::GetFolderPath('Programs')
if (-not $desktop -or -not $startMenu -or -not $env:LOCALAPPDATA -or -not $env:APPDATA) { throw 'Current-user integration paths unavailable.' }
function Require-NoHubInstallation {
    foreach ($target in @((Join-Path $env:LOCALAPPDATA 'Programs/DiagnosticHub'), (Join-Path $env:APPDATA 'DiagnosticHub'), (Join-Path $env:APPDATA 'Diagnostic Hub'), (Join-Path $env:APPDATA 'embedded-linux-diagnostic-hub'), (Join-Path $startMenu 'Diagnostic Hub'))) {
        if (Test-Path -LiteralPath $target) { throw 'Hub state already exists or changed.' }
    }
    if (@(Get-ChildItem -LiteralPath $desktop -Force -File -Filter 'Diagnostic Hub*.lnk').Count -ne 0) { throw 'Hub desktop shortcut exists.' }
    $keys = Get-ChildItem -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue -ErrorVariable RegistryError
    if (@($keys | Where-Object { $_.PSChildName -like 'DiagnosticHub-*' }).Count -ne 0) { throw 'Hub uninstall registration exists.' }
    if (@($RegistryError | Where-Object { $_.CategoryInfo.Category -ne 'ObjectNotFound' }).Count -ne 0) { throw 'Cannot inspect current-user uninstall registrations.' }
}
Require-NoHubInstallation
$privateHome = Join-Path $env:USERPROFILE ('Hub-CI-owned-' + [guid]::NewGuid().ToString('N'))
if (Test-Path -LiteralPath $privateHome) { throw 'Install path already exists.' }
New-Item -ItemType Directory -Path $privateHome | Out-Null
if ((Get-Item -LiteralPath $privateHome).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Install target ancestor is aliased.' }
$install = Join-Path $privateHome 'App'
if ($install -cnotmatch '^[A-Za-z]:\\[A-Za-z0-9_.\\-]+$' -or (Test-Path -LiteralPath $install)) { throw 'Install path cannot be bound unambiguously.' }
$manifestPath = Join-Path $PWD 'release/win-unpacked/diagnostic-hub-setup-payload.json'
$psi = [Diagnostics.ProcessStartInfo]::new()
$psi.FileName = $setup
$psi.WorkingDirectory = $root
$psi.UseShellExecute = $false
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$psi.ArgumentList.Add('/NOLAUNCH')
$psi.ArgumentList.Add('/OBSERVEINSTALLROOT=' + $install)
$p = [Diagnostics.Process]::Start($psi)
if ($null -eq $p) { throw 'Setup process did not start.' }
try {
    $owned = $p.Id
    $start = $p.StartTime.ToFileTimeUtc()
    $handle = $p.SafeHandle
    if ($handle.IsInvalid -or $handle.IsClosed) { throw 'Setup process identity was not retained.' }
    Require-Standard $p $setup
    $stdout = [HubSetupCallbackCapture]::new($p.StandardOutput)
    $stderr = $p.StandardError.ReadToEndAsync()
    $phase = 'setup-start'
    $reviewHandle = [IntPtr]::Zero
    foreach ($phase in @('welcome','location','options','review','finish')) {
        $budget = if ($phase -ceq 'finish') { 95000 } elseif ($phase -ceq 'options') { 60000 } else { 50000 }
        $clock = [Diagnostics.Stopwatch]::StartNew()
        $menuResult = 0
        do {
            if ($p.HasExited) { throw ('Setup exited before stage: ' + $phase + '; exit=' + $p.ExitCode) }
            if ($p.StartTime.ToFileTimeUtc() -ne $start) { throw 'Setup process identity changed.' }
            if ($clock.ElapsedMilliseconds -ge $budget) {
                if ($phase -ceq 'options') {
                    $state = [HubHostedInstall]::OptionsObservation($owned)
                    $parentAdmin = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
                    if ($p.HasExited -or $p.StartTime.ToFileTimeUtc() -ne $start) { throw 'Setup process identity changed during options observation.' }
                    throw ('Setup stage unconfirmed: options; state=' + $state + '; menu-result=' + $menuResult + '; observer-admin-role=' + $parentAdmin)
                }
                throw ('Setup stage unconfirmed: ' + $phase)
            }
            $w = if ($phase -ceq 'finish') { $reviewHandle } else { [HubHostedInstall]::Find($owned) }
            if ($w -ne [IntPtr]::Zero -and $phase -ceq 'options' -and ($menuResult -eq 0) -and $clock.ElapsedMilliseconds -ge 1000) {
                # The callback verifies it is the visible Options page before any click.
                $menuResult = [HubHostedInstall]::MenuOff($w,$owned)
            }
            if ($phase -ceq 'finish') {
                if ([HubHostedInstall]::ReadyBoundFinish($reviewHandle,$owned,$install)) { break }
            } elseif ([HubHostedInstall]::Ready($w,$owned,$phase,$install)) { break }
            Start-Sleep -Milliseconds 150
        } while ($true)
        Require-Standard $p $setup
        if ($phase -ceq 'review' -and (Test-Path -LiteralPath $install)) { throw 'Install target appeared before consent.' }
        if ($phase -ceq 'finish' -and -not (Test-Path -LiteralPath (Join-Path $install '.diagnostic-hub-installation.json') -PathType Leaf)) { throw 'Finish shown without installation record.' }
        Write-Output ('owned-install-stage ' + $phase + ' confirmed after-ms=' + $clock.ElapsedMilliseconds)
        if ($phase -ceq 'finish') {
            if (-not [HubHostedInstall]::AdvanceBoundFinish($reviewHandle,$owned,$install)) { throw 'Setup action refused: finish' }
        } else {
            if (-not [HubHostedInstall]::Advance($w,$owned,$phase,$install)) { throw ('Setup action refused: ' + $phase) }
            if ($phase -ceq 'review') { $reviewHandle = $w }
        }
    }
    Write-Output 'HUB_SETUP_MILESTONE finish-action-posted'
    $phase = 'installer-exit'
    if (-not $p.WaitForExit(15000) -or $p.ExitCode -ne 0 -or -not $stdout.Completion.Wait(1500) -or -not $stderr.Wait(1500) -or $stderr.Result.Length -ne 0) { throw 'Installer exit or pipe check failed.' }
    $expected = @('DIAGNOSTIC_HUB_SETUP_REVIEW_LEAVE_V1','DIAGNOSTIC_HUB_SETUP_INSTALL_WORKER_OK_V1','DIAGNOSTIC_HUB_SETUP_FINISH_LEAVE_V1')
    $finalStdout = $stdout.FinalText()
    if ($finalStdout.Length -gt 1024 -or (($finalStdout.Trim() -split '\r?\n') -join '|') -cne ($expected -join '|')) { throw 'Exact expected bound callbacks were not observed in order.' }
    if ([HubHostedInstall]::Find($owned) -ne [IntPtr]::Zero) { throw 'Setup window did not retire.' }
    Require-SetupIdentity $setup
    Require-SetupIdentity $file
    Write-Output 'HUB_SETUP_MILESTONE installer-exit-and-callbacks-verified'
    $phase = 'installed-inventory'
    $manifestInfo = Get-Item -LiteralPath $manifestPath
    if ($manifestInfo.Length -gt 131072 -or (Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $ExpectedManifest) { throw 'Staged manifest changed.' }
    $m = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    if ($m.sourceCommit -cne $Source -or $m.layout -cne 'windows-nsis' -or $m.files.Count -ne 72) { throw 'Unexpected installed payload contract.' }
    $a = Get-Item -LiteralPath $install -Force
    if (-not $a.PSIsContainer -or ($a.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Installed root not ordinary.' }
    $releasePath = Join-Path $install '.diagnostic-hub-release.json'
    $recordPath = Join-Path $install '.diagnostic-hub-installation.json'
    foreach ($name in @($releasePath,$recordPath)) {
        $item = Get-Item -LiteralPath $name -Force
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -le 0 -or $item.Length -gt 131072) { throw 'Installed metadata is not bounded and ordinary.' }
    }
    $registration = Get-Content -LiteralPath $recordPath -Raw | ConvertFrom-Json
    $release = Get-Content -LiteralPath $releasePath -Raw | ConvertFrom-Json
    if ($registration.manifestSHA256 -cne (Get-FileHash -LiteralPath $releasePath -Algorithm SHA256).Hash.ToLowerInvariant() -or $registration.profile -cne 'dedicated' -or $release.sourceCommit -cne $Source -or $release.layout -cne 'windows-nsis' -or $release.files.Count -ne 74) { throw 'Installed metadata did not bind.' }
    $byPath = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($entry in $release.files) { $byPath.Add($entry.path,$entry) }
    foreach ($entry in $m.files) {
        if (-not $byPath.ContainsKey($entry.path) -or $byPath[$entry.path].bytes -ne $entry.bytes -or $byPath[$entry.path].sha256 -cne $entry.sha256) { throw 'Installed inventory differs from bundled payload.' }
    }
    if (-not $byPath.ContainsKey('Uninstall Diagnostic Hub.exe') -or -not $byPath.ContainsKey('diagnostic-hub-setup-payload.json') -or $byPath['diagnostic-hub-setup-payload.json'].sha256 -cne $ExpectedManifest) { throw 'Installed support payload not bound.' }
    foreach ($entry in $release.files) {
        $name = $entry.path
        if ($name -isnot [string] -or $name -notmatch '^[A-Za-z0-9_.+ ()/-]+$' -or $name -match '(?:^|/)\.{1,2}(?:/|$)' -or $name.StartsWith('/') -or $entry.sha256 -cnotmatch '^[a-f0-9]{64}$') { throw 'Unexpected manifest entry.' }
        $q = $install
        foreach ($component in ($name -split '/')) {
            $q = Join-Path $q $component
            if ((Get-Item -LiteralPath $q -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Installed entry is aliased.' }
        }
        $actual = Get-Item -LiteralPath $q -Force
        if ($actual.PSIsContainer -or $actual.Length -ne $entry.bytes -or (Get-FileHash -LiteralPath $q -Algorithm SHA256).Hash.ToLowerInvariant() -cne $entry.sha256) { throw 'Installed payload bytes differ.' }
    }
    $workers = @(Get-CimInstance Win32_Process -Filter "Name='Diagnostic Hub.exe'" -ErrorAction Stop)
    if ($workers.Count -ne 0) { throw 'Hub worker or app is still present before launch.' }
    if ((Test-Path -LiteralPath (Join-Path $startMenu 'Diagnostic Hub')) -or @(Get-ChildItem -LiteralPath $desktop -Force -File -Filter 'Diagnostic Hub*.lnk').Count -ne 0) { throw 'Unexpected shortcut.' }
    $appPath = Join-Path $install 'Diagnostic Hub.exe'
    if (-not $byPath.ContainsKey('Diagnostic Hub.exe')) { throw 'Installed app is not in the verified manifest.' }
    Write-Output 'HUB_SETUP_MILESTONE installed-files-verified'
    $observation = @{}
    $streamFingerprints = @{}
    foreach ($name in @('ELECTRON_ENABLE_LOGGING','ELECTRON_LOG_FILE')) {
        if (Test-Path "Env:$name") { throw 'Conflicting Electron logging environment.' }
    }
    foreach ($mode in @('baseline','native-file')) {
        $phase = 'app-launch-exit'
        $launch = [Diagnostics.ProcessStartInfo]::new()
        $launch.FileName = $appPath
        $launch.WorkingDirectory = $install
        $launch.UseShellExecute = $false
        $launch.RedirectStandardOutput = $true
        $launch.RedirectStandardError = $true
        $profile = Join-Path $root ("profile-" + $mode)
        if (Test-Path -LiteralPath $profile) { throw 'Diagnostic profile already exists.' }
        $launch.ArgumentList.Add('--user-data-dir=' + $profile)
        if ($mode -ceq 'native-file') {
            $launch.ArgumentList.Add('--enable-logging=file')
            $launch.ArgumentList.Add('--log-file=' + $nativeLog)
        }
        $app = [Diagnostics.Process]::Start($launch)
        if ($null -eq $app) { throw 'Installed app failed to start.' }
        Write-Output 'HUB_SETUP_MILESTONE app-process-started'
        try {
            $appOutput = [HubAppStreamPresence]::Read($app.StandardOutput)
            $stderrObservation = [HubStderrObservation]::new()
            $collector = [HubStderrFingerprints]::new()
            $appError = [HubStderrClassifier]::Classify($app.StandardError,$stderrObservation,$app.Id,$collector)
            $timer = [Diagnostics.Stopwatch]::StartNew()
            do {
                $app.Refresh()
                if ($app.HasExited -or $timer.ElapsedMilliseconds -gt 45000) { throw 'Installed app window verification timed out.' }
                if ($app.MainWindowHandle -ne [IntPtr]::Zero -and $app.MainWindowTitle -match 'Diagnostic Hub') { break }
                Start-Sleep -Milliseconds 200
            } while ($true)
            Require-Standard $app $appPath
            Write-Output 'HUB_SETUP_MILESTONE app-standard-window-verified'
            $nativeBefore = if ($mode -ceq 'native-file') { ,([HubNativeLogEvidence]::Snapshot($nativeLog)) } else { ,([byte[]]@()) }
            $stderrObservation.NoteCloseRequested()
            if (-not $app.CloseMainWindow() -or -not $app.WaitForExit(15000) -or $app.ExitCode -ne 0) { throw 'Normal installed app shutdown not confirmed.' }
            $timer.Restart()
            do {
                $matching = @(Get-CimInstance Win32_Process -Filter "Name='Diagnostic Hub.exe'" -ErrorAction Stop)
                if ($matching.Count -eq 0) { break }
                if ($timer.ElapsedMilliseconds -gt 10000) { throw 'Hub helper still present after normal exit.' }
                Start-Sleep -Milliseconds 200
            } while ($true)
            $phase = 'app-stream-drain'
            if (-not $appOutput.Wait(1500) -or -not $appError.Wait(1500)) { throw 'Installed app stream drain failed.' }
            $appOutputPresence = $appOutput.Result
            $appErrorCategory = $appError.Result
            $appErrorPresence = if ($appErrorCategory -cin @('empty','overflow')) { $appErrorCategory } else { 'present' }
            if ($appOutputPresence -ceq 'overflow' -or $appErrorPresence -ceq 'overflow') {
                throw 'Diagnostic child exceeded output bound.'
            }
            $nativeStatus = 'absent'
            if (Test-Path -LiteralPath $nativeLog) {
                $f = Get-Item -LiteralPath $nativeLog -Force
                if ($f.PSIsContainer -or ($f.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $f.Length -gt 1MB) {
                    throw 'Native log exceeded path or size boundary.'
                }
                $nativeStatus = if ($f.Length -gt 0) { 'present' } else { 'empty' }
            }
            $streamFingerprints[$mode] = $collector
            if ($mode -ceq 'native-file') {
                $evidence = [HubNativeLogEvidence]::After($nativeBefore, [HubNativeLogEvidence]::Snapshot($nativeLog))
                Write-Output ('HUB_NATIVE_SHUTDOWN state=' + $evidence.state + '; classified=' + $evidence.classified + '; unknown=' + $evidence.unknown)
                foreach ($key in @('baseline','native-file')) {
                    $collected = $streamFingerprints[$key]
                    Write-Output ('HUB_STDERR_JOIN mode=' + $key + '; classified=' + $collected.Known + '; unknown=' + $collected.Unknown + '; mixed=' + $collected.MixedTiming + '; match=' + $collected.MatchCount($evidence.entries))
                }
                foreach ($entry in @($evidence.entries | Select-Object -First 12)) {
                    Write-Output ('HUB_NATIVE_SITE level=' + $entry.level + '; site=' + $entry.file + ':' + $entry.line + '; fingerprint=' + $entry.fingerprint)
                }
            }
            if ($mode -ceq 'baseline' -and $nativeStatus -cne 'absent') { throw 'Baseline wrote to the experimental log path.' }
            $observation[$mode] = @{ stderr=$appErrorPresence; native=$nativeStatus }
            Write-Output ('HUB_SETUP_DIAGNOSTIC_STREAM mode=' + $mode + '; stderr=' + $appErrorPresence + '; native=' + $nativeStatus)
            Write-Output ('HUB_SETUP_APP_STDERR_CATEGORY ' + $appErrorCategory)
            Write-Output ('HUB_SETUP_APP_STDERR_TIMING ' + $stderrObservation.Timing())
            Write-Output ('HUB_SETUP_APP_STREAMS stdout=' + $appOutputPresence + '; stderr=' + $appErrorPresence)
        } finally {
            if (-not $app.HasExited) { $app.Kill($true); if (-not $app.WaitForExit(5000)) { throw 'Owned app did not retire.' } }
            $app.Dispose()
        }
    }
    Write-Output 'HUB_SETUP_MILESTONE app-and-helpers-retired'
    $phase = 'final-verification'
    Require-SetupIdentity $file
    Write-Output 'HUB_SETUP_MILESTONE final-setup-hash-verified'
    if ((Get-FileHash -LiteralPath $appPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $byPath['Diagnostic Hub.exe'].sha256) { throw 'Installed binary changed after launch.' }
    Write-Output 'HUB_SETUP_MILESTONE final-installed-app-hash-verified'
    $phase = 'app-stream-verification'
    # Experimental flags are intentionally never accepted as the release check.
    if ($observation.Count -ne 2) { throw 'Missing independent diagnostic mode evidence.' }
    $record = @{source=$Source; setupSHA256=$info.sha256; payloadManifestSHA256=$ExpectedManifest; setupExit=0; installObserved=$true; finishObserved=$true; payloadFiles=$m.files.Count; autoLaunch=$false; appLaunched=$true; installedAppSHA256=$byPath['Diagnostic Hub.exe'].sha256; setupStandard=$true; appStandard=$true; cleanAppExit=$true; releaseAcceptance=$false; diagnosticOnly=$true; streamModes=$observation}
    Write-Output ('HUB_STANDARD_SETUP_RESULT ' + ($record | ConvertTo-Json -Compress))
} catch {
    $failure = $_.Exception.Message
    $safePhase = if ($phase -cin @('welcome','location','options','review','finish','installer-exit','installed-inventory','app-launch-exit','app-stream-drain','final-verification','app-stream-verification')) { $phase } else { 'setup-start' }
    $reason = if ($failure -ceq "Setup stage unconfirmed: $safePhase") { 'stage-timeout' }
        elseif ($failure -cmatch "^Setup exited before stage: $safePhase; exit=-?[0-9]{1,10}$") { 'early-exit' }
        elseif ($failure -ceq 'Finish shown without installation record.') { 'finish-missing-record' }
        elseif ($failure -ceq "Setup action refused: $safePhase") { 'action-refused' }
        else { 'other' }
    Write-Output ('HUB_STANDARD_SETUP_FAILURE phase=' + $safePhase + '; reason=' + $reason)
    if ($safePhase -ceq 'finish' -and $reason -ceq 'stage-timeout') {
        $boundFlags = '000000000'
        $callbackFlags = $stdout.SnapshotFlags()
        $surface = 'process-not-observable'
        $record = 'unobserved'
        try {
            if (-not $p.HasExited -and $p.StartTime.ToFileTimeUtc() -eq $start) {
                $boundFlags = [HubHostedInstall]::BoundFinishFlags($reviewHandle,$owned,$install)
                $surface = [HubHostedInstall]::FinishObservation($owned, $install)
                $record = if (Test-Path -LiteralPath (Join-Path $install '.diagnostic-hub-installation.json') -PathType Leaf) { 'present' } else { 'absent' }
                if ($p.HasExited -or $p.StartTime.ToFileTimeUtc() -ne $start) { $surface = 'process-not-observable'; $record = 'unobserved' }
            }
        } catch { $surface = 'process-not-observable'; $record = 'unobserved' }
        Write-Output ('HUB_STANDARD_SETUP_BOUND flags=' + $boundFlags + '; callbacks=' + $callbackFlags)
        Write-Output ('HUB_STANDARD_SETUP_FINISH surface=' + $surface + '; install-record=' + $record)
    }
    throw
} finally {
    if (-not $p.HasExited) { $p.Kill($true); if (-not $p.WaitForExit(5000)) { throw 'Owned Setup did not retire.' } }
    $p.Dispose()
    if (Test-Path -LiteralPath $nativeLog -PathType Leaf) { Remove-Item -LiteralPath $nativeLog -Force }
}
