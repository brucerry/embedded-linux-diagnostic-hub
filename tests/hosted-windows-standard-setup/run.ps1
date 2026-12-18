param([Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Source, [switch]$PrepareNormalRemoval, [switch]$ObserveNormalWindow, [switch]$ExecuteNormalRemoval)
$ErrorActionPreference = 'Stop'
if((($ObserveNormalWindow -or $ExecuteNormalRemoval) -and -not $PrepareNormalRemoval) -or ($ObserveNormalWindow -and $ExecuteNormalRemoval)){throw 'Window observation requires staged normal preflight.'}
if (-not $IsWindows -or $env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
    $env:RUNNER_OS -cne 'Windows' -or $env:RUNNER_ARCH -cne 'X64' -or $env:GITHUB_RUN_ATTEMPT -cne '1' -or -not [Environment]::UserInteractive) { throw 'Require disposable interactive GitHub-hosted Windows x64.' }
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'TargetToken.cs')
$asset = 'Diagnostic-Hub-Windows-x64-Setup.exe'
$manifest = 'release/win-unpacked/diagnostic-hub-setup-payload.json'
$setup = 'release/' + $asset
$descriptor = $setup + '.info.json'
function Read-Ordinary([string]$File,[long]$Limit) {
    $item = Get-Item -LiteralPath $File -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -le 0 -or $item.Length -gt $Limit) { throw 'Unexpected staged input.' }
    return $item
}
$meta = Read-Ordinary $descriptor 2048
$info = Get-Content -LiteralPath $meta.FullName -Raw | ConvertFrom-Json
$setupItem = Read-Ordinary $setup 268435456
$manifestItem = Read-Ordinary $manifest 131072
$setupDigest = (Get-FileHash -LiteralPath $setupItem.FullName).Hash.ToLowerInvariant()
$payloadDigest = (Get-FileHash -LiteralPath $manifestItem.FullName).Hash.ToLowerInvariant()
if ($info.commit -cne $Source -or $info.version -cne '0.6.0' -or $info.asset -cne $asset -or $info.bytes -ne $setupItem.Length -or $info.sha256 -cne $setupDigest -or $info.payloadManifestSHA256 -cne $payloadDigest) { throw 'Setup descriptor did not bind both outputs.' }
$parsedManifest = Get-Content -LiteralPath $manifestItem.FullName -Raw | ConvertFrom-Json
if ($parsedManifest.sourceCommit -cne $Source -or $parsedManifest.layout -cne 'windows-nsis' -or $parsedManifest.files.Count -ne 72) { throw 'Staged inventory is not the reviewed payload shape.' }
$appRows = @($parsedManifest.files | Where-Object { $_.path -ceq 'Diagnostic Hub.exe' })
if ($appRows.Count -ne 1 -or $appRows[0].sha256 -cnotmatch '^[a-f0-9]{64}$') { throw 'Installed app expectation unavailable.' }
$previous = $setupDigest -ceq 'f4571b86f3d2277f25d79eb73dd398344d7859b21e73278794269b8e5e998885' -and
    $payloadDigest -ceq '57edc2954a96c2d61de4b2dcad240597f6018f34e1683bc7ef50e796535f248e'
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
$record = $null
$stage = 'account-create'
try {
    $account = New-LocalUser -Name $accountName -Password $password -Description 'Disposable Hub standard-user installer test' -AccountExpires ((Get-Date).AddMinutes(15))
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
    [void][IO.Directory]::CreateDirectory((Join-Path $root 'release/win-unpacked'))
    foreach ($relative in @($setup,$descriptor,$manifest)) {
        Copy-Item -LiteralPath $relative -Destination (Join-Path $root $relative)
        if ((Get-FileHash -LiteralPath $relative).Hash -cne (Get-FileHash -LiteralPath (Join-Path $root $relative)).Hash) { throw 'Private copy differs.' }
    }
    foreach ($file in @('check.ps1','TargetToken.cs','observer.cs','CallbackCapture.cs','ConfirmOpen.cs','ConfirmProbe.cs','ConfirmRelocation.cs','DebugImage.cs','ConfirmCaption.cs','ConfirmText.cs','ConfirmBounded.cs','confirm-load.ps1','confirm-state.ps1','AppStderrPhases.cs')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $root $file)
    }
    # The credentialed child's environment may come from its account profile.
    # Bind the parent-validated hosted scope without copying a runner environment.
    $scopePath = Join-Path $root 'hosted-scope.json'
    $scope = [ordered]@{schema=1; runner=$env:RUNNER_ENVIRONMENT; os=$env:RUNNER_OS; arch=$env:RUNNER_ARCH;
        attempt=$env:GITHUB_RUN_ATTEMPT; source=$Source; accountSid=$accountSid; setupSha256=$setupDigest}
    [IO.File]::WriteAllText($scopePath,($scope | ConvertTo-Json -Compress))
    $scopeDigest=(Get-FileHash -LiteralPath $scopePath -Algorithm SHA256).Hash.ToLowerInvariant()
    $normalDigest=$null
    if($PrepareNormalRemoval) {
        if($env:GITHUB_RUN_ID -cnotmatch '^[1-9][0-9]{6,19}$'){ throw 'Missing hosted run identity.' }
        $supports=@('scope-handoff.ps1','hosted-scope.ps1','NormalJob.cs','NormalWitness.cs')
        if($ExecuteNormalRemoval){$supports+=@('RetainedChild.cs','NormalConfirm.cs','FinishContract.cs','FinishWitness.cs','normal-remove.ps1','retention.ps1','collect.ps1','result.ps1')}
        foreach($support in $supports){
            $original=Read-Ordinary (Join-Path $PSScriptRoot $support) 32768
            $dest=Join-Path $root $support
            Copy-Item -LiteralPath $original.FullName -Destination $dest
            if((Get-FileHash -LiteralPath $original.FullName).Hash -cne (Get-FileHash -LiteralPath $dest).Hash){throw 'Normal scope helper changed during staging.'}
        }
        $normalPath=Join-Path $root 'normal-removal-ticket.json'
        $ticket=[ordered]@{Schema='1';Purpose='normal-ui-owned-uninstall';Runner=$env:RUNNER_ENVIRONMENT;OS=$env:RUNNER_OS;
            Arch=$env:RUNNER_ARCH;Attempt=$env:GITHUB_RUN_ATTEMPT;RunId=$env:GITHUB_RUN_ID;Source=$Source;
            AccountSid=$accountSid;SetupDigest=$setupDigest;PayloadDigest=$payloadDigest}
        [IO.File]::WriteAllText($normalPath,($ticket|ConvertTo-Json -Compress))
        $normalDigest=(Get-FileHash -LiteralPath $normalPath -Algorithm SHA256).Hash.ToLowerInvariant()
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
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    foreach ($arg in @('-NoLogo','-NoProfile','-NonInteractive','-STA','-File',(Join-Path $root 'check.ps1'),'-Source',$Source,'-ExpectedManifest',$payloadDigest,'-ExpectedSetup',$setupDigest,'-AccountSid',$accountSid)) { $start.ArgumentList.Add($arg) }
    if($PrepareNormalRemoval){
        foreach($arg in @('-PrepareNormalRemoval','-NormalTicketDigest',$normalDigest,'-ExpectedRunId',$env:GITHUB_RUN_ID)){ $start.ArgumentList.Add($arg) }
    } else {
        foreach($arg in @('-HostedScopeDigest',$scopeDigest,'-ObserveConfirm')){ $start.ArgumentList.Add($arg) }
    }
    if($ObserveNormalWindow){$start.ArgumentList.Add('-ObserveNormalWindow')}
    if($ExecuteNormalRemoval){$start.ArgumentList.Add('-ExecuteNormalRemoval')}
    $bound = $start.FileName.Length + 2
    foreach ($arg in $start.ArgumentList) { $bound += $arg.Length + 3 }
    if ($bound -gt 1000 -or $root -cnotmatch '^[A-Za-z]:\\[A-Za-z0-9_.\\-]+$') { throw 'Bounded credentialed launch refused.' }
    $owned = [Diagnostics.Process]::Start($start)
    if ($null -eq $owned -or $owned.SafeHandle.IsInvalid -or $owned.SafeHandle.IsClosed) { throw 'Owned test process unavailable.' }
    $out = $owned.StandardOutput.ReadToEndAsync()
    $err = $owned.StandardError.ReadToEndAsync()
    $stage = 'controller-token'
    $state = [HubHostedTargetToken]::Observe($owned)
    if ($state.pid -ne $owned.Id -or $state.image -ine $start.FileName -or $state.token.userSid -cne $accountSid -or
        $state.token.isElevated -or $state.token.hasAdministratorsSid -or $state.token.elevationType -ne 1 -or
        $state.token.integrityRid -ne 8192) { throw 'Controller process is not the selected standard account.' }
    $stage = 'child-install-launch-exit'
    $childBound=if($ExecuteNormalRemoval){540000}else{435000}
    if (-not $owned.WaitForExit($childBound) -or -not $out.Wait(3000) -or -not $err.Wait(3000)) { throw 'Standard account trial exceeded its time bound.' }
    if ($out.Result.Length -gt 16384 -or $err.Result.Length -gt 16384) { throw 'Standard account trial output exceeded its bound.' }
    . (Join-Path $PSScriptRoot 'confirm-phase-receipt.ps1')
    $diag = Get-ConfirmPhaseReceipt -Output $out.Result
    if($null -eq $diag) { throw 'Child diagnostic output exceeds its bound.' }
    Write-Output ('::notice title=Windows owned Confirm diagnostic::' + ($diag | ConvertTo-Json -Compress))
    foreach ($line in ($out.Result -split '\r?\n')) {
        if ($line -cmatch '^HUB_SETUP_MILESTONE (finish-action-posted|installer-exit-and-callbacks-verified|installed-files-verified|app-process-started|app-standard-window-verified|app-and-helpers-retired|owned-confirm-compiled|owned-confirm-readonly-retired)$') { Write-Output $line }
        if ($line -cmatch '^HUB_SETUP_MILESTONE standard-owned-normal-removal-starting$' -or
            $line -cmatch '^HUB_NORMAL_REMOVE_FAILURE (owned-scope-refused|owned-root-refused|initial-state-absent|fixture-path-present|snapshot-root-refused|retention-marker-present|retention-root-refused|registry-unavailable|confirm-unverified|owned-child-unverified|remove-refused|pre-finish-exit|finish-unverified|finish-refused|post-exit-unverified|scope-or-runtime-refused)$') { Write-Output $line }
        if ($line -cmatch '^HUB_NORMAL_REMOVE_WITNESS (scope|wizard|inner|button-identity|caption-transport-refused|caption-empty|caption-boundary|caption-known-remove|caption-known-next|caption-known-non-remove|caption-other|page-text|scope-recheck|wizard-recheck|latch|ready-no-click)$') { Write-Output $line }
        if ($line -cmatch '^HUB_STANDARD_SETUP_APP_STDERR_FAMILIES setup=[0-9]{1,3}; quit=[0-9]{1,3}; capture=[0-9]{1,3}; connection=[0-9]{1,3}; runtime=[0-9]{1,3}; other=[0-9]{1,3}$') { Write-Output $line }
        if ($line -cmatch '^HUB_STANDARD_SETUP_APP_STDERR_PHASES visible=[0-9]{1,5}; preClose=[0-9]{1,5}; final=[0-9]{1,5}$') { Write-Output $line }
        if ($line -cmatch '^HUB_STANDARD_SETUP_APP_STDERR chars=([0-9]{1,4}|1[0-6][0-9]{3})$') { Write-Output $line }
        if ($line -cmatch '^HUB_NORMAL_WINDOW_RESULT (pending|scope-refused|relocation-ambiguous|identity-refused|image-refused|process-changed|window-changed|window-not-admitted|handle-not-retained|unobserved|page-unverified|uia-unavailable|uia-timeout|page-matched|page-matched-readonly-structure)$') { Write-Output $line }
        if ($line -cmatch '^HUB_NORMAL_WINDOW_EARLY_EXIT (unavailable|launcher=0x[0-9A-F]{8}; members=([1-9]|[1-5][0-9]|6[0-5]))$') { Write-Output $line }
        if ($line -ceq 'HUB_NORMAL_WINDOW_TIMEOUT no-confirmation') { Write-Output $line }
        if ($line -cmatch '^HUB_NORMAL_WINDOW_STAGES (00|01|03|07|0F|1F|3F)$') { Write-Output $line }
        if ($line -cmatch '^HUB_NORMAL_WINDOW_SURFACE [01][0-9A-F]{3}$') { Write-Output $line }
        if ($line -cmatch '^HUB_NORMAL_WINDOW_SHAPE [01][0-9A-F]{2}$') { Write-Output $line }
        if ($line -cmatch '^HUB_CONFIRM_FAILURE phase=(compile|observe); reason=[A-Za-z0-9-]{1,48}$') { Write-Output $line }
        if ($line -cmatch '^owned-install-stage (welcome|location|options|review|finish) confirmed after-ms=[0-9]{1,6}$') { Write-Output $line }
        if ($line -cmatch '^HUB_STANDARD_SETUP_FAILURE phase=(setup-start|welcome|location|options|review|finish|installer-exit|installed-inventory|app-launch-exit|remove-admission); reason=(stage-timeout|early-exit|finish-missing-record|action-refused|other)$') { Write-Output $line }
        if ($line -cmatch '^HUB_STANDARD_SETUP_FINISH surface=(process-not-observable|invalid-pid|root-enumeration-failed|root-missing|root-ambiguous|modal-enumeration-failed|modal-ambiguous|owned-modal:(elevated-user|worker-no-result|location-refused|payload-refused|unclassified)|root-disabled-without-modal|options|location-still-visible|review-still-visible|finish-identity-visible|finish-path-not-observed|finish-heading-not-observed|root-stage-unclassified); install-record=(present|absent|unobserved)$') { Write-Output $line }
        if ($line -cmatch '^HUB_STANDARD_SETUP_WELCOME surface=(invalid-pid|root-enumeration-failed|root-missing|root-ambiguous|modal-enumeration-failed|modal-ambiguous|root-disabled-without-modal|owned-modal:(elevated-user|worker-no-result|location-refused|payload-refused|unclassified)|root-retired-between-reads|root-changed-between-reads|welcome-visible-at-timeout|welcome-label-unconfirmed)$') { Write-Output $line }
        if ($line -cmatch '^HUB_STANDARD_SETUP_BOUND flags=[01]{9}; callbacks=([01]{3}|overflow)$') { Write-Output $line }
    }
    $rows = @($out.Result -split '\r?\n' | Where-Object { $_.StartsWith('HUB_STANDARD_SETUP_RESULT ',[StringComparison]::Ordinal) })
    $childExit = $owned.ExitCode
    $stderrChars = $err.Result.Length
    Write-Output ('HUB_STANDARD_SETUP_CHILD exit={0}; stderrChars={1}; receiptCount={2}' -f $childExit, $stderrChars, $rows.Count)
    if ($childExit -ne 0) { $stage = 'child-nonzero-exit'; throw 'Standard account trial failed.' }
    if ($stderrChars -ne 0) {
    function Get-BoundedSetupStderrCategories([string]$Buffer) {
        if ($Buffer.Length -gt 16384) { return 'overflow' }
        $lines = @($Buffer -split '\r?\n' | Where-Object { $_.Length -ne 0 })
        if ($lines.Count -gt 128) { return 'overflow' }
        [int]$chromium=0
        [int]$warning=0
        [int]$other=0
        foreach ($line in $lines) {
            if ($line -cmatch '^\[[0-9]{1,10}:[0-9]{1,12}/[0-9]{6}\.[0-9]{3,6}:(INFO|WARNING|ERROR|FATAL):[A-Za-z0-9_./-]{1,128}(\([0-9]{1,7}\)|:[0-9]{1,7})\]') {
                if ($Matches[1] -cin @('ERROR','FATAL')) { $other++ } else { $chromium++ }
            } elseif ($line -cmatch '^\(node:[0-9]{1,10}\) \[[A-Z0-9_]{1,32}\] (DeprecationWarning|ExperimentalWarning):') {
                $warning++
            } else {
                $other++
            }
        }
        return ('chromium-info-warning={0}; node-warning={1}; other={2}' -f $chromium,$warning,$other)
    }
        Write-Output ('HUB_STANDARD_SETUP_CHILD_STDERR_CATEGORY ' + (Get-BoundedSetupStderrCategories $err.Result))
    }
    if ($stderrChars -ne 0) { $stage = 'child-stderr-nonempty'; throw 'Standard account trial failed.' }
    $stage = 'child-receipt'
    if ($rows.Count -ne 1) { throw 'Expected one trial receipt.' }
    if($PrepareNormalRemoval){
        $normal=@($out.Result -split '\r?\n' | Where-Object { $_ -ceq 'HUB_SETUP_MILESTONE standard-owned-normal-removal-prepared' })
        if($normal.Count -ne 1){throw 'Expected exactly one normal non-removal preflight milestone.'}
        if($ObserveNormalWindow){
            if(@($out.Result -split '\r?\n' | Where-Object { $_ -ceq 'HUB_SETUP_MILESTONE standard-owned-normal-window-no-removal' }).Count -ne 1){
                throw 'Expected exactly one normal window observation with no removal.'
            }
            Write-Output 'HUB_SETUP_MILESTONE standard-owned-normal-window-no-removal'
        }
    } else {
    if (@($out.Result -split '\r?\n' | Where-Object { $_ -ceq 'HUB_SETUP_MILESTONE owned-confirm-readonly-retired' }).Count -ne 1) { throw 'Expected one verified no-click Confirm milestone.' }
    }
    if($ExecuteNormalRemoval -and @($out.Result -split '\r?\n' | Where-Object { $_ -ceq 'HUB_SETUP_MILESTONE standard-owned-normal-remove-retention-verified' }).Count -ne 1){throw 'Expected one Windows removal and retention proof.'}
    $record = $rows[0].Substring('HUB_STANDARD_SETUP_RESULT '.Length) | ConvertFrom-Json -AsHashtable
    & (Join-Path $PSScriptRoot 'receipt.ps1') -Record $record -Source $Source -SetupDigest $setupDigest -PayloadDigest $payloadDigest -AppDigest $appRows[0].sha256 -ExpectRemoval:$ExecuteNormalRemoval
    if($ExecuteNormalRemoval){Write-Output 'HUB_SETUP_MILESTONE standard-owned-normal-remove-retention-verified'}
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
        $password.Dispose()
        if ($null -ne $account) {
            Remove-LocalUser -SID $account.SID -ErrorAction Stop
            if (Get-LocalUser | Where-Object { $_.SID.Value -ceq $accountSid }) { throw 'Owned test account still present.' }
        }
        if ($rootCreated -and (Test-Path -LiteralPath $root)) { Remove-Item -LiteralPath $root -Recurse -Force }
    }
}
if (-not $record) { throw 'No bounded observation receipt.' }
$record.previousCandidateByteMatch = $previous
$record.ownedAccountRemoved = $true
$record.noClickConfirmObserved = $true
Write-Output ('::notice title=Hosted Windows no-click Confirm; removal not exercised::' + ($record | ConvertTo-Json -Compress))
