. (Join-Path $PSScriptRoot 'retention.ps1')
. (Join-Path $PSScriptRoot 'result.ps1')
function Invoke-HubOwnedNormalRemoval {
    param([string]$PrivateHome,[string]$Install,[string]$InstallationId,
          [string]$AccountSid,[string]$ScopeDigest,[long]$UninstallerBytes,[string]$UninstallerDigest,
          [int]$AppStderrCount,[Func[bool]]$ScopeGuard,[Func[bool]]$LaunchGuard)
    if(-not $IsWindows -or $null -eq $ScopeGuard -or $null -eq $LaunchGuard -or
       $env:HUB_HOSTED_CONFIRM_MODE -or $AppStderrCount -ne 0 -or
       $ScopeDigest -cnotmatch '^[0-9a-f]{64}$' -or $UninstallerDigest -cnotmatch '^[0-9a-f]{64}$' -or
       $InstallationId -cnotmatch '^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$' -or
       [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $AccountSid -or -not $ScopeGuard.Invoke()){
        throw 'Owned removal scope refused.'
    }
    $ownedHome=Assert-PlainRetentionDirectory $PrivateHome
    if([IO.Path]::GetFileName($ownedHome) -cnotmatch '^Hub-CI-owned-[0-9a-f]{32}$' -or
       -not [StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetDirectoryName($ownedHome),$env:USERPROFILE)){
        throw 'Disposable account root refused.'
    }
    $registry='Software\Microsoft\Windows\CurrentVersion\Uninstall\DiagnosticHub-' + $InstallationId
    if((Get-ExactOwnedInstallPresence $ownedHome $Install) -cne 'present' -or
       (Get-OwnedUninstallRegistryPresence $AccountSid $registry) -cne 'present'){
       throw 'Pre-removal install or registration absent.'
    }
    $profile=Assert-PlainRetentionDirectory (Join-Path $env:APPDATA ('DiagnosticHub/profiles/'+$InstallationId))
    $fixture=[Guid]::NewGuid().ToString('N')
    $control=Join-Path $ownedHome ('RemovalRetention-'+$fixture)
    $temp=Join-Path $ownedHome ('hub-normal-uninstall-'+$fixture)
    foreach($d in @($control,$temp)){
        if(Test-Path -LiteralPath $d){throw 'Disposable child path already exists.'}
        [void](New-Item -Path $d -ItemType Directory -ErrorAction Stop)
    }
    New-HubOwnedRetentionMarkers $profile $control $fixture
    $baseline=Get-HubOwnedRetainedContent $profile $control
    $baseline.Install='present';$baseline.Registry='present'
    $priorTemp=$env:TEMP; $priorTmp=$env:TMP; $child=$null; $job=$null
    try {
        $env:TEMP=$temp; $env:TMP=$temp
        $job=[HubNormalUninstallJob]::Start($Install,$temp,$LaunchGuard)
        $clock=[Diagnostics.Stopwatch]::StartNew()
        [uint32]$stages=0; [uint32]$surface=0; [uint32]$shape=0
        $observe=[Func[Microsoft.Win32.SafeHandles.SafeProcessHandle,long,IntPtr,string,string]]{
            param($handle,$created,$dialog,$root)
            [HubBoundedConfirmQuery]::Run($handle,$created,$dialog,$root)
        }
        do {
            $seen=[HubNormalUninstallWitness]::ObserveConfirm($job,$temp,$Install,$AccountSid,$UninstallerBytes,$UninstallerDigest,$observe,[ref]$stages,[ref]$surface,[ref]$shape)
            if($seen -cne 'pending' -or $job.Empty){break}
            Start-Sleep -Milliseconds 200
        }while($clock.ElapsedMilliseconds -lt 42000)
        if($seen -cnotin @('page-matched','page-matched-readonly-structure')){throw 'Normal confirmation was not verified.'}
        $child=[HubRetainedUninstallChild]::TryAcquire($job,$temp,$AccountSid,$UninstallerBytes,$UninstallerDigest,$ScopeGuard)
        if($null -eq $child){throw 'Could not pin exact owned uninstaller child.'}
        $bound=[Func[bool]]{return ($ScopeGuard.Invoke() -and $child.IsOwnedLive())}
        $exact=[Func[IntPtr,long,IntPtr,string,bool]]{
            param($raw,$creation,$dialog,$root)
            if($raw -ne $child.Handle -or $creation -ne $child.Creation -or -not $bound.Invoke()){return $false}
            return $child.ObservePinnedConfirm($dialog,$root,$observe) -ceq 'page-matched'
        }
        $remove=[HubHostedNormalConfirm]::new()
        $null=$remove.ClickReviewedUninstall($child.Handle,$child.Creation,$Install,$exact,$bound)
        $safeStage=$remove.Stage
        if ($safeStage -cnotmatch '^(scope|wizard|inner|button-identity|caption-transport-refused|caption-empty|caption-boundary|caption-known-remove|caption-known-next|caption-known-non-remove|caption-other|page-text|scope-recheck|wizard-recheck|latch|ready-no-click)$') { throw 'Normal remove action refused; no retry.' }
        throw ('Normal Confirm read-only witness: '+$safeStage)
        $clock.Restart()
        do {
            if($job.Empty){throw 'Uninstaller exited before Finish.'}
            $finishWindow=[HubFinishWitness]::Find($child.Handle,$bound)
            if($finishWindow -ne [IntPtr]::Zero){break}
            Start-Sleep -Milliseconds 200
        }while($clock.ElapsedMilliseconds -lt 95000)
        if($finishWindow -eq [IntPtr]::Zero){throw 'Normal Finish not verified.'}
        $afterState=[Func[bool]]{
            return ((Get-ExactOwnedInstallPresence $ownedHome $Install) -ceq 'absent' -and
                (Get-OwnedUninstallRegistryPresence $AccountSid $registry) -ceq 'absent' -and
                (Test-HubOwnedRetainedContent $baseline (Get-HubOwnedRetainedContent $profile $control)))
        }
        $finish=[HubFinishWitness+OwnedFinishAction]::new()
        if(-not $finish.ClickOnce($child.Handle,$true,$bound,$afterState)){throw 'Normal Finish action refused; no retry.'}
        $clock.Restart()
        while(-not $job.Empty -and $clock.ElapsedMilliseconds -lt 12000){Start-Sleep -Milliseconds 200}
        if(-not $job.Empty -or -not $child.ExitedCleanly() -or
           $job.ObserveEmptyExit() -cnotmatch '^launcher=0x00000000; members=[1-9][0-9]?$' -or -not $afterState.Invoke()){
            throw 'Post-exit removal or retention not verified.'
        }
        $after=Get-HubOwnedRetainedContent $profile $control
        $after.Install='absent';$after.Registry='absent'
        $receipt=@{ScopeDigest=$ScopeDigest;UninstallerDigest=$UninstallerDigest;AccountSid=$AccountSid;
            StandardToken=$true;Stages=@('Confirm','Remove','Finish');ExitCode=0;AllOwnedProcessesExited=$true}
        Confirm-OwnedRemovalResult $ScopeDigest $UninstallerDigest $AccountSid $receipt $baseline $after
    } finally {
        try{if($null -ne $child){$child.Dispose()};if($null -ne $job){$job.Dispose()}}
        finally{$env:TEMP=$priorTemp;$env:TMP=$priorTmp}
    }
}
