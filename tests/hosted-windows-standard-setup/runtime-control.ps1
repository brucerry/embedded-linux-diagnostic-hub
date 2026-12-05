function Invoke-HubRuntimeOnly([string]$Root,[string]$ExpectedAppHash) {
    $ErrorActionPreference='Stop'
    $runtime=Join-Path $Root 'runtime-copy'
    $exe=Join-Path $runtime 'Diagnostic Hub.exe'
    $asar=Join-Path $runtime 'resources/app.asar'
    $checkAsar=Join-Path $Root 'fixture.asar'
    foreach($f in @($exe,$asar,$checkAsar)) {
        $i=Get-Item -LiteralPath $f -Force
        if($i.PSIsContainer -or ($i.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Control staged file refused.' }
    }
    if((Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant() -cne $ExpectedAppHash -or
       (Get-FileHash -LiteralPath $asar).Hash -cne (Get-FileHash -LiteralPath $checkAsar).Hash) { throw 'Control identity refused.' }
    $profile=Join-Path $env:APPDATA 'HubRuntimeOnlyControl'
    if(Test-Path -LiteralPath $profile) { throw 'Private runtime profile is not fresh.' }
    $s=[Diagnostics.ProcessStartInfo]::new($exe)
    $s.WorkingDirectory=$runtime
    $s.UseShellExecute=$false
    $s.RedirectStandardOutput=$true
    $s.RedirectStandardError=$true
    foreach($name in @('ELECTRON_ENABLE_LOGGING','ELECTRON_LOG_FILE','ELECTRON_RUN_AS_NODE','NODE_OPTIONS','NODE_PATH')){
        if($s.Environment.ContainsKey($name)){throw 'Runtime override refused.'}
    }
    $p=[Diagnostics.Process]::Start($s)
    if($null -eq $p){throw 'Runtime control not started.'}
    try {
        $stdout=[HubSetupCallbackCapture]::new($p.StandardOutput)
        $ob=[HubStderrObservation]::new()
        $stderr=[HubStderrClassifier]::Classify($p.StandardError,$ob,$p.Id)
        $timer=[Diagnostics.Stopwatch]::StartNew()
        do {
            $p.Refresh()
            if($p.HasExited -or $timer.ElapsedMilliseconds -gt 45000){throw 'Runtime control window not observed.'}
            if($p.MainWindowHandle -ne [IntPtr]::Zero -and $p.MainWindowTitle -match 'Diagnostic Hub'){break}
            Start-Sleep -Milliseconds 200
        } while ($true)
        Require-Standard $p $exe
        $ob.NoteCloseRequested()
        if(-not $p.CloseMainWindow() -or -not $p.WaitForExit(15000) -or $p.ExitCode -ne 0){throw 'Runtime control normal close not observed.'}
        $timer.Restart()
        do {
            if(@(Get-CimInstance Win32_Process -Filter "Name='Diagnostic Hub.exe'" -ErrorAction Stop).Count -eq 0){break}
            if($timer.ElapsedMilliseconds -gt 10000){throw 'Runtime-only helper did not retire.'}
            Start-Sleep -Milliseconds 200
        }while($true)
        if(-not $stdout.Completion.Wait(1500) -or -not $stderr.Wait(1500)){throw 'Diagnostic streams incomplete.'}
        $rows=@($stdout.FinalText() -split '\r?\n' | Where-Object { $_ -cmatch '^HUB_JS_WRITER (?:[0-9]|[1-5][0-9]|6[0-4]) (?:[0-9]|[1-5][0-9]|6[0-4]) (?:[0-9]|[1-5][0-9]|6[0-4]) [01] 1$' })
        if($rows.Count -ne 1){throw 'A single active JS writer receipt was not observed.'}
        Write-Output $rows[0]
        if(-not (Test-Path -LiteralPath $profile -PathType Container)){throw 'Runtime profile not observed.'}
        if((Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant() -cne $ExpectedAppHash -or
            (Get-FileHash -LiteralPath $asar).Hash -cne (Get-FileHash -LiteralPath $checkAsar).Hash){throw 'Control bytes changed.'}
        Write-Output ('HUB_RUNTIME_ONLY category=' + $stderr.Result + '; form=' + $ob.CharacterForm() + '; shape=' + $ob.Shape() + '; first=' + $ob.FirstReadTiming() + '; envelopes=' + $ob.LineEnvelopeFlags() + '; ipc=' + $ob.IpcRejectFlags())
        if ($stderr.Result -ceq 'overflow') { throw 'Diagnostic stderr exceeded the bound.' }
    } finally {
        if(-not $p.HasExited){$p.Kill($true);if(-not $p.WaitForExit(5000)){throw 'Runtime control process did not stop.'}}
        $p.Dispose()
    }
}
