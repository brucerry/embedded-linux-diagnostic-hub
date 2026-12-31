# Called inside the protected, disposable-standard-account controller only.
function Invoke-HubOwnedWizard {
    param(
        [Parameter(Mandatory)][ValidateSet('baseline','update','finalize','rollback')][string]$Action,
        [Parameter(Mandatory)][string]$Installer,
        [Parameter(Mandatory)][string]$InstallRoot,
        [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$SetupHash,
        [Parameter(Mandatory)][scriptblock]$RequireStandardProcess,
        [Parameter(Mandatory)][scriptblock]$RequireOperationState
    )
    if (-not $IsWindows -or -not [Environment]::UserInteractive) { throw 'Interactive Windows required.' }
    $setup=Get-Item -LiteralPath $Installer -Force
    if ($setup.PSIsContainer -or ($setup.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $setup.Name -cne 'Diagnostic-Hub-Windows-x64-Setup.exe') { throw 'Invalid owned installer.' }
    $root=[IO.Path]::GetFullPath($InstallRoot)
    $parent=[IO.Path]::GetDirectoryName($root)
    if ($root -cnotmatch '^[A-Za-z]:\\[A-Za-z0-9_.\\-]+$' -or
        [IO.Path]::GetFileName($root) -cne 'App' -or
        [IO.Path]::GetFileName($parent) -cnotmatch '^Hub-CI-owned-[a-f0-9]{32}$' -or
        [IO.Path]::GetDirectoryName($parent) -ine [Environment]::GetFolderPath('UserProfile')) {
        throw 'Wizard target not owned by this disposable profile.'
    }
    # Verify owned transaction and same account immediately before opening and before Review.
    & $RequireOperationState $Action 'before-start'
    $hold=[IO.File]::Open($setup.FullName,'Open','Read','Read')
    $p=$null
    try {
        if ($hold.Length -le 0 -or $hold.Length -gt 268435456 -or
          [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($hold)).ToLowerInvariant() -cne $SetupHash) {
            throw 'Installer changed before wizard activation.'
        }
        $launch=[Diagnostics.ProcessStartInfo]::new()
        $launch.FileName=$setup.FullName
        $launch.Arguments='/NOLAUNCH /D='+$root
        $launch.WorkingDirectory=$setup.DirectoryName
        $launch.UseShellExecute=$false
        $launch.RedirectStandardOutput=$true
        $launch.RedirectStandardError=$true
        $p=[Diagnostics.Process]::Start($launch)
        if ($null -eq $p) { throw 'Wizard failed to start.' }
        $pidOwned=$p.Id
        $created=$p.StartTime.ToFileTimeUtc()
        & $RequireStandardProcess $p $setup.FullName
        $out=[HubAppStreamPresence]::Read($p.StandardOutput)
        $err=[HubAppStreamPresence]::Read($p.StandardError)
        $review=[IntPtr]::Zero
        $lastWitness=""
        foreach($stage in @('welcome','location','options','review','finish')){
            $clock=[Diagnostics.Stopwatch]::StartNew()
            $done=$false
            do {
                if($p.HasExited -or $p.StartTime.ToFileTimeUtc() -ne $created){ throw "Wizard retired early at $stage." }
                & $RequireStandardProcess $p $setup.FullName
                $w=if($stage -ceq 'finish'){$review}elseif($Action -ceq 'baseline'){
                    [HubHostedBaselineInstall]::Find($pidOwned)
                }else{[HubHostedInstall]::Find($pidOwned)}
                if($w -ne [IntPtr]::Zero){
                    if($Action -ceq 'baseline'){
                        if($stage -ceq 'options' -and [HubHostedBaselineInstall]::MenuOff($w,$pidOwned) -ne 1){ }
                        elseif($stage -ceq 'finish'){$done=[HubHostedBaselineInstall]::AdvanceBoundFinish($w,$pidOwned,$root)}
                        elseif($stage -ceq 'review'){
                            if([HubHostedBaselineInstall]::Ready($w,$pidOwned,$stage,$root)){
                                & $RequireOperationState $Action 'before-review'
                                $done=[HubHostedBaselineInstall]::Advance($w,$pidOwned,$stage,$root)
                            }
                        }else{$done=[HubHostedBaselineInstall]::Advance($w,$pidOwned,$stage,$root)}
                    }elseif($stage -cin @('options','review','finish')){
                        $observer=[HubHostedInstall]
                        $op=$Action.Substring(0,1).ToUpperInvariant()+$Action.Substring(1)
                        $name=switch -CaseSensitive ($stage){
                            'options'{'Select'+$op+'Option'}
                            'review'{'Advance'+$op+'Review'}
                            'finish'{'Advance'+$op+'Finish'}
                        }
                        $method=$observer.GetMethod($name)
                        if($null -eq $method){throw 'Missing phase-specific observer.'}
                        if($stage -ceq 'options'){
                            if($method.Invoke($null,@($w,$pidOwned))){
                                $done=[HubHostedInstall]::Advance($w,$pidOwned,$stage,$root)
                            }
                        }elseif($stage -ceq 'review'){
                            $ready=$observer.GetMethod($op+'ReviewReady')
                            if($null -eq $ready){throw 'Missing exact Review predicate.'}
                            if($ready.Invoke($null,@($w,$pidOwned,$root))){
                                & $RequireOperationState $Action 'before-review'
                                $done=$method.Invoke($null,@($w,$pidOwned,$root))
                            }
                        }else{$done=$method.Invoke($null,@($w,$pidOwned,$root))}
                    }else{$done=[HubHostedInstall]::Advance($w,$pidOwned,$stage,$root)}
                    if($done -and $stage -ceq 'review'){$review=$w}
                }
                if($Action -ceq 'update' -and $stage -ceq 'finish' -and -not $done){
                    $witness=[HubHostedInstall]::ObserveUpdateFinish($review,$pidOwned,$root)
                    if($witness -cne $lastWitness){
                        Write-Information "HUB_OWNED_UPDATE_FINISH observation=$witness"
                        $lastWitness=$witness
                    }
                    if($witness.StartsWith('owned-modal:',[StringComparison]::Ordinal)){throw 'Owned Update worker refused after Review.'}
                }
                if(-not $done){Start-Sleep -Milliseconds 150}
            }while(-not $done -and $clock.ElapsedMilliseconds -lt 65000)
            if(-not $done){throw "Bound window did not confirm $stage."}
            Write-Information "HUB_OWNED_WIZARD action=$Action; stage=$stage"
        }
        if(-not $p.WaitForExit(15000) -or $p.ExitCode -ne 0 -or -not $out.Wait(1500) -or -not $err.Wait(1500) -or
           $out.Result -ceq 'overflow' -or $err.Result -cne 'empty') { throw 'Wizard exit or stream evidence failed.' }
        & $RequireOperationState $Action 'after-exit'
    }finally{
        if($null -ne $p){
            if(-not $p.HasExited){$p.Kill($true); if(-not $p.WaitForExit(5000)){throw 'Owned wizard did not retire.'}}
            $p.Dispose()
        }
        $hold.Dispose()
    }
}
