param([Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Source,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedManifest,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedSetup,
      [Parameter(Mandatory)][ValidatePattern('^S-1-5-21-(?:[0-9]+-){3}[0-9]+$')][string]$AccountSid,[switch]$MaintenanceOnly,[switch]$ObserveRemoveOnly,[switch]$ConfirmRemove,[switch]$SeededPortableCoexistence,[switch]$RuntimeControl)
$ErrorActionPreference = 'Stop'
if (($MaintenanceOnly -and ($ObserveRemoveOnly -or $ConfirmRemove)) -or ($ObserveRemoveOnly -and $ConfirmRemove)) {
    throw 'Distinct diagnostic modes required.'
}
if ($SeededPortableCoexistence -and ($MaintenanceOnly -or $ObserveRemoveOnly -or $ConfirmRemove)) { throw 'Coexistence mode is distinct.' }
$ObserveRemoveOnly = $ObserveRemoveOnly -or $ConfirmRemove
if (-not $IsWindows -or -not [Environment]::UserInteractive) { throw 'Interactive Windows required.' }
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'TargetToken.cs')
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
function Get-ColdProfileState([string]$AppData, [string]$InstallRoot) {
    # The installer worker configures its own userData at DiagnosticHub/setup-locks/<hash>.
    # Normal Electron userData is Diagnostic Hub. Also refuse the package-name fallback.
    $entries = @(Get-ChildItem -LiteralPath $AppData -Force -ErrorAction Stop)
    if (@($entries | Where-Object { $_.Name -iin @('Diagnostic Hub','embedded-linux-diagnostic-hub') }).Count) { return 'app-profile-present' }
    $hub = @($entries | Where-Object { $_.Name -ieq 'DiagnosticHub' })
    if ($hub.Count -eq 0) { return 'empty' }
    if ($hub.Count -ne 1 -or -not $hub[0].PSIsContainer -or ($hub[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) { return 'unexpected-namespace' }
    $children = @(Get-ChildItem -LiteralPath $hub[0].FullName -Force -ErrorAction Stop)
    if ($children.Count -ne 1 -or $children[0].Name -cne 'setup-locks' -or -not $children[0].PSIsContainer -or
        ($children[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) { return 'unexpected-namespace' }
    $locks = @(Get-ChildItem -LiteralPath $children[0].FullName -Force -ErrorAction Stop)
    if ($locks.Count -eq 0) { return 'installer-lock-only' }
    $lockKey = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($InstallRoot.ToLowerInvariant()))).ToLowerInvariant()
    if ($locks.Count -ne 1 -or $locks[0].Name -cne $lockKey -or -not $locks[0].PSIsContainer -or
        ($locks[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) { return 'unexpected-namespace' }
    return 'installer-lock-only'
}
function Get-ProfileShape([string]$AppData, [string]$Name) {
    try {
        $p = @(Get-ChildItem -LiteralPath $AppData -Force -ErrorAction Stop | Where-Object { $_.Name -ieq $Name } | Select-Object -First 2)
        if ($p.Count -eq 0) { return 'missing' }
        if ($p.Count -ne 1 -or -not $p[0].PSIsContainer -or ($p[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) { return 'unexpected-type' }
        $items = @(Get-ChildItem -LiteralPath $p[0].FullName -Force -ErrorAction Stop | Select-Object -First 33)
        if ($items.Count -eq 0) { return 'empty' }
        if ($items.Count -gt 32) { return 'over-bound' }
        if (@($items | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }).Count) { return 'unexpected-type' }
        if ($items.Count -eq 1 -and $items[0].PSIsContainer -and $items[0].Name -ceq 'Crashpad') { return 'crashpad-only' }
        if (@($items | Where-Object { $_.Name -cin @('Default','Local State','Preferences','Network','Session Storage','Local Storage','Cookies','known-hosts.json','updates','update-reports') }).Count) { return 'profile-shaped' }
        return 'other'
    } catch { return 'unavailable' }
}
function Write-ProfileWitness([string]$Point) {
    $product = Get-ProfileShape $env:APPDATA 'Diagnostic Hub'
    $package = Get-ProfileShape $env:APPDATA 'embedded-linux-diagnostic-hub'
    Write-Output ('HUB_SETUP_PROFILE_WITNESS point=' + $Point + '; product=' + $product + '; package=' + $package)
}
function Require-NoHubInstallation {
    foreach ($target in @((Join-Path $env:LOCALAPPDATA 'Programs/DiagnosticHub'), (Join-Path $env:APPDATA 'DiagnosticHub'), (Join-Path $env:APPDATA 'Diagnostic Hub'), (Join-Path $env:APPDATA 'embedded-linux-diagnostic-hub'), (Join-Path $startMenu 'Diagnostic Hub'))) {
        if (Test-Path -LiteralPath $target) { throw 'Hub state already exists or changed.' }
    }
    if (@(Get-ChildItem -LiteralPath $desktop -Force -File -Filter 'Diagnostic Hub*.lnk').Count -ne 0) { throw 'Hub desktop shortcut exists.' }
    $keys = Get-ChildItem -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue -ErrorVariable RegistryError
    if (@($keys | Where-Object { $_.PSChildName -like 'DiagnosticHub-*' }).Count -ne 0) { throw 'Hub uninstall registration exists.' }
    if (@($RegistryError | Where-Object { $_.CategoryInfo.Category -ne 'ObjectNotFound' }).Count -ne 0) { throw 'Cannot inspect current-user uninstall registrations.' }
}
Write-ProfileWitness 'before-setup'
Require-NoHubInstallation
$privateHome = Join-Path $env:USERPROFILE ('Hub-CI-owned-' + [guid]::NewGuid().ToString('N'))
if (Test-Path -LiteralPath $privateHome) { throw 'Install path already exists.' }
New-Item -ItemType Directory -Path $privateHome | Out-Null
if ((Get-Item -LiteralPath $privateHome).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Install target ancestor is aliased.' }
function Get-PortableSeedSnapshot([string]$Profile) {
    $item=Get-Item -LiteralPath $Profile -Force
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Seeded profile scope invalid.' }
    $json=@(& (Join-Path $PSScriptRoot 'hub-node.exe') (Join-Path $PSScriptRoot 'portable-coexistence.mjs') --profile-snapshot $item.FullName)
    if ($LASTEXITCODE -ne 0 -or $json.Count -ne 1 -or $json[0].Length -gt 512) { throw 'Seeded profile sample refused.' }
    $proof=$json[0] | ConvertFrom-Json
    if ($proof.entries -ne 3 -or $proof.bytes -le 0 -or $proof.bytes -gt 128 -or $proof.sha256 -cnotmatch '^[a-f0-9]{64}$') { throw 'Seeded profile shape differed.' }
    return $json[0]
}
if ($SeededPortableCoexistence) {
    $portable=Join-Path $PSScriptRoot 'prior-portable.exe'
    $portableSHA='e8efaf74152a8d116e180a0f7c3ea8abe24658801e5210db01728240895c2224'
    if ((Get-FileHash -LiteralPath $portable).Hash.ToLowerInvariant() -cne $portableSHA) { throw 'Prior portable bytes changed.' }
    $oldProfile=Join-Path $privateHome 'PortableFixture'
    [void][IO.Directory]::CreateDirectory($oldProfile)
    [void][IO.Directory]::CreateDirectory((Join-Path $oldProfile 'reports'))
    [IO.File]::WriteAllText((Join-Path $oldProfile 'settings.json'),'{"ciOwned":true}')
    [IO.File]::WriteAllText((Join-Path $oldProfile 'reports/fixture.json'),'{"ciReport":true}')
    $oldBefore=Get-PortableSeedSnapshot $oldProfile
}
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
            if (-not $ObserveRemoveOnly -and $w -ne [IntPtr]::Zero -and $phase -ceq 'options' -and ($menuResult -eq 0) -and $clock.ElapsedMilliseconds -ge 1000) {
                # The callback verifies it is the visible Options page before any click.
                $menuResult = [HubHostedInstall]::MenuOff($w,$owned)
            }
            if ($phase -ceq 'finish') {
                if ([HubHostedInstall]::ReadyBoundFinish($reviewHandle,$owned,$install)) { break }
            } elseif ($ObserveRemoveOnly) {
                if ([HubHostedInstall]::ReadyRemovalFixture($w,$owned,$phase,$install)) { break }
            } elseif ([HubHostedInstall]::Ready($w,$owned,$phase,$install)) { break }
            Start-Sleep -Milliseconds 150
        } while ($true)
        Require-Standard $p $setup
        if ($phase -ceq 'review' -and (Test-Path -LiteralPath $install)) { throw 'Install target appeared before consent.' }
        if ($phase -ceq 'finish' -and -not (Test-Path -LiteralPath (Join-Path $install '.diagnostic-hub-installation.json') -PathType Leaf)) { throw 'Finish shown without installation record.' }
        Write-Output ('owned-install-stage ' + $phase + ' confirmed after-ms=' + $clock.ElapsedMilliseconds)
        if ($phase -cin @('welcome','options','review','finish')) { Write-ProfileWitness $phase }
        if ($phase -ceq 'finish') {
            if (-not [HubHostedInstall]::AdvanceBoundFinish($reviewHandle,$owned,$install)) { throw 'Setup action refused: finish' }
        } else {
            $advanced = if ($ObserveRemoveOnly) {
                [HubHostedInstall]::AdvanceRemovalFixture($w,$owned,$phase,$install)
            } else { [HubHostedInstall]::Advance($w,$owned,$phase,$install) }
            if (-not $advanced) { throw ('Setup action refused: ' + $phase) }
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
    if ((-not $ObserveRemoveOnly -and (Test-Path -LiteralPath (Join-Path $startMenu 'Diagnostic Hub'))) -or @(Get-ChildItem -LiteralPath $desktop -Force -File -Filter 'Diagnostic Hub*.lnk').Count -ne 0) { throw 'Unexpected shortcut.' }
    $appPath = Join-Path $install 'Diagnostic Hub.exe'
    if (-not $byPath.ContainsKey('Diagnostic Hub.exe')) { throw 'Installed app is not in the verified manifest.' }
    Write-Output 'HUB_SETUP_MILESTONE installed-files-verified'
    if ($ObserveRemoveOnly) {
        $phase = 'remove-cancel'
        . (Join-Path $PSScriptRoot 'remove-cancel.ps1')
        Invoke-HubObserveAndCancelRemoval $install $registration.installationId (Join-Path $PSScriptRoot 'hub-node.exe') $byPath['Uninstall Diagnostic Hub.exe'].sha256 $byPath['Uninstall Diagnostic Hub.exe'].bytes -ConfirmRemove:$ConfirmRemove
        return
    }
    if ($MaintenanceOnly) {
        . (Join-Path $PSScriptRoot 'repair.ps1')
        $phase = 'normal-repair'
        Invoke-HubOwnedRepair $install $setup $manifestPath $AccountSid
        Write-Output 'HUB_MAINTENANCE_ONLY first-launch=not-run; release-acceptance=false'
        return
    }
    $phase = 'app-launch-exit'
    $phase = 'app-launch-preflight'
    $launch = [Diagnostics.ProcessStartInfo]::new()
    $launch.FileName = $appPath
    $launch.WorkingDirectory = $install
    $launch.UseShellExecute = $false
    $launch.RedirectStandardOutput = $true
    $launch.RedirectStandardError = $true
    # Require the cold, account-owned Electron profile and unmodified launch inputs.
    foreach ($name in @('ELECTRON_ENABLE_LOGGING','ELECTRON_LOG_FILE','ELECTRON_RUN_AS_NODE','NODE_OPTIONS','NODE_PATH')) {
        if ($launch.Environment.ContainsKey($name)) { throw 'Unexpected inherited runtime override.' }
    }
    if ($launch.ArgumentList.Count -ne 0 -or $launch.Arguments.Length -ne 0) { throw 'Unexpected app launch arguments.' }
    Write-ProfileWitness 'before-app'
    $profileState = Get-ColdProfileState $env:APPDATA $install
    Write-Output ('HUB_SETUP_COLD_PROFILE ' + $profileState)
    if ($profileState -cnotin @('empty','installer-lock-only')) { throw 'Cold app profile check refused.' }
    $phase = 'app-launch-exit'
    $app = [Diagnostics.Process]::Start($launch)
    if ($null -eq $app) { throw 'Installed app failed to start.' }
    Write-Output 'HUB_SETUP_MILESTONE app-process-started'
    try {
        $appOutput = [HubAppStreamPresence]::Read($app.StandardOutput)
        $stderrObservation = [HubStderrObservation]::new()
        $appError = [HubStderrClassifier]::Classify($app.StandardError,$stderrObservation,$app.Id)
        $timer = [Diagnostics.Stopwatch]::StartNew()
        do {
            $app.Refresh()
            if ($app.HasExited -or $timer.ElapsedMilliseconds -gt 45000) { throw 'Installed app window verification timed out.' }
            if ($app.MainWindowHandle -ne [IntPtr]::Zero -and $app.MainWindowTitle -match 'Diagnostic Hub') { break }
            Start-Sleep -Milliseconds 200
        } while ($true)
        Require-Standard $app $appPath
        Write-Output 'HUB_SETUP_MILESTONE app-standard-window-verified'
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
        Write-Output ('HUB_SETUP_APP_STDERR_CATEGORY ' + $appErrorCategory)
        Write-Output ('HUB_SETUP_APP_STDERR_FIRST_READ ' + $stderrObservation.FirstReadTiming())
        Write-Output ('HUB_SETUP_APP_STDERR_CHARACTER_FORM ' + $stderrObservation.CharacterForm())
        Write-Output ('HUB_SETUP_APP_STDERR_SHAPE ' + $stderrObservation.Shape())
        Write-Output ('HUB_SETUP_APP_STDERR_IPC ' + $stderrObservation.IpcRejectFlags())
        Write-Output ('HUB_SETUP_APP_STREAMS stdout=' + $appOutputPresence + '; stderr=' + $appErrorPresence)
    } finally {
        if (-not $app.HasExited) { $app.Kill($true); if (-not $app.WaitForExit(5000)) { throw 'Owned app did not retire.' } }
        $app.Dispose()
    }
    Write-Output 'HUB_SETUP_MILESTONE app-and-helpers-retired'
    $phase = 'final-verification'
    Require-SetupIdentity $file
    Write-Output 'HUB_SETUP_MILESTONE final-setup-hash-verified'
    if ((Get-FileHash -LiteralPath $appPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $byPath['Diagnostic Hub.exe'].sha256) { throw 'Installed binary changed after launch.' }
    Write-Output 'HUB_SETUP_MILESTONE final-installed-app-hash-verified'
    if ($SeededPortableCoexistence) {
        $phase = 'profile-preservation-verification'
        if ((Get-PortableSeedSnapshot $oldProfile) -cne $oldBefore -or
            (Get-FileHash -LiteralPath $portable).Hash.ToLowerInvariant() -cne $portableSHA) { throw 'Seeded legacy profile or EXE changed.' }
        $installID=$registration.installationId
        if ($installID -isnot [string] -or $installID -cnotmatch '^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$') { throw 'Dedicated profile identity missing.' }
        $hubData=Join-Path $env:APPDATA 'DiagnosticHub'
        $profiles=Join-Path $hubData 'profiles'
        $newProfile=Join-Path $profiles $installID
        foreach ($d in @($hubData,$profiles,$newProfile)) {
            $entry=Get-Item -LiteralPath $d -Force
            if (-not $entry.PSIsContainer -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Dedicated profile invalid.' }
        }
        Write-Output 'HUB_PORTABLE_COEXISTENCE seeded-profile-preserved=true; old-portable-executed=false; dedicated-profile-observed=true'
    }
    $phase = 'app-stream-verification'
    $runtimeRefused=$false
    if ($RuntimeControl) {
        Write-Output ('HUB_SETUP_APP_STDERR_ENVELOPES ' + $stderrObservation.LineEnvelopeFlags())
        try {
            . (Join-Path $PSScriptRoot 'runtime-control.ps1')
            Invoke-HubRuntimeOnly $PSScriptRoot $byPath['Diagnostic Hub.exe'].sha256
        } catch {
            $runtimeRefused=$true
            Write-Output 'HUB_RUNTIME_ONLY refused'
        }
    }
    if ($appOutputPresence -ceq 'overflow' -or $appErrorPresence -cne 'empty') { throw 'Installed app wrote unexpected error output or exceeded its output bound.' }
    if ($runtimeRefused) { throw 'Independent runtime control did not complete.' }
    $record = @{source=$Source; setupSHA256=$info.sha256; payloadManifestSHA256=$ExpectedManifest; setupExit=0; installObserved=$true; finishObserved=$true; payloadFiles=$m.files.Count; autoLaunch=$false; appLaunched=$true; installedAppSHA256=$byPath['Diagnostic Hub.exe'].sha256; setupStandard=$true; appStandard=$true; cleanAppExit=$true; coldDefaultProfile=$true; launchArgumentCount=0; stderrEmpty=$true; runtimeOverrideCount=0; releaseAcceptance=$false}
    Write-Output ('HUB_STANDARD_SETUP_RESULT ' + ($record | ConvertTo-Json -Compress))
} catch {
    $failure = $_.Exception.Message
    $safePhase = if ($phase -cin @('welcome','location','options','review','finish','installer-exit','installed-inventory','app-launch-preflight','app-launch-exit','app-stream-drain','final-verification','profile-preservation-verification','app-stream-verification','normal-repair','remove-cancel')) { $phase } else { 'setup-start' }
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
        $modal = 'process-not-observable'
        $record = 'unobserved'
        try {
            if (-not $p.HasExited -and $p.StartTime.ToFileTimeUtc() -eq $start) {
                $boundFlags = [HubHostedInstall]::BoundFinishFlags($reviewHandle,$owned,$install)
                $surface = [HubHostedInstall]::FinishObservation($owned, $install)
                $modal = [HubHostedInstall]::BoundFinishModal($reviewHandle,$owned)
                $record = if (Test-Path -LiteralPath (Join-Path $install '.diagnostic-hub-installation.json') -PathType Leaf) { 'present' } else { 'absent' }
                if ($p.HasExited -or $p.StartTime.ToFileTimeUtc() -ne $start) { $surface = 'process-not-observable'; $modal = 'process-not-observable'; $record = 'unobserved' }
            }
        } catch { $surface = 'process-not-observable'; $modal = 'process-not-observable'; $record = 'unobserved' }
        Write-Output ('HUB_STANDARD_SETUP_BOUND flags=' + $boundFlags + '; callbacks=' + $callbackFlags)
        Write-Output ('HUB_STANDARD_SETUP_FINISH surface=' + $surface + '; install-record=' + $record)
        Write-Output ('HUB_STANDARD_SETUP_BOUND_MODAL ' + $modal)
    }
    throw
} finally {
    if (-not $p.HasExited) { $p.Kill($true); if (-not $p.WaitForExit(5000)) { throw 'Owned Setup did not retire.' } }
    $p.Dispose()
}
