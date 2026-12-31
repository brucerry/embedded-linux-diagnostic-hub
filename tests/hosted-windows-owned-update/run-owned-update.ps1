param([Parameter(Mandatory)][string]$Workspace,[Parameter(Mandatory)][ValidateSet('confirm','rollback')][string]$OutcomeMode)
$ErrorActionPreference='Stop'
if(-not $IsWindows -or -not [Environment]::UserInteractive -or $env:GITHUB_ACTIONS -cne 'true' -or
   $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_ARCH -cne 'X64' -or
   $env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or $env:GITHUB_EVENT_NAME -cne 'push' -or
   $env:GITHUB_REF -cnotmatch '^refs/(tags/v0[.]6[.]0|heads/ci/v060-integrated-[a-z0-9-]+)$' -or
   $env:GITHUB_RUN_ATTEMPT -cne '1' -or $OutcomeMode -cne 'confirm'){
    throw 'Require the isolated hosted Windows native-update push.'
}
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'TargetToken.cs')
Add-Type -LiteralPath (Join-Path $PSScriptRoot '../hosted-windows-setup/InstallerJob.cs')
$jobObserver=$null
$workspace=[IO.Path]::GetFullPath($Workspace)
$measured=@(& node (Join-Path $PSScriptRoot 'measure-update-pair.mjs') $workspace)
if($LASTEXITCODE -ne 0 -or $measured.Count -ne 1 -or $measured[0].Length -gt 3000){throw 'Pair verification failed.'}
$pair=$measured[0] | ConvertFrom-Json
if($pair.successor.commit -cne $env:HUB_WINDOWS_SETUP_COMMIT -or
   $pair.successor.setupSHA256 -cne $env:HUB_WINDOWS_SETUP_SHA256 -or
   $pair.successor.payloadSHA256 -cne $env:HUB_WINDOWS_PAYLOAD_SHA256){throw 'Frozen successor changed before native update.'}
$asset='Diagnostic-Hub-Windows-x64-Setup.exe'
function Copy-Checked([string]$From,[string]$To,[string]$Digest){
    $before=Get-Item -LiteralPath $From -Force
    if($before.PSIsContainer -or $before.Length -le 0 -or $before.Length -gt 268435456 -or
       ($before.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Invalid private staging input.'}
    if((Get-FileHash -LiteralPath $From).Hash.ToLowerInvariant() -cne $Digest){throw 'Unexpected source digest.'}
    Copy-Item -LiteralPath $From -Destination $To
    if((Get-FileHash -LiteralPath $To).Hash.ToLowerInvariant() -cne $Digest){throw 'Private staging copy changed.'}
}
$accountName = 'hubs' + [Guid]::NewGuid().ToString('N').Substring(0,12)
$password = [Security.SecureString]::new()
$random = [Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
foreach ($c in ('Aa5!' + [Convert]::ToBase64String($random)).ToCharArray()) { $password.AppendChar($c) }
[Array]::Clear($random,0,$random.Length)
$password.MakeReadOnly()
$account = $null
$owned = $null
$root = $null
$rootCreated = $false
$passed = $false
$updateRecord=$null
$stage = 'account-create'
try {
    $account = New-LocalUser -Name $accountName -Password $password -Description 'Disposable Hub standard-user installer test' -AccountExpires ((Get-Date).AddMinutes(24))
    if ($null -eq $account -or $account.Name -cne $accountName -or -not $account.SID) { throw 'Owned disposable account not confirmed.' }
    $accountSid = $account.SID.Value
    $stage = 'private-staging'
    $root = Join-Path $env:ProgramData ('HubCI-' + [Guid]::NewGuid().ToString('N'))
    if (Test-Path -LiteralPath $root) { throw 'Private staging slot exists.' }
    $rootItem = New-Item -Type Directory -Path $root
    $rootCreated = $true
    if ($rootItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Private staging root is aliased.' }
    $acl = Get-Acl -LiteralPath $root
    $acl.SetAccessRuleProtection($true,$false)
    $observerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    foreach ($principal in @($observerSid,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'),$account.SID)) {
        $rights = if ($principal -eq $account.SID) { 'ReadAndExecute' } else { 'FullControl' }
        $rule = [Security.AccessControl.FileSystemAccessRule]::new($principal,$rights,'ContainerInherit,ObjectInherit','None','Allow')
        $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $root -AclObject $acl
    $pairPath=Join-Path $root 'measured-pair.json'
    [IO.File]::WriteAllText($pairPath,$measured[0],[Text.UTF8Encoding]::new($false))
    $pairHash=(Get-FileHash -LiteralPath $pairPath).Hash.ToLowerInvariant()
    foreach($lane in @('fixture','candidate')){
        $target=Join-Path $root $lane
        [void][IO.Directory]::CreateDirectory($target)
        $package=if($lane -ceq 'fixture'){$pair.baseline}else{$pair.successor}
        $release=Join-Path $workspace ($lane+'/release')
        Copy-Checked (Join-Path $release $asset) (Join-Path $target $asset) $package.setupSHA256
        Copy-Checked (Join-Path $release 'win-unpacked/diagnostic-hub-setup-payload.json') (Join-Path $target 'manifest.json') $package.payloadSHA256
    }
    foreach($name in @('check-owned-update.ps1','TargetToken.cs','CallbackCapture.cs','baseline-observer.cs','upgrade-observer.cs','invoke-owned-wizard.ps1','SuccessorWindow.cs','confirm-ack.ps1','read-live-ack.ps1','confirm-owned-update.ps1')){
        $inputPath=Join-Path $PSScriptRoot $name
        Copy-Checked $inputPath (Join-Path $root $name) (Get-FileHash -LiteralPath $inputPath).Hash.ToLowerInvariant()
    }
    $stage = 'credentialed-launch'
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = [IO.Path]::GetFullPath((Join-Path $PSHOME 'pwsh.exe'))
    $start.WorkingDirectory = $root
    $start.UseShellExecute = $false
    $start.UserName = $accountName
    $start.Domain = $env:COMPUTERNAME
    $start.Password = $password
    $start.LoadUserProfile = $true
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    foreach ($arg in @('-NoLogo','-NoProfile','-NonInteractive','-STA','-File',(Join-Path $root 'check-owned-update.ps1'),'-AccountSid',$accountSid,'-PairHash',$pairHash,'-OutcomeMode',$OutcomeMode)) { $start.ArgumentList.Add($arg) }
    $bound = $start.FileName.Length + 2
    foreach ($arg in $start.ArgumentList) { $bound += $arg.Length + 3 }
    if ($bound -gt 900 -or $root -cnotmatch '^[A-Za-z]:\\[A-Za-z0-9_.\\-]+$') { throw 'Bounded credentialed launch refused.' }
    $owned = [Diagnostics.Process]::Start($start)
    if ($null -eq $owned -or $owned.SafeHandle.IsInvalid -or $owned.SafeHandle.IsClosed) { throw 'Owned test process unavailable.' }
    $out = $owned.StandardOutput.ReadToEndAsync()
    $err = $owned.StandardError.ReadToEndAsync()
    $stage = 'controller-token'
    $state = [HubHostedTargetToken]::Observe($owned)
    if ($state.pid -ne $owned.Id -or $state.image -ine $start.FileName -or $state.token.userSid -cne $accountSid -or
        $state.token.isElevated -or $state.token.hasAdministratorsSid -or $state.token.elevationType -ne 1 -or
        $state.token.integrityRid -ne 8192) { throw 'Controller process is not the selected standard account.' }
    $stage='containment'
    $jobObserver=[HubInstallerJob]::new($owned)
    $controller=$owned.Id
    $birth=$owned.StartTime.ToUniversalTime().Ticks.ToString()
    $owned.StandardInput.WriteLine('BEGIN '+$env:GITHUB_SHA)
    $owned.StandardInput.Close()
    $stage = 'child-install-launch-exit'
    if (-not $owned.WaitForExit(735000) -or -not $out.Wait(3000) -or -not $err.Wait(3000)) { throw 'Standard account trial exceeded its time bound.' }
    if ($out.Result.Length -gt 16384 -or $err.Result.Length -gt 16384) { throw 'Standard account trial output exceeded its bound.' }
    foreach($line in ($out.Result -split '\r?\n')){
        if($line -cmatch '^HUB_OWNED_WIZARD action=(baseline|update|finalize|rollback); stage=(welcome|location|options|review|finish)$'){Write-Output $line}
        if($line -cmatch '^HUB_OWNED_UPDATE_FINISH observation=(?:review-handle-changed|root-missing|root-ambiguous|root-enumeration-failed|modal-enumeration-failed|modal-ambiguous|root-disabled-without-modal|options|location-still-visible|review-still-visible|finish-identity-visible|finish-path-not-observed|finish-heading-not-observed|update-review-still-visible|finish-button-without-identity|working-or-unclassified|owned-modal:(?:elevated-user|worker-no-result|location-refused|payload-refused|review-token-refused|installed-copy-busy|became-active|initial-journal-refused|unexpected-initial-material|space-refused|uninstaller-refused|installed-identity-refused|destination-refused|registration-refused|worker-busy|unclassified))$'){Write-Output $line}
        if($line -cmatch '^HUB_OWNED_CONFIRM phase=(live-successor-bound|committed-and-closed)$'){Write-Output $line}
    }
    $witness='HUB_WINDOWS_UPDATE_OUTCOME mode='+$OutcomeMode+'; exact-app=true; profile-preserved=true'
    if($owned.ExitCode -ne 0 -or $err.Result.Length -ne 0 -or
        @($out.Result -split '\r?\n' | Where-Object {$_ -ceq $witness}).Count -ne 1){
        throw 'Exact native outcome receipt missing.'
    }
    $stage='read-back-native-case'
    $prefix='HUB_WINDOWS_UPDATE_RECORD '
    $records=@($out.Result -split '\r?\n' | Where-Object {$_.StartsWith($prefix,[StringComparison]::Ordinal)})
    if($records.Count -ne 1 -or $records[0].Length -gt 10000){throw 'Bounded native update record missing.'}
    $updateRecord=$records[0].Substring($prefix.Length) | ConvertFrom-Json -AsHashtable
    if($updateRecord.schemaVersion -ne 1 -or $updateRecord.mode -cne $OutcomeMode -or
       $updateRecord.protectedPairSHA256 -cne $pairHash -or
       $updateRecord.pending.phase -cne 'candidate-active' -or
       $updateRecord.pending.journalSHA256 -cnotmatch '^[a-f0-9]{64}$' -or
       $updateRecord.profileCanaryBeforeSHA256 -cnotmatch '^[a-f0-9]{64}$' -or
       $updateRecord.profileCanaryBeforeSHA256 -cne $updateRecord.profileCanaryAfterSHA256){
        throw 'Native update record disagrees with authenticated controller facts.'
    }
    foreach($slot in @('baseline','predecessor','candidate','final')){
        $read=$updateRecord[$slot]
        $expected=if($slot -cin @('baseline','predecessor')){$pair.baseline}else{$pair.successor}
        if($read.version -cne $expected.version -or $read.sourceCommit -cne $expected.commit -or
           $read.exeSHA256 -cne $expected.exeSHA256 -or $read.asarSHA256 -cne $expected.asarSHA256 -or
           $read.payloadSHA256 -cne $expected.payloadSHA256 -or $read.installedMembers -ne ($expected.payloadMembers+2) -or
           $read.digest -cnotmatch '^[a-f0-9]{64}$' -or $read.id -cne $updateRecord.baseline.id){
            throw 'Read-back installation differs from the selected baseline or candidate.'
        }
    }
    $live=$updateRecord.liveSuccessor
    if($updateRecord.pending.oldDigest -cne $updateRecord.predecessor.digest -or
       $updateRecord.pending.candidateDigest -cne $updateRecord.final.digest -or
       $live.manifestSHA256 -cne $updateRecord.final.digest -or $live.transactionId -cne $updateRecord.final.tx -or
       $live.installationId -cne $updateRecord.final.id -or $live.visible -ne $true -or $live.standardUser -ne $true -or
       $live.exitCode -ne 0 -or $live.remainingApplicationProcesses -ne 0){
        throw 'The live successor, native closure, and final installed state disagree.'
    }
    $stage='tree-retirement'
    $total=$jobObserver.Join(3)
    $passed=$true
} catch {
    $inner = $_.Exception
    $nativeCode = 'unknown'
    for ($depth=0; $null -ne $inner -and $depth -lt 8; $depth++) {
        if ($inner -is [ComponentModel.Win32Exception]) { $nativeCode = $inner.NativeErrorCode; break }
        $inner = $inner.InnerException
    }
    Write-Output ('::error title=Hub hosted standard-user Setup::stage=' + $stage + '; nativeCode=' + $nativeCode)
    throw 'Hosted standard-user Setup verification failed.'
} finally {
    try {
        if ($null -ne $owned) {
            if (-not $owned.HasExited) { $owned.Kill($true); if (-not $owned.WaitForExit(5000)) { throw 'Owned controller did not retire.' } }
            $owned.Dispose()
        }
    } finally {
        if ($null -ne $jobObserver) { $jobObserver.Dispose() }
        $password.Dispose()
        if ($null -ne $account) {
            Remove-LocalUser -SID $account.SID -ErrorAction Stop
            if (Get-LocalUser | Where-Object { $_.SID.Value -ceq $accountSid }) { throw 'Owned test account still present.' }
        }
        if ($rootCreated -and (Test-Path -LiteralPath $root)) { Remove-Item -LiteralPath $root -Recurse -Force }
    }
}
if(-not $passed){throw 'No verified native update outcome.'}
$destination=Join-Path $env:RUNNER_TEMP 'hub-windows-update-readback'
[void](New-Item -Type Directory -Path $destination -ErrorAction Stop)
$utf8=[Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText((Join-Path $destination 'protected-pair.json'),$measured[0],$utf8)
$report=[ordered]@{
    kind='windows-nsis-distinct-version-native-readback'; case='distinct-version-update'
    sourceCommit=$pair.successor.commit; sourceTree=$env:HUB_WINDOWS_SETUP_TREE
    runId=$env:GITHUB_RUN_ID; runAttempt=$env:GITHUB_RUN_ATTEMPT; observerCommit=$env:GITHUB_SHA
    stagedBuildRun=$env:HUB_WINDOWS_BUILD_RUN; stagedCarrier=$env:HUB_WINDOWS_ARTIFACT
    stagedSetupSHA256=$pair.successor.setupSHA256
    childExitCode=0; disposableAccountRemoved=$true; status='observed'; releaseAcceptance=$false
    measurements=$updateRecord
}
[IO.File]::WriteAllText((Join-Path $destination 'native-update.json'),(($report | ConvertTo-Json -Depth 10)+"`n"),$utf8)

Write-Output ('::notice title=Owned Windows native update outcome::'+(@{
    source=$pair.successor.commit; baselineSource=$pair.baseline.commit;
    baselineSetup=$pair.baseline.setupSHA256; successorSetup=$pair.successor.setupSHA256;
    baselineAsar=$pair.baseline.asarSHA256; successorAsar=$pair.successor.asarSHA256;
    baselinePayload=$pair.baseline.payloadSHA256; successorPayload=$pair.successor.payloadSHA256;
    baselineMembers=$pair.baseline.payloadMembers; successorMembers=$pair.successor.payloadMembers;
    ownedAccountRemoved=$true; stagedUpdate=$true; profilePreserved=$true; retainedPreviousVerified=$true;
    nativeConfirmation=($OutcomeMode -ceq 'confirm'); rollbackVerified=($OutcomeMode -ceq 'rollback'); releaseAcceptance=$false
}|ConvertTo-Json -Compress))

$closure=[ordered]@{controller=$controller;birth=$birth;processes=$total;active=0;runId=$env:GITHUB_RUN_ID;runAttempt=$env:GITHUB_RUN_ATTEMPT;commit=$env:GITHUB_SHA;carrier=$env:HUB_WINDOWS_ARTIFACT}
[IO.File]::WriteAllText((Join-Path $destination 'job.json'),($closure | ConvertTo-Json -Compress),$utf8)
