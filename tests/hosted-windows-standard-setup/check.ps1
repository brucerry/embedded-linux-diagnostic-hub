param([Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Source,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedManifest,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedSetup,
      [Parameter(Mandatory)][ValidatePattern('^S-1-5-21-(?:[0-9]+-){3}[0-9]+$')][string]$AccountSid,[ValidatePattern('^[a-f0-9]{64}$')][string]$HostedScopeDigest,[switch]$ObserveConfirm)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or -not [Environment]::UserInteractive) { throw 'Interactive Windows required.' }
if($ObserveConfirm) {
    Write-Output 'HUB_SETUP_MILESTONE owned-confirm-loading'
    try { . (Join-Path $PSScriptRoot 'confirm-load.ps1') }
    catch {
        $category = if ($_.Exception.Message -cmatch '\bCS[0-9]{4}\b') { $Matches[0] } else { 'load-refused' }
        Write-Output ('HUB_CONFIRM_FAILURE phase=compile; reason=' + $category)
        throw 'Confirm helper compilation unsuccessful.'
    }
    Write-Output 'HUB_SETUP_MILESTONE owned-confirm-compiled'
} else { Add-Type -LiteralPath (Join-Path $PSScriptRoot 'TargetToken.cs') }
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'observer.cs')
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'CallbackCapture.cs')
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
    $installedRegistrationDigest=(Get-FileHash -LiteralPath $recordPath -Algorithm SHA256).Hash.ToLowerInvariant()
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
    $phase = 'app-launch-exit'
    $launch = [Diagnostics.ProcessStartInfo]::new()
    $launch.FileName = $appPath
    $launch.WorkingDirectory = $install
    $launch.UseShellExecute = $false
    $app = [Diagnostics.Process]::Start($launch)
    if ($null -eq $app) { throw 'Installed app failed to start.' }
    Write-Output 'HUB_SETUP_MILESTONE app-process-started'
    try {
        $timer = [Diagnostics.Stopwatch]::StartNew()
        do {
            $app.Refresh()
            if ($app.HasExited -or $timer.ElapsedMilliseconds -gt 45000) { throw 'Installed app window verification timed out.' }
            if ($app.MainWindowHandle -ne [IntPtr]::Zero -and $app.MainWindowTitle -match 'Diagnostic Hub') { break }
            Start-Sleep -Milliseconds 200
        } while ($true)
        Require-Standard $app $appPath
        Write-Output 'HUB_SETUP_MILESTONE app-standard-window-verified'
        if (-not $app.CloseMainWindow() -or -not $app.WaitForExit(15000) -or $app.ExitCode -ne 0) { throw 'Normal installed app shutdown not confirmed.' }
        $timer.Restart()
        do {
            $matching = @(Get-CimInstance Win32_Process -Filter "Name='Diagnostic Hub.exe'" -ErrorAction Stop)
            if ($matching.Count -eq 0) { break }
            if ($timer.ElapsedMilliseconds -gt 10000) { throw 'Hub helper still present after normal exit.' }
            Start-Sleep -Milliseconds 200
        } while ($true)
    } finally {
        if (-not $app.HasExited) { $app.Kill($true); if (-not $app.WaitForExit(5000)) { throw 'Owned app did not retire.' } }
        $app.Dispose()
    }
    Write-Output 'HUB_SETUP_MILESTONE app-and-helpers-retired'
    Require-SetupIdentity $file
    if ((Get-FileHash -LiteralPath $appPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $byPath['Diagnostic Hub.exe'].sha256) { throw 'Installed binary changed after launch.' }

# Read-only diagnostic; the registered command is data, not a command to execute.
$phase = 'remove-admission'
if ($registration.installationId -isnot [string] -or $registration.installationId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$') { throw 'Invalid installed owner identity.' }
$uninstallerName = 'Uninstall Diagnostic Hub.exe'
$uninstallerPath = Join-Path $install $uninstallerName
$ownedUninstaller = $byPath[$uninstallerName]
$unBefore = Get-Item -LiteralPath $uninstallerPath -Force
if ($unBefore.PSIsContainer -or ($unBefore.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $unBefore.Length -ne $ownedUninstaller.bytes -or $unBefore.Length -le 0 -or $unBefore.Length -gt 268435456) { throw 'Owned removal executable is not the selected ordinary file.' }
$unDigest = (Get-FileHash -LiteralPath $uninstallerPath -Algorithm SHA256).Hash.ToLowerInvariant()
$regPath = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\DiagnosticHub-' + $registration.installationId
$regKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($regPath, $false)
if ($null -eq $regKey) { throw 'Owned current-user removal registration absent.' }
try {
    $expectedString = '"' + $uninstallerPath + '" /ROOT="' + $install + '"'
    $expectations = [ordered]@{ DisplayName=('Diagnostic Hub 0.6.0 (' + $registration.installationId.Substring(0,8) + ')');
        DisplayVersion='0.6.0'; Publisher='Diagnostic Hub contributors'; InstallLocation=$install; DisplayIcon=$appPath;
        UninstallString=$expectedString; NoModify='1'; NoRepair='1' }
    foreach ($item in $expectations.GetEnumerator()) {
        if ($regKey.GetValueKind($item.Key) -ne [Microsoft.Win32.RegistryValueKind]::String -or $regKey.GetValue($item.Key,$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) -cne $item.Value) { throw 'Installed removal registration differs from reviewed owner or command.' }
    }
} finally { $regKey.Dispose() }
$unAfter = Get-Item -LiteralPath $uninstallerPath -Force
if ($unBefore.Length -ne $unAfter.Length -or $unBefore.LastWriteTimeUtc -ne $unAfter.LastWriteTimeUtc -or ($unAfter.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $unDigest -cne $ownedUninstaller.sha256 -or (Get-FileHash -LiteralPath $uninstallerPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $unDigest) { throw 'Owned removal executable changed during observation.' }
    if ($ObserveConfirm) {
        . (Join-Path $PSScriptRoot 'confirm-state.ps1')
        $profile = Join-Path $env:APPDATA ('DiagnosticHub/profiles/' + $registration.installationId)
        $control = Join-Path $privateHome 'ConfirmControl'
        if (Test-Path -LiteralPath $control) { throw 'Owned control already exists.' }
        [void](New-Item -Path $control -ItemType Directory)
        [IO.File]::WriteAllText((Join-Path $control 'outside-control.txt'),'Hub Confirm external fixture.')
        $expectedInstall = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase)
        foreach ($entry in $release.files) {
            $expectedInstall.Add($entry.path,[pscustomobject]@{bytes=$entry.bytes;sha256=$entry.sha256})
        }
        foreach ($metadata in @('.diagnostic-hub-release.json','.diagnostic-hub-installation.json')) {
            $mp = Join-Path $install $metadata
            $mi = Get-Item -LiteralPath $mp -Force
            if ($mi -isnot [IO.FileInfo] -or ($mi.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $mi.Length -le 0 -or $mi.Length -gt 131072) { throw 'Installed metadata is not bounded and ordinary.' }
            $md=(Get-FileHash -LiteralPath $mp -Algorithm SHA256).Hash.ToLowerInvariant()
            $verifiedDigest=if($metadata -ceq '.diagnostic-hub-release.json'){$registration.manifestSHA256}else{$installedRegistrationDigest}
            if($md -cne $verifiedDigest){throw 'Installed metadata changed after verified launch.'}
            $expectedInstall.Add($metadata,[pscustomobject]@{bytes=$mi.Length;sha256=$md})
        }
        $expectedInstall.Add('.diagnostic-hub-ownership.json',(Get-ConfirmOwnerEvidence (Join-Path $install '.diagnostic-hub-ownership.json') $install $registration.installationId $regPath $expectations))
        $installSnapshotBytes = Get-ConfirmInstallBudget $expectedInstall
        Write-Output ('HUB_CONFIRM_INSTALL_BOUND bytes=' + $installSnapshotBytes + '; files=' + $expectedInstall.Count)
        $confirmState = @{Install=$install;Profile=$profile;RegPath=$regPath;Menu=(Join-Path $startMenu 'Diagnostic Hub');Desktop=$desktop;Control=$control;ExpectedRegistry=$expectations;ExpectedInstallFiles=$expectedInstall}
        Write-Output 'HUB_SETUP_MILESTONE owned-confirm-snapshot-started'
        $beforeConfirm = Get-ConfirmState @confirmState
        Write-Output 'HUB_SETUP_MILESTONE owned-confirm-snapshot-taken'
        try { Assert-HostedConfirmScope (Join-Path $PSScriptRoot 'hosted-confirm-scope.txt') $HostedScopeDigest $Source $AccountSid }
        catch { Write-Output 'HUB_CONFIRM_FAILURE phase=observe; reason=hosted-scope-refused'; throw }
        $probeDirectory = Join-Path $env:TEMP ('hub-confirm-' + [Guid]::NewGuid().ToString('N'))
        if (Test-Path -LiteralPath $probeDirectory) { throw 'Confirm scratch already exists.' }
        [void][IO.Directory]::CreateDirectory($probeDirectory)
        $priorTemp = $env:TEMP
        $priorTmp = $env:TMP
        $observedConfirm = $false
        try {
            $env:TEMP = $probeDirectory
            $env:TMP = $probeDirectory
            $env:HUB_HOSTED_CONFIRM_MODE = 'owned-standard-no-click-v1'
            $ownedWorker = $byPath['Diagnostic Hub.exe']
            Write-Output 'HUB_SETUP_MILESTONE owned-confirm-before-start'
            try {
                $observedConfirm = [HubOwnedConfirmOpen]::Run($install,$probeDirectory,$AccountSid,$ownedUninstaller.bytes,$unDigest,$ownedWorker.bytes,$ownedWorker.sha256)
            } catch {
                $kind='unclassified'
                $errorObject=$_.Exception
                for($depth=0; $null -ne $errorObject -and $depth -lt 5; $depth++){
                    if($errorObject.Message -cmatch '^(owned-no-click-scope|interactive-session|create-owned-job|launch-installed-uninstaller|assign-owned-job|resume-owned-launcher|event-budget|wait-owned-events|owned-confirm-text|owned-event-job-session|owned-live-process|owned-creation|owned-standard-event-token|mapped-installed-uninstaller|owned-parent-link|mapped-owned-relocation|retain-relocated-process|probe-extra-worker-system-powershell|probe-extra-worker-wow-powershell|probe-extra-worker-same-image|probe-extra-same-role-crashpad|probe-extra-same-role-gpu|probe-extra-same-role-utility|probe-extra-same-role-utility-sandbox-disabled|probe-extra-same-role-utility-network-both-disabled|probe-extra-same-role-utility-network-global-disabled|probe-extra-same-role-utility-network-service-none|probe-extra-same-role-utility-storage-both-disabled|probe-extra-same-role-utility-storage-global-disabled|probe-extra-same-role-utility-storage-service-none|probe-extra-same-role-utility-tracing-both-disabled|probe-extra-same-role-utility-tracing-global-disabled|probe-extra-same-role-utility-tracing-service-none|probe-extra-same-role-utility-missing-both-disabled|probe-extra-same-role-utility-missing-global-disabled|probe-extra-same-role-utility-missing-service-none|probe-extra-same-role-utility-other-both-disabled|probe-extra-same-role-utility-other-global-disabled|probe-extra-same-role-utility-other-service-none|probe-extra-same-role-utility-network-sandbox-token-appcontainer|probe-extra-same-role-utility-network-sandbox-token-restricted|probe-extra-same-role-utility-network-sandbox-token-neither|probe-extra-same-role-utility-network-sandbox-token-unknown|probe-extra-same-role-utility-network-other-policy-token-appcontainer|probe-extra-same-role-utility-network-other-policy-token-restricted|probe-extra-same-role-utility-network-other-policy-token-neither|probe-extra-same-role-utility-network-other-policy-token-unknown|probe-extra-same-role-utility-storage-sandbox-token-appcontainer|probe-extra-same-role-utility-storage-sandbox-token-restricted|probe-extra-same-role-utility-storage-sandbox-token-neither|probe-extra-same-role-utility-storage-sandbox-token-unknown|probe-extra-same-role-utility-storage-other-policy-token-appcontainer|probe-extra-same-role-utility-storage-other-policy-token-restricted|probe-extra-same-role-utility-storage-other-policy-token-neither|probe-extra-same-role-utility-storage-other-policy-token-unknown|probe-extra-same-role-utility-tracing-token-appcontainer|probe-extra-same-role-utility-tracing-token-restricted|probe-extra-same-role-utility-tracing-token-neither|probe-extra-same-role-utility-tracing-token-unknown|probe-extra-same-role-utility-other-service-token-appcontainer|probe-extra-same-role-utility-other-service-token-restricted|probe-extra-same-role-utility-other-service-token-neither|probe-extra-same-role-utility-other-service-token-unknown|probe-extra-same-role-utility-network-both-disabled-token-appcontainer|probe-extra-same-role-utility-network-both-disabled-token-restricted|probe-extra-same-role-utility-network-both-disabled-token-neither|probe-extra-same-role-utility-network-both-disabled-token-unknown|probe-extra-same-role-utility-network-global-disabled-token-appcontainer|probe-extra-same-role-utility-network-global-disabled-token-restricted|probe-extra-same-role-utility-network-global-disabled-token-neither|probe-extra-same-role-utility-network-global-disabled-token-unknown|probe-extra-same-role-utility-network-service-none-token-appcontainer|probe-extra-same-role-utility-network-service-none-token-restricted|probe-extra-same-role-utility-network-service-none-token-neither|probe-extra-same-role-utility-network-service-none-token-unknown|probe-extra-same-role-utility-storage-both-disabled-token-appcontainer|probe-extra-same-role-utility-storage-both-disabled-token-restricted|probe-extra-same-role-utility-storage-both-disabled-token-neither|probe-extra-same-role-utility-storage-both-disabled-token-unknown|probe-extra-same-role-utility-storage-global-disabled-token-appcontainer|probe-extra-same-role-utility-storage-global-disabled-token-restricted|probe-extra-same-role-utility-storage-global-disabled-token-neither|probe-extra-same-role-utility-storage-global-disabled-token-unknown|probe-extra-same-role-utility-storage-service-none-token-appcontainer|probe-extra-same-role-utility-storage-service-none-token-restricted|probe-extra-same-role-utility-storage-service-none-token-neither|probe-extra-same-role-utility-storage-service-none-token-unknown|probe-extra-same-role-utility-tracing-both-disabled-token-appcontainer|probe-extra-same-role-utility-tracing-both-disabled-token-restricted|probe-extra-same-role-utility-tracing-both-disabled-token-neither|probe-extra-same-role-utility-tracing-both-disabled-token-unknown|probe-extra-same-role-utility-tracing-global-disabled-token-appcontainer|probe-extra-same-role-utility-tracing-global-disabled-token-restricted|probe-extra-same-role-utility-tracing-global-disabled-token-neither|probe-extra-same-role-utility-tracing-global-disabled-token-unknown|probe-extra-same-role-utility-tracing-service-none-token-appcontainer|probe-extra-same-role-utility-tracing-service-none-token-restricted|probe-extra-same-role-utility-tracing-service-none-token-neither|probe-extra-same-role-utility-tracing-service-none-token-unknown|probe-extra-same-role-utility-missing-both-disabled-token-appcontainer|probe-extra-same-role-utility-missing-both-disabled-token-restricted|probe-extra-same-role-utility-missing-both-disabled-token-neither|probe-extra-same-role-utility-missing-both-disabled-token-unknown|probe-extra-same-role-utility-missing-global-disabled-token-appcontainer|probe-extra-same-role-utility-missing-global-disabled-token-restricted|probe-extra-same-role-utility-missing-global-disabled-token-neither|probe-extra-same-role-utility-missing-global-disabled-token-unknown|probe-extra-same-role-utility-missing-service-none-token-appcontainer|probe-extra-same-role-utility-missing-service-none-token-restricted|probe-extra-same-role-utility-missing-service-none-token-neither|probe-extra-same-role-utility-missing-service-none-token-unknown|probe-extra-same-role-utility-other-both-disabled-token-appcontainer|probe-extra-same-role-utility-other-both-disabled-token-restricted|probe-extra-same-role-utility-other-both-disabled-token-neither|probe-extra-same-role-utility-other-both-disabled-token-unknown|probe-extra-same-role-utility-other-global-disabled-token-appcontainer|probe-extra-same-role-utility-other-global-disabled-token-restricted|probe-extra-same-role-utility-other-global-disabled-token-neither|probe-extra-same-role-utility-other-global-disabled-token-unknown|probe-extra-same-role-utility-other-service-none-token-appcontainer|probe-extra-same-role-utility-other-service-none-token-restricted|probe-extra-same-role-utility-other-service-none-token-neither|probe-extra-same-role-utility-other-service-none-token-unknown|probe-extra-same-role-utility-network-sandbox|probe-extra-same-role-utility-network-other-policy|probe-extra-same-role-utility-storage-sandbox|probe-extra-same-role-utility-storage-other-policy|probe-extra-same-role-utility-tracing|probe-extra-same-role-utility-other-service|probe-extra-same-role-renderer|probe-extra-same-role-ambiguous|probe-extra-same-role-unavailable|probe-extra-same-role-not-isolated-role|probe-extra-same-role-other|probe-extra-other-worker-child|probe-extra-relocated-child|probe-extra-unexpected-parent|probe-worker-parent|probe-worker-image|probe-worker-ini-fields|owned-process-exit|continue-owned-event) \(Win32 [0-9]{1,10}\)$'){
                        $kind=$Matches[1]
                        break
                    }
                    if($errorObject.Message -ceq 'Uninstall probe scope rejected.') { $kind='probe-ini-refused';break }
                    if($errorObject.Message -ceq 'Confirm process ended before observation.') { $kind='confirm-ended';break }
                    $errorObject=$errorObject.InnerException
                }
                Write-Output ('HUB_CONFIRM_FAILURE phase=observe; reason=' + $kind)
                throw
            }
        } finally {
            Remove-Item Env:HUB_HOSTED_CONFIRM_MODE -ErrorAction SilentlyContinue
            $env:TEMP = $priorTemp
            $env:TMP = $priorTmp
            $afterConfirm = Get-ConfirmState @confirmState
            foreach($name in @('install','profile','control')) {
                if($afterConfirm[$name] -cne $beforeConfirm[$name]) { throw 'No-click fixture state changed.' }
            }
        }
        if(-not $observedConfirm) {
            Write-Output 'HUB_CONFIRM_FAILURE phase=observe; reason=not-verified'
            throw 'No-click Confirm was not verified.'
        }
        Write-Output 'HUB_SETUP_MILESTONE owned-confirm-readonly-retired'
    }
    $record = @{removeAdmissionObserved=$true; removeExecuted=$false; uninstallerSHA256=$unDigest; source=$Source; setupSHA256=$info.sha256; payloadManifestSHA256=$ExpectedManifest; setupExit=0; installObserved=$true; finishObserved=$true; payloadFiles=$m.files.Count; autoLaunch=$false; appLaunched=$true; installedAppSHA256=$byPath['Diagnostic Hub.exe'].sha256; setupStandard=$true; appStandard=$true; cleanAppExit=$true; releaseAcceptance=$false}
    Write-Output ('HUB_STANDARD_SETUP_RESULT ' + ($record | ConvertTo-Json -Compress))
} catch {
    $failure = $_.Exception.Message
    if ($failure -cmatch '^HUB_SNAPSHOT_REFUSAL:(install|profile|control|shortcuts|registry):([a-z-]{1,32})$') {
        Write-Output ('HUB_CONFIRM_FAILURE phase=snapshot; reason=' + $Matches[1] + ':' + $Matches[2])
    }
    $safePhase = if ($phase -cin @('welcome','location','options','review','finish','installer-exit','installed-inventory','app-launch-exit','remove-admission')) { $phase } else { 'setup-start' }
    $reason = if ($failure -ceq "Setup stage unconfirmed: $safePhase") { 'stage-timeout' }
        elseif ($failure -cmatch "^Setup exited before stage: $safePhase; exit=-?[0-9]{1,10}$") { 'early-exit' }
        elseif ($failure -ceq 'Finish shown without installation record.') { 'finish-missing-record' }
        elseif ($failure -ceq "Setup action refused: $safePhase") { 'action-refused' }
        else { 'other' }
    Write-Output ('HUB_STANDARD_SETUP_FAILURE phase=' + $safePhase + '; reason=' + $reason)
    if ($safePhase -ceq 'welcome' -and $reason -ceq 'stage-timeout') {
        $welcome='process-not-observable'
        try {
            if (-not $p.HasExited -and $p.StartTime.ToFileTimeUtc() -eq $start) {
                $welcome=[HubHostedInstall]::WelcomeObservation($owned)
                if ($p.HasExited -or $p.StartTime.ToFileTimeUtc() -ne $start) { $welcome='process-not-observable' }
            }
        } catch { $welcome='process-not-observable' }
        Write-Output ('HUB_CONFIRM_FAILURE phase=welcome; reason=' + $welcome)
    }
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
}
