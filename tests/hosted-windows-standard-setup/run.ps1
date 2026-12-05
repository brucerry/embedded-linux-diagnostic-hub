param([Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Source,[string]$EvidenceDirectory = '',[switch]$MaintenanceOnly,[switch]$ObserveRemoveOnly,[switch]$ConfirmRemove,[string]$PortableBaseline = '',[switch]$RuntimeControl)
$ErrorActionPreference = 'Stop'
if (($MaintenanceOnly -and ($ObserveRemoveOnly -or $ConfirmRemove)) -or ($ObserveRemoveOnly -and $ConfirmRemove)) {
    throw 'Distinct diagnostic modes required.'
}
if (($MaintenanceOnly -or $ObserveRemoveOnly -or $ConfirmRemove) -and $EvidenceDirectory) { throw 'Maintenance cannot emit a first-launch receipt.' }
if (-not $IsWindows -or $env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
    $env:RUNNER_ARCH -cne 'X64' -or -not [Environment]::UserInteractive) { throw 'Require disposable interactive GitHub-hosted Windows x64.' }
if ($PortableBaseline -and ($MaintenanceOnly -or $ObserveRemoveOnly -or $ConfirmRemove -or $EvidenceDirectory -or
    $env:GITHUB_REF -cne 'refs/heads/ci/v060-windows-seeded-first-20261205' -or $env:GITHUB_RUN_ATTEMPT -cne '1')) {
    throw 'Coexistence requires the dedicated hosted diagnostic branch.'
}
if ($RuntimeControl -and ($PortableBaseline -or $MaintenanceOnly -or $ObserveRemoveOnly -or $ConfirmRemove -or $EvidenceDirectory -or
    $env:GITHUB_REF -cne 'refs/heads/ci/v060-windows-js-writer-contrast-20261206' -or $env:GITHUB_RUN_ATTEMPT -cne '1')) {
    throw 'Runtime control requires the dedicated hosted diagnostic branch.'
}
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
$legacyHash='e8efaf74152a8d116e180a0f7c3ea8abe24658801e5210db01728240895c2224'
if ($PortableBaseline) {
    $legacySource=Read-Ordinary $PortableBaseline 150000000
    if ($legacySource.FullName -ine [IO.Path]::GetFullPath($PortableBaseline) -or
        $legacySource.Directory.Parent.FullName -ine [IO.Path]::GetFullPath($env:RUNNER_TEMP) -or
        $legacySource.Directory.Name -cnotmatch '^hub-legacy-[a-f0-9]{32}$' -or
        $legacySource.Name -cne 'Diagnostic-Hub.exe' -or
        (Get-FileHash -LiteralPath $legacySource.FullName).Hash.ToLowerInvariant() -cne $legacyHash) { throw 'Pinned legacy portable refused.' }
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
    if ($MaintenanceOnly) {
        # Only parent sees trusted runner metadata. The child receives no runner
        # environment or credentials; this file is in the parent's read-only stage.
        $admission = Join-Path $root 'normal-repair-admission.txt'
        $admissionBytes = [Text.Encoding]::ASCII.GetBytes(('github-hosted-windows-x64|' + $accountSid + '|' + $Source))
        $admissionFile = [IO.File]::Open($admission,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try { $admissionFile.Write($admissionBytes,0,$admissionBytes.Length) } finally { $admissionFile.Dispose() }
    }

    [void][IO.Directory]::CreateDirectory((Join-Path $root 'release/win-unpacked'))
    foreach ($relative in @($setup,$descriptor,$manifest)) {
        Copy-Item -LiteralPath $relative -Destination (Join-Path $root $relative)
        if ((Get-FileHash -LiteralPath $relative).Hash -cne (Get-FileHash -LiteralPath (Join-Path $root $relative)).Hash) { throw 'Private copy differs.' }
    }
    foreach ($file in @('check.ps1','TargetToken.cs','observer.cs','CallbackCapture.cs','repair.ps1')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $root $file)
    }
    if ($PortableBaseline) {
        $nodePath=(Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
        $nodeInput=Read-Ordinary $nodePath 268435456
        foreach ($inputItem in @(@{Source=$legacySource.FullName; Name='prior-portable.exe'; SHA=$legacyHash},
             @{Source=$nodeInput.FullName; Name='hub-node.exe'; SHA=(Get-FileHash -LiteralPath $nodeInput.FullName).Hash.ToLowerInvariant()},
             @{Source=(Join-Path $PSScriptRoot 'portable-coexistence.mjs'); Name='portable-coexistence.mjs';
               SHA=(Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'portable-coexistence.mjs')).Hash.ToLowerInvariant()})) {
            $dst=Join-Path $root $inputItem.Name
            Copy-Item -LiteralPath $inputItem.Source -Destination $dst
            if ((Get-FileHash -LiteralPath $dst).Hash.ToLowerInvariant() -cne $inputItem.SHA) { throw 'Coexistence staging changed.' }
        }
    }
    if ($ObserveRemoveOnly -or $ConfirmRemove) {
        $nativeNode = Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1
        $nodeFile = Read-Ordinary $nativeNode.Source 268435456
        $nodeCopy = Join-Path $root 'hub-node.exe'
        Copy-Item -LiteralPath $nodeFile.FullName -Destination $nodeCopy
        if ((Get-FileHash -LiteralPath $nodeCopy).Hash -cne (Get-FileHash -LiteralPath $nodeFile.FullName).Hash) {
            throw 'Private Node copy differs.'
        }
        foreach ($name in @('remove-admit.mjs','remove-lineage.mjs','remove-observer.cs','remove-launch.cs','remove-inventory.ps1','remove-cancel.ps1')) {
            $entry=Read-Ordinary (Join-Path $PSScriptRoot $name) 32768
            $copy=Join-Path $root $name
            Copy-Item -LiteralPath $entry.FullName -Destination $copy
            if ((Get-FileHash -LiteralPath $copy).Hash -cne (Get-FileHash -LiteralPath $entry.FullName).Hash) {
                throw 'Private removal fixture copy differs.'
            }
        }
        $mode = if ($ConfirmRemove) {'confirm-normal'} else {'observe-cancel'}
        $ticketName = if ($ConfirmRemove) {'remove-normal-admission.txt'} else {'remove-cancel-admission.txt'}
        $ticket=[Text.Encoding]::ASCII.GetBytes(('github-hosted-windows-x64|' + $mode + '|' + $accountSid + '|' + $Source))
        $ticketFile=[IO.File]::Open((Join-Path $root $ticketName),'CreateNew','Write','None')
        try {$ticketFile.Write($ticket,0,$ticket.Length)} finally {$ticketFile.Dispose()}
    }
    if ($RuntimeControl) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'runtime-control.ps1') -Destination (Join-Path $root 'runtime-control.ps1')
        node (Join-Path $PSScriptRoot 'runtime-stage-cli.cjs') $root $Source $payloadDigest
        if ($LASTEXITCODE -ne 0) { throw 'Runtime control staging failed.' }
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
    if ($MaintenanceOnly) { $start.ArgumentList.Add('-MaintenanceOnly') }
    if ($ObserveRemoveOnly) { $start.ArgumentList.Add('-ObserveRemoveOnly') }
    if ($ConfirmRemove) { $start.ArgumentList.Add('-ConfirmRemove') }
    if ($PortableBaseline) { $start.ArgumentList.Add('-SeededPortableCoexistence') }
    if ($RuntimeControl) { $start.ArgumentList.Add('-RuntimeControl') }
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
    $stage = 'child-install-launch-exit'
    if (-not $owned.WaitForExit(735000) -or -not $out.Wait(3000) -or -not $err.Wait(3000)) { throw 'Standard account trial exceeded its time bound.' }
    if ($out.Result.Length -gt 16384 -or $err.Result.Length -gt 16384) { throw 'Standard account trial output exceeded its bound.' }
    foreach ($line in ($out.Result -split '\r?\n')) {
        if ($line -cmatch '^HUB_SETUP_MILESTONE (finish-action-posted|installer-exit-and-callbacks-verified|installed-files-verified|app-process-started|app-standard-window-verified|app-and-helpers-retired|final-setup-hash-verified|final-installed-app-hash-verified)$') { Write-Output $line }
        if ($line -cmatch '^HUB_SETUP_PROFILE_WITNESS point=(before-setup|welcome|options|review|finish|before-app); product=(missing|unexpected-type|empty|over-bound|crashpad-only|profile-shaped|other|unavailable); package=(missing|unexpected-type|empty|over-bound|crashpad-only|profile-shaped|other|unavailable)$') { Write-Output $line; if ($env:GITHUB_STEP_SUMMARY) { $line | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY } }
        if ($line -cmatch '^HUB_SETUP_COLD_PROFILE (empty|installer-lock-only|app-profile-present|unexpected-namespace)$') { Write-Output $line; if ($env:GITHUB_STEP_SUMMARY) { $line | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY } }
        if ($line -cmatch '^HUB_SETUP_APP_STREAMS stdout=(empty|present|overflow); stderr=(empty|present|overflow)$') { Write-Output $line }
        if ($line -cmatch '^HUB_SETUP_APP_STDERR_CATEGORY (empty|overflow|hub-cleanup-prefix|hub-setup-prefix|chromium-shaped|chromium-colon-shaped|chromium-sqlite-warning-site-shaped|node-warning-app-pid|unknown|mixed)$') { Write-Output $line }
        if ($line -cmatch '^HUB_SETUP_APP_STDERR_FIRST_READ (empty|before-close-request|after-close-request)$') { Write-Output $line }
        if ($line -cmatch '^HUB_SETUP_APP_STDERR_IPC [01]{5}$') { Write-Output $line }
        if ($line -cmatch '^HUB_SETUP_APP_STDERR_CHARACTER_FORM (empty|whitespace-only|non-whitespace)$') { Write-Output $line }
        if ($line -cmatch '^HUB_SETUP_APP_STDERR_SHAPE (empty|short|medium|large|overflow)/(none|one|few|many)/(ascii|other)/(terminated|partial)$') { Write-Output $line }
        if ($RuntimeControl -and $line -cmatch '^HUB_JS_WRITER (?:[0-9]|[1-5][0-9]|6[0-4]) (?:[0-9]|[1-5][0-9]|6[0-4]) (?:[0-9]|[1-5][0-9]|6[0-4]) [01] 1$') { Write-Output $line }
        if ($RuntimeControl -and $line -cmatch '^HUB_SETUP_APP_STDERR_ENVELOPES [01]{4}$') { Write-Output $line }
        if ($RuntimeControl -and ($line -ceq 'HUB_RUNTIME_ONLY refused' -or $line -cmatch '^HUB_RUNTIME_ONLY category=(empty|overflow|hub-cleanup-prefix|hub-setup-prefix|chromium-shaped|chromium-colon-shaped|chromium-sqlite-warning-site-shaped|node-warning-app-pid|unknown|mixed); form=(empty|whitespace-only|non-whitespace); shape=(empty|short|medium|large|overflow)/(none|one|few|many)/(ascii|other)/(terminated|partial); first=(empty|before-close-request|after-close-request); envelopes=[01]{4}; ipc=[01]{5}$')) { Write-Output $line }
        if ($PortableBaseline -and $line -ceq 'HUB_PORTABLE_COEXISTENCE seeded-profile-preserved=true; old-portable-executed=false; dedicated-profile-observed=true') { Write-Output $line }
        if ($line -cmatch '^HUB_REMOVE_CONFIRM stage=(uninstall-posted|finish-posted)$') { Write-Output $line }
        if ($line -cmatch '^HUB_REMOVE_CANCEL stage=(launcher-handoff|copy-bound|cancel-requested)$') { Write-Output $line }
        if ($line -cmatch '^HUB_NORMAL_REPAIR_WITNESS stage=(admission|identity|profile-marker|repair-process|welcome|location|options|review|finish)$') { Write-Output $line }
        if ($line -cmatch '^owned-install-stage (welcome|location|options|review|finish) confirmed after-ms=[0-9]{1,6}$') { Write-Output $line }
        if ($line -cmatch '^HUB_STANDARD_SETUP_FAILURE phase=(setup-start|welcome|location|options|review|finish|installer-exit|installed-inventory|app-launch-preflight|app-launch-exit|app-stream-drain|final-verification|profile-preservation-verification|app-stream-verification|normal-repair|remove-cancel); reason=(stage-timeout|early-exit|finish-missing-record|action-refused|other)$') { Write-Output $line }
        if ($line -cmatch '^HUB_STANDARD_SETUP_FINISH surface=(process-not-observable|invalid-pid|root-enumeration-failed|root-missing|root-ambiguous|modal-enumeration-failed|modal-ambiguous|owned-modal:(elevated-user|worker-no-result|location-refused|payload-refused|unclassified)|root-disabled-without-modal|options|location-still-visible|review-still-visible|finish-identity-visible|finish-path-not-observed|finish-heading-not-observed|root-stage-unclassified); install-record=(present|absent|unobserved)$') { Write-Output $line }
        if ($line -cmatch '^HUB_STANDARD_SETUP_BOUND_MODAL (process-not-observable|root-not-bound|enumeration-failed|changed|multiple|enabled-no-modal|disabled-no-modal|owned-modal:(elevated-user|worker-no-result|location-refused|payload-refused|unclassified))$') { Write-Output $line }
        if ($line -cmatch '^HUB_STANDARD_SETUP_BOUND flags=[01]{9}; callbacks=([01]{3}|overflow)$') { Write-Output $line }
    }
    $stage = 'child-exit-status'
    $childExit = $owned.ExitCode
    $stage = 'child-exit-or-stderr'
    $childStderr = $err.Result.Length -ne 0
    $receiptLines = @($out.Result -split '\r?\n' | Where-Object { $_.StartsWith('HUB_STANDARD_SETUP_RESULT ',[StringComparison]::Ordinal) }).Count
    Write-Output ('HUB_SETUP_FINAL exit=' + $childExit + '; stderr-present=' + [int]$childStderr + '; receipt-count=' + $receiptLines)
    if ($childExit -ne 0 -or $childStderr) { throw 'Standard account trial failed.' }
    $repairMarker = 'HUB_NORMAL_REPAIR diagnostic-only; same-owned-profile=preserved; owned-transaction=changed; payload=verified'
    $repairRows = @($out.Result -split '\r?\n' | Where-Object { $_ -ceq $repairMarker })
    $stage = 'child-receipt'
    $rows = @($out.Result -split '\r?\n' | Where-Object { $_.StartsWith('HUB_STANDARD_SETUP_RESULT ',[StringComparison]::Ordinal) })
    $cancelMarker = 'HUB_REMOVE_CANCEL diagnostic-only; removed=false; fixtures-preserved=true'
    $cancelRows = @($out.Result -split '\r?\n' | Where-Object {$_ -ceq $cancelMarker})
    $doneMarker='HUB_REMOVE_CONFIRM diagnostic-only; owned-entries-removed=true; fixtures-preserved=true; normal-exit=true'
    $doneRows=@($out.Result -split '\r?\n' | Where-Object {$_ -ceq $doneMarker})
    if ($ConfirmRemove) {
        $activation=@($out.Result -split '\r?\n' | Where-Object {$_ -cmatch '^HUB_REMOVE_CONFIRM stage='})
        if (($activation -join '|') -cne 'HUB_REMOVE_CONFIRM stage=uninstall-posted|HUB_REMOVE_CONFIRM stage=finish-posted' -or
            $doneRows.Count -ne 1 -or $cancelRows.Count -ne 0 -or $repairRows.Count -ne 0 -or $rows.Count -ne 0) {
            throw 'Normal removal fixture witness incomplete.'
        }
        $record=@{kind='normal-owned-remove'; source=$Source; setupSHA256=$setupDigest; payloadManifestSHA256=$payloadDigest;
            releaseAcceptance=$false; removed=$true; applicationLaunched=$false; fixturesPreserved=$true; normalExit=$true; noOwnedResidualProcesses=$true}
    } elseif ($ObserveRemoveOnly) {
        $phases=@($out.Result -split '\r?\n' | Where-Object {$_ -cmatch '^HUB_REMOVE_CANCEL stage='})
        if (($phases -join '|') -cne 'HUB_REMOVE_CANCEL stage=launcher-handoff|HUB_REMOVE_CANCEL stage=copy-bound|HUB_REMOVE_CANCEL stage=cancel-requested' -or
            $cancelRows.Count -ne 1 -or $repairRows.Count -ne 0 -or $rows.Count -ne 0) {
            throw 'Bound removal cancellation witness incomplete.'
        }
        $record=@{kind='remove-dialog-cancel'; source=$Source; setupSHA256=$setupDigest; payloadManifestSHA256=$payloadDigest;
            releaseAcceptance=$false; removed=$false; applicationLaunched=$false; fixturesPreserved=$true}
    } elseif ($MaintenanceOnly) {
        if ($cancelRows.Count) {throw 'Unexpected removal marker.'}
        $only = @($out.Result -split '\r?\n' | Where-Object { $_ -ceq 'HUB_MAINTENANCE_ONLY first-launch=not-run; release-acceptance=false' })
        if ($repairRows.Count -ne 1 -or $only.Count -ne 1 -or $rows.Count -ne 0) { throw 'Maintenance-only scope was not verified.' }
        $record = @{kind='maintenance-only'; source=$Source; setupSHA256=$setupDigest; payloadManifestSHA256=$payloadDigest; releaseAcceptance=$false}
    } else {
        if ($rows.Count -ne 1 -or $repairRows.Count -ne 0 -or $cancelRows.Count -ne 0) { throw 'Expected one first-launch receipt only.' }
        $record = $rows[0].Substring('HUB_STANDARD_SETUP_RESULT '.Length) | ConvertFrom-Json -AsHashtable
        & (Join-Path $PSScriptRoot 'receipt.ps1') -Record $record -Source $Source -SetupDigest $setupDigest -PayloadDigest $payloadDigest -AppDigest $appRows[0].sha256
        if ($PortableBaseline) {
            $markers=@($out.Result -split '\r?\n' | Where-Object { $_ -ceq 'HUB_PORTABLE_COEXISTENCE seeded-profile-preserved=true; old-portable-executed=false; dedicated-profile-observed=true' })
            if ($markers.Count -ne 1) { throw 'Coexistence witness missing.' }
            $record.kind='seeded-portable-coexistence'
            $record.priorPortableSHA256=$legacyHash
            $record.seededProfilePreserved=$true
            $record.dedicatedProfileObserved=$true
            $record.priorPortableExecuted=$false
            $record.setupUpgradeTested=$false
            $record.rollbackTested=$false
        }
    }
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
if ($ConfirmRemove) {
    Write-Output ('::notice title=Windows normal owned uninstall::' + ($record | ConvertTo-Json -Compress))
    return
}
if ($ObserveRemoveOnly) {
    Write-Output ('::notice title=Windows owned uninstall dialog cancellation::' + ($record | ConvertTo-Json -Compress))
    return
}
if ($MaintenanceOnly) {
    Write-Output 'HUB_NORMAL_REPAIR diagnostic-only; same-owned-profile=preserved; owned-transaction=changed; payload=verified'
    Write-Output ('::notice title=Windows normal Repair without first launch::' + ($record | ConvertTo-Json -Compress))
    return
}

if ($PortableBaseline) {
    Write-Output ('::notice title=Windows Setup seeded portable coexistence::' + ($record | ConvertTo-Json -Compress))
    return
}
if ($EvidenceDirectory) {
    $base = [IO.Path]::GetFullPath($env:RUNNER_TEMP)
    $destination = [IO.Path]::GetFullPath($EvidenceDirectory)
    if ([IO.Path]::GetDirectoryName($destination) -ine $base -or
        [IO.Path]::GetFileName($destination) -cnotmatch '^hub-setup-evidence-[a-f0-9]{32}$' -or
        -not (Test-Path -LiteralPath $destination -PathType Container) -or
        ((Get-Item -LiteralPath $destination -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Evidence folder not owned by this runner.'
    }
    $bytes = [Text.Encoding]::UTF8.GetBytes(($record | ConvertTo-Json -Compress))
    if ($bytes.Length -gt 4096) { throw 'Cold Setup receipt exceeded its bound.' }
    $output = [IO.File]::Open((Join-Path $destination 'observation.json'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try { $output.Write($bytes,0,$bytes.Length) } finally { $output.Dispose() }
}
Write-Output ('::notice title=Hosted Windows standard-account Setup and launch::' + ($record | ConvertTo-Json -Compress))
