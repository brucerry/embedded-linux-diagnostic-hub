param([Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Source,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedManifest)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_ARCH -cne 'X64' -or $env:GITHUB_ACTIONS -cne 'true' -or -not [Environment]::UserInteractive) {
    throw 'Require a disposable, interactive GitHub-hosted x64 Windows runner.'
}
$file = Join-Path $PWD 'release/Diagnostic-Hub-Windows-x64-Setup.exe'
$infoPath = $file + '.info.json'
$metaItem = Get-Item -LiteralPath $infoPath
if ($metaItem.Length -le 0 -or $metaItem.Length -gt 2048 -or ($metaItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Descriptor bound failed.' }
$info = Get-Content -LiteralPath $infoPath -Raw | ConvertFrom-Json
if ($info.commit -cne $Source -or $info.version -cne '0.6.0' -or $info.asset -cne 'Diagnostic-Hub-Windows-x64-Setup.exe' -or $info.sha256 -cnotmatch '^[a-f0-9]{64}$' -or $info.payloadManifestSHA256 -cne $ExpectedManifest) { throw 'Incorrect Setup identity.' }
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
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'observer.cs')
$psi = [Diagnostics.ProcessStartInfo]::new()
$psi.FileName = $setup
$psi.WorkingDirectory = $root
$psi.UseShellExecute = $false
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$p = [Diagnostics.Process]::Start($psi)
if ($null -eq $p) { throw 'Setup process did not start.' }
try {
    $pidOwned = $p.Id
    $startTime = $p.StartTime.ToFileTimeUtc()
    $retained = $p.SafeHandle
    if ($retained.IsInvalid -or $retained.IsClosed) { throw 'Setup process identity unavailable.' }
    $out = $p.StandardOutput.ReadToEndAsync()
    $err = $p.StandardError.ReadToEndAsync()
    function Wait-SetupStep([IntPtr]$Owner, [bool]$Warning) {
        $timer = [Diagnostics.Stopwatch]::StartNew()
        $phase = if ($Warning) { 'abort-warning' } else { 'welcome' }
        # NSIS initializes and extracts the entire solid payload before showing Welcome.
        $budget = if ($Warning) { 12000 } else { 45000 }
        $seen = [Collections.Generic.List[string]]::new()
        $observation = 'not-yet-sampled'
        do {
            if ($p.HasExited) { throw ('Setup exited before ' + $phase + '; exit=' + $p.ExitCode) }
            if ($p.StartTime.ToFileTimeUtc() -ne $startTime) { throw 'Setup process identity changed.' }
            if ($timer.ElapsedMilliseconds -ge $budget) { throw ('Owned Setup ' + $phase + ' unconfirmed: ' + $observation) }
            $window = [HubWelcomeCancel]::Find($pidOwned, $Owner)
            if ($window -eq [IntPtr]::Zero) {
                $observation = [HubWelcomeCancel]::RootObservation($pidOwned, $Owner)
            } else {
                $observation = [HubWelcomeCancel]::StepObservation($window, $Owner, $pidOwned, $Warning)
            }
            if (-not $seen.Contains($observation) -and $seen.Count -lt 16) {
                $seen.Add($observation)
                [Console]::WriteLine('setup-observer ' + $phase + ' ' + $observation + ' after-ms=' + $timer.ElapsedMilliseconds)
            }
            if ($observation -ceq 'confirmed') { return $window }
            Start-Sleep -Milliseconds 100
        } while ($true)
    }
    $wizard = Wait-SetupStep ([IntPtr]::Zero) $false
    if (-not [HubWelcomeCancel]::CancelOnly($wizard, [IntPtr]::Zero, $pidOwned, $false)) { throw 'Welcome Cancel refused.' }
    $warning = Wait-SetupStep $wizard $true
    if (-not [HubWelcomeCancel]::CancelOnly($warning, $wizard, $pidOwned, $true)) { throw 'Confirm cancel refused.' }
    if (-not $p.WaitForExit(10000) -or $p.ExitCode -ne 1) { throw 'Setup did not exit with the expected NSIS cancellation status.' }
    if (-not $out.Wait(1000) -or -not $err.Wait(1000) -or $out.Result.Length -ne 0 -or $err.Result.Length -ne 0) { throw 'Unexpected Setup output or incomplete pipe closure.' }
    if ([HubWelcomeCancel]::Find($pidOwned, [IntPtr]::Zero) -ne [IntPtr]::Zero) { throw 'Setup window remained.' }
    Require-NoHubInstallation
    Require-SetupIdentity $file
    Require-SetupIdentity $setup
    $record = @{source=$Source; setupSHA256=$info.sha256; setupBytes=$info.bytes; payloadManifestSHA256=$ExpectedManifest; welcomeObserved=$true; cancelWarningObserved=$true; cancelConfirmed=$true; installerExit=1; installAttempted=$false; checkedInstallPathsAbsent=$true; releaseAcceptance=$false}
    Write-Output ('::notice title=Windows Setup welcome and cancel::' + ($record | ConvertTo-Json -Compress))
} finally {
    $p.Dispose()
}
