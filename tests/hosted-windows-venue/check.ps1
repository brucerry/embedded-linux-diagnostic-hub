$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_ARCH -ne 'X64' -or $env:GITHUB_ACTIONS -cne 'true') {
    throw 'Use a disposable GitHub-hosted Windows x64 runner.'
}
if (-not [Environment]::UserInteractive) { throw 'Runner has no interactive desktop for this observer.' }
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'observer.cs')
$title = 'Hub-Test-' + [guid]::NewGuid().ToString('N')
$psi = [Diagnostics.ProcessStartInfo]::new()
$psi.FileName = Join-Path $PSHOME 'pwsh.exe'
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
foreach ($arg in @('-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-File', (Join-Path $PSScriptRoot 'fixture.ps1'), $title)) {
    $psi.ArgumentList.Add($arg)
}
$p = [Diagnostics.Process]::Start($psi)
if ($null -eq $p) { throw 'No owned fixture process returned.' }
try {
    $ownedPid = $p.Id
    $start = $p.StartTime.ToFileTimeUtc()
    $retained = $p.SafeHandle
    if ($retained.IsInvalid -or $retained.IsClosed) { throw 'Cannot retain fixture identity.' }
    $output = $p.StandardOutput.ReadToEndAsync()
    $errors = $p.StandardError.ReadToEndAsync()
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    $win = [IntPtr]::Zero
    do {
        if ($p.HasExited -or $deadline.ElapsedMilliseconds -ge 12000) { throw 'No observed owned fixture window.' }
        $win = [HubFixtureWindow]::Find($ownedPid, $title)
        if ($win -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 80 }
    } while ($win -eq [IntPtr]::Zero)
    if ([HubFixtureWindow]::CloseFixture($win, $ownedPid, $title + 'x')) { throw 'Wrong title unexpectedly accepted.' }
    if ([HubFixtureWindow]::CloseFixture($win, 0, $title)) { throw 'Wrong process unexpectedly accepted.' }
    if ($p.HasExited -or $p.StartTime.ToFileTimeUtc() -ne $start -or [HubFixtureWindow]::Find($ownedPid, $title) -ne $win) { throw 'Fixture process/window identity changed.' }
    if (-not [HubFixtureWindow]::CloseFixture($win, $ownedPid, $title)) { throw 'Owned normal close request refused.' }
    if (-not $p.WaitForExit(5000) -or $p.ExitCode -ne 0) { throw 'Fixture did not exit naturally.' }
    if (-not $output.Wait(1000) -or -not $errors.Wait(1000) -or $output.Result.Trim() -cne 'FIXTURE_CLOSED_NORMALLY' -or $errors.Result.Length -ne 0) { throw 'Fixture exit and pipe evidence incomplete.' }
    if ([HubFixtureWindow]::Find($ownedPid, $title) -ne [IntPtr]::Zero) { throw 'Fixture window was not retired.' }
    Write-Output '::notice title=Owned Windows fixture venue::{"visibleOwnedWindow":true,"wrongTitleRefused":true,"wrongProcessRefused":true,"normalClose":true,"exitCode":0,"stdoutEof":true,"stderrEof":true,"fixtureOnly":true,"installerExecuted":false,"releaseAcceptance":false}'
} finally {
    # The fixture has its own bounded timer. A forced kill never counts as normal closure.
    if (-not $p.HasExited) { [void]$p.WaitForExit(20000) }
    $p.Dispose()
}
