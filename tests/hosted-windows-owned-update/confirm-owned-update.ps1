# Called only with state bound by check-owned-update.ps1, after staging the
# successor and independently measuring the retained baseline. No fake ACK.
function Invoke-HubConfirmOwnedUpdate {
    param(
        [Parameter(Mandatory)][hashtable]$Expected,
        [Parameter(Mandatory)][object]$Package,
        [Parameter(Mandatory)][string]$Installer,
        [Parameter(Mandatory)][string]$AckPath,
        [Parameter(Mandatory)][string]$RetainedPath,
        [Parameter(Mandatory)][scriptblock]$RequireStandardProcess,
        [Parameter(Mandatory)][scriptblock]$RequirePreservedStage,
        [Parameter(Mandatory)][scriptblock]$RequireCommittedOutcome
    )
    if(-not $IsWindows -or -not [Environment]::UserInteractive){throw 'Interactive Windows required.'}
    if(Test-Path -LiteralPath $AckPath){throw 'Boot acknowledgement exists before owned launch.'}
    & $RequirePreservedStage
    $exe=Join-Path $Expected.root 'Diagnostic Hub.exe'
    if($exe -ine $Expected.exe -or (Get-Digest $exe 536870912) -cne $Package.exeSHA256 -or
       (Get-Digest (Join-Path $Expected.root 'resources/app.asar') 536870912) -cne $Package.asarSHA256){
        throw 'Successor launch bytes changed.'
    }
    $launch=[Diagnostics.ProcessStartInfo]::new()
    $launch.FileName=$exe
    $launch.WorkingDirectory=$Expected.root
    $launch.UseShellExecute=$false
    $launch.RedirectStandardOutput=$true
    $launch.RedirectStandardError=$true
    foreach($key in @('ELECTRON_RUN_AS_NODE','PORTABLE_EXECUTABLE_FILE','PORTABLE_EXECUTABLE_DIR',
        'PORTABLE_EXECUTABLE_APP_FILENAME','ELECTRON_EXTRA_LAUNCH_ARGS','HUB_UI_RUNTIME_TRACE')){
        [void]$launch.Environment.Remove($key)
    }
    $app=[Diagnostics.Process]::Start($launch)
    if($null -eq $app){throw 'Successor did not start.'}
    try{
        $birth=$app.StartTime.ToFileTimeUtc()
        $stdout=[HubAppStreamPresence]::Read($app.StandardOutput)
        $stderr=[HubAppStreamPresence]::Read($app.StandardError)
        $clock=[Diagnostics.Stopwatch]::StartNew()
        do {
            $observed=Get-HubOwnedSuccessorObservation $app $birth $exe $RequireStandardProcess
            $ack=Read-HubHeldBootAck $AckPath
            if(Test-HubOwnedLiveAck $ack $Expected $observed){break}
            if($clock.ElapsedMilliseconds -ge 45000){throw 'Native window and product boot acknowledgement did not agree.'}
            Start-Sleep -Milliseconds 200
        }while($true)
        Write-Information 'HUB_OWNED_CONFIRM phase=live-successor-bound'
        $guard={
            param($action,$point)
            if($action -cne 'finalize'){throw 'Finalize guard requires Confirm action.'}
            $current=Get-HubOwnedSuccessorObservation $app $birth $exe $RequireStandardProcess
            if($point -cin @('before-start','before-review')){
                if(-not (Test-HubOwnedLiveAck (Read-HubHeldBootAck $AckPath) $Expected $current)){
                    throw 'Previously matched successor is no longer live.'
                }
                if(-not (Test-Path -LiteralPath $RetainedPath -PathType Container)){throw 'Previous copy is not retained before Confirm.'}
                & $RequirePreservedStage
            }else{
                if($null -eq $current -or (Test-Path -LiteralPath $RetainedPath) -or (Test-Path -LiteralPath $AckPath)){
                    throw 'Post-Confirm cleanup or successor liveness is unverified.'
                }
                & $RequireCommittedOutcome
            }
        }
        Invoke-HubOwnedWizard -Action finalize -Installer $Installer -InstallRoot $Expected.root -SetupHash $Package.setupSHA256 -RequireStandardProcess $RequireStandardProcess -RequireOperationState $guard
        if(-not $app.CloseMainWindow() -or -not $app.WaitForExit(15000) -or $app.ExitCode -ne 0){throw 'Successor did not close cleanly.'}
        $clock.Restart()
        do {
            $helpers=@(Get-CimInstance Win32_Process -Filter "Name='Diagnostic Hub.exe'" -ErrorAction Stop)
            if($helpers.Count -eq 0){break}
            if($clock.ElapsedMilliseconds -ge 10000){throw 'Successor helpers remain.'}
            Start-Sleep -Milliseconds 150
        }while($true)
        if(-not $stdout.Wait(1500) -or -not $stderr.Wait(1500) -or $stdout.Result -ceq 'overflow' -or
            $stderr.Result -cne 'empty'){throw 'Successor stream evidence failed.'}
        & $RequireCommittedOutcome
        Write-Information 'HUB_OWNED_CONFIRM phase=committed-and-closed'
        return @{
            pid=$observed.pid; processCreationMs=$observed.creationMs; productVersion=$observed.productVersion
            visible=$observed.visible; standardUser=$observed.standard
            installationId=$ack.installationId; transactionId=$ack.transactionId
            manifestSHA256=$ack.manifestSHA256; acknowledgementSource=$ack.source
            exitCode=$app.ExitCode; remainingApplicationProcesses=$helpers.Count
        }

    }finally{
        if(-not $app.HasExited){$app.Kill($true); if(-not $app.WaitForExit(5000)){throw 'Owned successor did not retire.'}}
        $app.Dispose()
    }
}
