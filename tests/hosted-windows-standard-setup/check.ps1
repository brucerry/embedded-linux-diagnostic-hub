param([Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Source,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedManifest,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedSetup,
      [Parameter(Mandatory)][ValidatePattern('^S-1-5-21-(?:[0-9]+-){3}[0-9]+$')][string]$AccountSid, [ValidatePattern('^[a-f0-9]{64}$')][string]$HostedScopeDigest, [switch]$ObserveConfirm,
      [switch]$PrepareNormalRemoval,[ValidatePattern('^[a-f0-9]{64}$')][string]$NormalTicketDigest,
      [ValidatePattern('^[1-9][0-9]{6,19}$')][string]$ExpectedRunId,[switch]$ObserveNormalWindow,[switch]$ExecuteNormalRemoval)
$ErrorActionPreference = 'Stop'
if((($ObserveNormalWindow -or $ExecuteNormalRemoval) -and (-not $PrepareNormalRemoval -or $ObserveConfirm)) -or ($ExecuteNormalRemoval -and $ObserveNormalWindow)){throw 'Refused mixed removal modes.'}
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
} elseif ($ObserveNormalWindow -or $ExecuteNormalRemoval) {
    $NormalObserverCompile=$true
    . (Join-Path $PSScriptRoot 'confirm-load.ps1')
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
                if ($phase -ceq 'welcome') {
                    $surface = [HubHostedInstall]::WelcomeObservation($owned)
                    if ($p.HasExited -or $p.StartTime.ToFileTimeUtc() -ne $start) { throw 'Setup process identity changed during Welcome observation.' }
                    Write-Output ('HUB_STANDARD_SETUP_WELCOME surface=' + $surface)
                }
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
    $phase = 'app-launch-exit'
    $launch = [Diagnostics.ProcessStartInfo]::new()
    $launch.FileName = $appPath
    $launch.WorkingDirectory = $install
    $launch.UseShellExecute = $false
    if($ObserveNormalWindow -or $ExecuteNormalRemoval){ Add-Type -Path (Join-Path $PSScriptRoot 'AppStderrPhases.cs'); $launch.RedirectStandardError=$true }
    $app = [Diagnostics.Process]::Start($launch)
    if ($null -eq $app) { throw 'Installed app failed to start.' }
    Write-Output 'HUB_SETUP_MILESTONE app-process-started'
    $appStderrCount=0
    try {
        $appStderr=if($ObserveNormalWindow -or $ExecuteNormalRemoval){[HubAppStderrPhases]::new($app.StandardError)}else{$null}
        $timer = [Diagnostics.Stopwatch]::StartNew()
        do {
            $app.Refresh()
            if ($app.HasExited -or $timer.ElapsedMilliseconds -gt 45000) { throw 'Installed app window verification timed out.' }
            if ($app.MainWindowHandle -ne [IntPtr]::Zero -and $app.MainWindowTitle -match 'Diagnostic Hub') { break }
            Start-Sleep -Milliseconds 200
        } while ($true)
        Require-Standard $app $appPath
        Write-Output 'HUB_SETUP_MILESTONE app-standard-window-verified'
        if ($null -ne $appStderr) {
            $atWindow=$appStderr.SampleCount()
            Start-Sleep -Seconds 2
            $app.Refresh()
            if ($app.HasExited -or $app.MainWindowHandle -eq [IntPtr]::Zero) { throw 'Installed app left the visible dwell.' }
            $beforeClose=$appStderr.SampleCount()
        }
        if (-not $app.CloseMainWindow() -or -not $app.WaitForExit(15000) -or $app.ExitCode -ne 0) { throw 'Normal installed app shutdown not confirmed.' }
        $timer.Restart()
        do {
            $matching = @(Get-CimInstance Win32_Process -Filter "Name='Diagnostic Hub.exe'" -ErrorAction Stop)
            if ($matching.Count -eq 0) { break }
            if ($timer.ElapsedMilliseconds -gt 10000) { throw 'Hub helper still present after normal exit.' }
            Start-Sleep -Milliseconds 200
        } while ($true)
        if($null -ne $appStderr){
            $appStderrText = $appStderr.Complete(3000)
            $appStderrCount = $appStderrText.Length
            if ($atWindow -gt $beforeClose -or $beforeClose -gt $appStderrCount) { throw 'App stderr phases not monotonic.' }
            Write-Output ('HUB_STANDARD_SETUP_APP_STDERR_PHASES visible={0}; preClose={1}; final={2}' -f $atWindow,$beforeClose,$appStderrCount)
            if($appStderrCount -gt 16384){throw 'Installed app stderr exceeded bound.'}
            function Get-HubAppStderrFamilies([string]$Text) {
                if ($Text.Length -gt 16384) { throw 'Application error-output classification bounded.' }
                $lines=@($Text -split '\r?\n' | Where-Object { $_.Length -gt 0 })
                if ($lines.Count -gt 128) { throw 'Application error-output line count bounded.' }
                [int]$setup=0;[int]$quit=0;[int]$capture=0;[int]$connection=0;[int]$runtime=0;[int]$other=0
                foreach($line in $lines) {
                    switch -CaseSensitive -Regex ($line) {
                        '^Setup (acknowledgement unavailable|worker refused):' { $setup++; break }
                        '^Quit cleanup blocked:' { $quit++; break }
                        '^(Console reader cleanup:|Capture cleanup:|Native Results export cleanup not confirmed\.$)' { $capture++; break }
                        '^Connection attempt ended before quit:' { $connection++; break }
                        '^\[[0-9]{1,10}:[0-9]{1,12}/[0-9]{6}\.[0-9]{3,6}:(?:INFO|WARNING|ERROR|FATAL):' { $runtime++; break }
                        default { $other++ }
                    }
                }
                return ('setup={0}; quit={1}; capture={2}; connection={3}; runtime={4}; other={5}' -f $setup,$quit,$capture,$connection,$runtime,$other)
            }
            Write-Output ('HUB_STANDARD_SETUP_APP_STDERR chars=' + $appStderrCount)
            if($appStderrCount -gt 0){Write-Output ('HUB_STANDARD_SETUP_APP_STDERR_FAMILIES ' + (Get-HubAppStderrFamilies $appStderrText))}
        }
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
    $removeObserved=$false
    if($PrepareNormalRemoval){
        if($ObserveConfirm -or $env:HUB_HOSTED_CONFIRM_MODE -or -not $NormalTicketDigest -or -not $ExpectedRunId){throw 'Refused mixed or unbound hosted normal scope.'}
        . (Join-Path $PSScriptRoot 'scope-handoff.ps1')
        $trusted=Read-OwnedRemovalTicket (Join-Path $PSScriptRoot 'normal-removal-ticket.json') $NormalTicketDigest
        $liveSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        Require-Standard $self ([IO.Path]::GetFullPath((Join-Path $PSHOME 'pwsh.exe')))
        $observed=@{
            Runner=$trusted.Runner;OS='Windows';Arch=[Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString();
            Attempt=$trusted.Attempt;RunId=$ExpectedRunId;AccountSid=$liveSid;Source=$info.commit;
            SetupDigest=(Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash.ToLowerInvariant();
            PayloadDigest=$info.payloadManifestSHA256;HasStandardToken=$true;
            Interactive=[bool][Environment]::UserInteractive;NoClickModePresent=[bool]$env:HUB_HOSTED_CONFIRM_MODE
        }
        $scope=Confirm-OwnedHostedScope $trusted $observed $NormalTicketDigest $NormalTicketDigest
        if(-not $scope.Prepared -or $scope.UninstallerStarted -or $scope.AccountSid -cne $AccountSid){throw 'Refused unexpected normal removal preflight.'}
        Write-Output 'HUB_SETUP_MILESTONE standard-owned-normal-removal-prepared'
        if($ExecuteNormalRemoval){
            if($appStderrCount -ne 0){throw 'Installed app emitted unexpected stderr.'}
            . (Join-Path $PSScriptRoot 'normal-remove.ps1')
            $scopeGuard=[Func[bool]]{
                if($env:HUB_HOSTED_CONFIRM_MODE -or $scope.AccountSid -cne $AccountSid -or $scope.ScopeDigest -cne $NormalTicketDigest -or
                   [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $AccountSid){return $false}
                Require-Standard $self ([IO.Path]::GetFullPath((Join-Path $PSHOME 'pwsh.exe')))
                return $true
            }
            $launchGuard=[Func[bool]]{
                if(-not $scopeGuard.Invoke()){return $false}
                $u=Get-Item -LiteralPath $uninstallerPath -Force -ErrorAction Stop
                return ($u -is [IO.FileInfo] -and ($u.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0 -and
                        $u.Length -eq $ownedUninstaller.bytes -and (Get-FileHash -LiteralPath $uninstallerPath -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $unDigest)
            }
            Write-Output 'HUB_SETUP_MILESTONE standard-owned-normal-removal-starting'
            try {
                $proof=Invoke-HubOwnedNormalRemoval -PrivateHome $privateHome -Install $install -InstallationId $registration.installationId -AccountSid $AccountSid -ScopeDigest $NormalTicketDigest -UninstallerBytes $ownedUninstaller.bytes -UninstallerDigest $unDigest -AppStderrCount $appStderrCount -ScopeGuard $scopeGuard -LaunchGuard $launchGuard
            } catch {
                if ($_.Exception.Message -cmatch '^Normal Confirm read-only witness: (scope|wizard|inner|button-identity|caption-transport-refused|caption-empty|caption-boundary|caption-known-remove|caption-known-next|caption-known-non-remove|caption-other|page-text|scope-recheck|wizard-recheck|latch|ready-no-click)$') {
                    Write-Output ('HUB_NORMAL_REMOVE_WITNESS '+$Matches[1])
                }
                $reason=switch -Exact ($_.Exception.Message){
                    'Owned removal scope refused.' {'owned-scope-refused'}
                    'Disposable account root refused.' {'owned-root-refused'}
                    'Pre-removal install or registration absent.' {'initial-state-absent'}
                    'Disposable child path already exists.' {'fixture-path-present'}
                    'Unsafe snapshot root or ancestor.' {'snapshot-root-refused'}
                    'Existing retention marker refused.' {'retention-marker-present'}
                    'Retention directory identity refused.' {'retention-root-refused'}
                    'Registry parent unavailable.' {'registry-unavailable'}
                    'Normal confirmation was not verified.' {'confirm-unverified'}
                    'Could not pin exact owned uninstaller child.' {'owned-child-unverified'}
                    'Normal remove action refused; no retry.' {'remove-refused'}
                    'Uninstaller exited before Finish.' {'pre-finish-exit'}
                    'Normal Finish not verified.' {'finish-unverified'}
                    'Normal Finish action refused; no retry.' {'finish-refused'}
                    'Post-exit removal or retention not verified.' {'post-exit-unverified'}
                    default {'scope-or-runtime-refused'}
                }
                Write-Output ('HUB_NORMAL_REMOVE_FAILURE '+$reason)
                throw 'Hosted normal removal failed.'
            }
            if($proof.RemoveObserved -ne $true -or $proof.RetainedProfile -ne $true -or $proof.RetainedControl -ne $true -or $proof.FullReleaseAcceptance -ne $false){throw 'Incomplete normal removal proof.'}
            $removeObserved=$true
            Write-Output 'HUB_SETUP_MILESTONE standard-owned-normal-remove-retention-verified'
        } elseif($ObserveNormalWindow){
            . (Join-Path $PSScriptRoot 'confirm-state.ps1')
            $profile=Join-Path $env:APPDATA ('DiagnosticHub/profiles/'+$registration.installationId)
            $temp=Join-Path $env:TEMP ('hub-normal-uninstall-'+[Guid]::NewGuid().ToString('N'))
            if(Test-Path -LiteralPath $temp){throw 'Owned private temp already exists.'}
            [void][IO.Directory]::CreateDirectory($temp)
            $preProfile=Get-ConfirmTree $profile 1000 134217728
            $priorTemp=$env:TEMP
            $priorTmp=$env:TMP
            $job=$null
            $witness='pending'
            [uint32]$stages=0
            [uint32]$surface=0
            [uint32]$shape=0
            try{
                $env:TEMP=$temp
                $env:TMP=$temp
                $guard=[Func[bool]]{
                    if($env:HUB_HOSTED_CONFIRM_MODE -or $scope.AccountSid -cne $AccountSid -or $scope.ScopeDigest -cne $NormalTicketDigest){return $false}
                    if([Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $AccountSid){return $false}
                    $u=Get-Item -LiteralPath $uninstallerPath -Force -ErrorAction Stop
                    return ($u -is [IO.FileInfo] -and ($u.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0 -and
                        $u.Length -eq $ownedUninstaller.bytes -and (Get-FileHash -LiteralPath $uninstallerPath -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $unDigest)
                }
                $observe=[Func[Microsoft.Win32.SafeHandles.SafeProcessHandle,long,IntPtr,string,string]]{
                    param($handle,$created,$dialog,$target)
                    [HubBoundedConfirmQuery]::Run($handle,$created,$dialog,$target)
                }
                $job=[HubNormalUninstallJob]::Start($install,$temp,$guard)
                $clock=[Diagnostics.Stopwatch]::StartNew()
                do {
                    $witness=[HubNormalUninstallWitness]::ObserveConfirm($job,$temp,$install,$AccountSid,[long]$ownedUninstaller.bytes,$unDigest,$observe,[ref]$stages,[ref]$surface,[ref]$shape)
                    if($witness -cne 'pending' -or $job.Empty){break}
                    Start-Sleep -Milliseconds 200
                } while($clock.ElapsedMilliseconds -lt 42000)
                Write-Output ('HUB_NORMAL_WINDOW_RESULT '+$witness)
                Write-Output ('HUB_NORMAL_WINDOW_STAGES '+$stages.ToString('X2'))
                Write-Output ('HUB_NORMAL_WINDOW_SURFACE '+$surface.ToString('X4'))
                Write-Output ('HUB_NORMAL_WINDOW_SHAPE '+$shape.ToString('X3'))
                if($witness -ceq 'pending'){
                    if($job.Empty){
                        Write-Output ('HUB_NORMAL_WINDOW_EARLY_EXIT '+$job.ObserveEmptyExit())
                    }else{
                        Write-Output 'HUB_NORMAL_WINDOW_TIMEOUT no-confirmation'
                    }
                }
                if($witness -cne 'page-matched' -and $witness -cne 'page-matched-readonly-structure'){throw 'Normal uninstall confirmation not verified.'}
            } finally {
                try{if($null -ne $job){$job.Dispose()}}finally{$env:TEMP=$priorTemp;$env:TMP=$priorTmp}
            }
            $postProfile=Get-ConfirmTree $profile 1000 134217728
            if($postProfile -cne $preProfile -or (Get-FileHash -LiteralPath $uninstallerPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $unDigest){throw 'Read-only normal window fixture changed.'}
            $present=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($regPath,$false)
            if($null -eq $present){throw 'Read-only normal window removed registration.'}
            try{if($present.GetValue('UninstallString') -cne $expectedString){throw 'Read-only normal window changed registration.'}}finally{$present.Dispose()}
            Write-Output 'HUB_SETUP_MILESTONE standard-owned-normal-window-no-removal'
        }
    }
    if ($ObserveConfirm) {
        . (Join-Path $PSScriptRoot 'confirm-state.ps1')
        $profile = Join-Path $env:APPDATA ('DiagnosticHub/profiles/' + $registration.installationId)
        $control = Join-Path $privateHome 'ConfirmControl'
        if (Test-Path -LiteralPath $control) { throw 'Owned control already exists.' }
        [void](New-Item -Path $control -ItemType Directory)
        [IO.File]::WriteAllText((Join-Path $control 'outside-control.txt'),'Hub Confirm external fixture.')
        # Map only same-run verified bundle files and the three bounded installation records.
        $expectedInstallFiles = [Collections.Generic.Dictionary[string,long]]::new([StringComparer]::OrdinalIgnoreCase)
        [long]$expectedInstallBytes = 0
        foreach ($entry in $release.files) {
            $length = [long]$entry.bytes
            if ($length -lt 0 -or $length -gt 2147483648) { throw 'Unexpected verified installer entry size.' }
            $expectedInstallFiles.Add($entry.path,$length)
            $expectedInstallBytes += $length
        }
        foreach ($record in @($releasePath,$recordPath)) {
            $recordItem = Get-Item -LiteralPath $record -Force -ErrorAction Stop
            if ($recordItem -isnot [IO.FileInfo] -or ($recordItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $recordItem.Length -le 0 -or $recordItem.Length -gt 131072) { throw 'Installed metadata is not bounded and ordinary.' }
            $expectedInstallFiles.Add($recordItem.Name,$recordItem.Length)
            $expectedInstallBytes += $recordItem.Length
        }
        # The setup transaction writes ownership separately from the release manifest.
        $ownerPath = Join-Path $install '.diagnostic-hub-ownership.json'
        $ownerItem = Get-Item -LiteralPath $ownerPath -Force -ErrorAction Stop
        if ($ownerItem -isnot [IO.FileInfo] -or ($ownerItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $ownerItem.Length -le 0 -or $ownerItem.Length -gt 16384) { throw 'Installed ownership record is not bounded and ordinary.' }
        $ownerRecord = Get-Content -LiteralPath $ownerPath -Raw | ConvertFrom-Json -ErrorAction Stop
        if ($ownerRecord.schemaVersion -ne 1 -or $ownerRecord.product -cne 'dev.diagnostichub.desktop' -or
            $ownerRecord.installationId -cne $registration.installationId -or
            -not [StringComparer]::OrdinalIgnoreCase.Equals($ownerRecord.root,$install) -or
            $ownerRecord.transactionId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$') { throw 'Installed ownership record did not bind.' }
        $expectedInstallFiles.Add($ownerItem.Name,$ownerItem.Length)
        $expectedInstallBytes += $ownerItem.Length
        $confirmState = @{Install=$install;Profile=$profile;RegPath=$regPath;Menu=(Join-Path $startMenu 'Diagnostic Hub');Desktop=$desktop;Control=$control;ExpectedRegistry=$expectations;ExpectedInstallFiles=$expectedInstallFiles;ExpectedInstallBytes=$expectedInstallBytes}
        Write-Output 'HUB_SETUP_MILESTONE owned-confirm-snapshot-started'
        $beforeConfirm = Get-ConfirmState @confirmState
        Write-Output 'HUB_SETUP_MILESTONE owned-confirm-snapshot-taken'
        try {
            $scopePath = Join-Path $PSScriptRoot 'hosted-scope.json'
            $scopeFile = Get-Item -LiteralPath $scopePath -Force -ErrorAction Stop
            if ($scopeFile -isnot [IO.FileInfo] -or ($scopeFile.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
                $scopeFile.Length -le 0 -or $scopeFile.Length -gt 1024 -or $HostedScopeDigest -cnotmatch '^[a-f0-9]{64}$' -or
                (Get-FileHash -LiteralPath $scopePath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $HostedScopeDigest) { throw 'Invalid hosted scope bytes.' }
            $scope = Get-Content -LiteralPath $scopePath -Raw | ConvertFrom-Json -ErrorAction Stop
            if ($scope.schema -ne 1 -or $scope.runner -cne 'github-hosted' -or $scope.os -cne 'Windows' -or $scope.arch -cne 'X64' -or $scope.attempt -cne '1' -or
                $scope.source -cne $Source -or $scope.accountSid -cne $AccountSid -or $scope.setupSha256 -cne $ExpectedSetup -or
                [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() -cne 'X64') { throw 'Invalid hosted scope identity.' }
            foreach ($pair in @(@('RUNNER_ENVIRONMENT',$scope.runner),@('RUNNER_OS',$scope.os),@('RUNNER_ARCH',$scope.arch),@('GITHUB_RUN_ATTEMPT',$scope.attempt))) {
                $observed = [Environment]::GetEnvironmentVariable($pair[0])
                if ($observed -and $observed -cne $pair[1]) { throw 'Runner environment conflicts with protected scope.' }
            }
        } catch {
            Write-Output 'HUB_CONFIRM_FAILURE phase=scope; reason=scope-refused'
            throw
        }
        Write-Output 'HUB_SETUP_MILESTONE owned-confirm-hosted-scope-bound'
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
                    if($errorObject.Message -cmatch '^(owned-no-click-scope|interactive-session|create-owned-job|launch-installed-uninstaller|assign-owned-job|resume-owned-launcher|event-budget|wait-owned-events|owned-confirm-text|owned-event-job-session|owned-live-process|owned-creation|owned-standard-event-token|mapped-installed-uninstaller|owned-parent-link|mapped-owned-relocation|retain-relocated-process|mapped-no-consent-probe|probe-single-worker|probe-descendant-system-powershell|probe-descendant-worker-other|probe-descendant-mapped-app|probe-descendant-other-powershell|probe-descendant-other-parent|probe-descendant-unclassified|probe-worker-parent|probe-worker-image|probe-request-content|owned-process-exit|continue-owned-event) \(Win32 [0-9]{1,10}\)$'){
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
    if($ObserveNormalWindow -and $appStderrCount -ne 0){throw 'Installed app emitted unexpected stderr.'}
    $record = @{removeAdmissionObserved=$true; removeExecuted=$removeObserved; removalRetentionVerified=$removeObserved; uninstallerSHA256=$unDigest; source=$Source; setupSHA256=$info.sha256; payloadManifestSHA256=$ExpectedManifest; setupExit=0; installObserved=$true; finishObserved=$true; payloadFiles=$m.files.Count; autoLaunch=$false; appLaunched=$true; installedAppSHA256=$byPath['Diagnostic Hub.exe'].sha256; setupStandard=$true; appStandard=$true; cleanAppExit=$true; releaseAcceptance=$false}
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
