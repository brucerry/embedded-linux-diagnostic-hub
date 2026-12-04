# Called only by the standard-user controller after its cold-launch proof.
function Invoke-HubOwnedRepair([string]$Existing,[string]$Installer,[string]$Staged,[string]$SelectedSid) {
    if (-not $IsWindows -or -not [Environment]::UserInteractive -or
        [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $SelectedSid) {
        throw 'Repair requires the selected disposable Windows account.'
    }
    $stageRoot = Get-Item -LiteralPath $PSScriptRoot -Force
    if (-not $stageRoot.PSIsContainer -or ($stageRoot.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $stageRoot.Parent.FullName -ine [Environment]::GetFolderPath('CommonApplicationData') -or
        $stageRoot.Name -cnotmatch '^HubCI-[a-f0-9]{32}$') { throw 'Unexpected protected runner staging root.' }
    $stageAcl = Get-Acl -LiteralPath $stageRoot.FullName
    $entries = @($stageAcl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
    $ownedEntries = @($entries | Where-Object { $_.IdentityReference.Value -ceq $SelectedSid })
    $ownerSid = $stageAcl.GetOwner([Security.Principal.SecurityIdentifier]).Value
    $writes = [Security.AccessControl.FileSystemRights]'Write,Delete,ChangePermissions,TakeOwnership,DeleteSubdirectoriesAndFiles'
    if (-not $stageAcl.AreAccessRulesProtected -or $ownerSid -ceq $SelectedSid -or
        $ownedEntries.Count -ne 1 -or $ownedEntries[0].AccessControlType -ne 'Allow' -or
        ($ownedEntries[0].FileSystemRights -band $writes)) { throw 'Unsafe runner staging ACL for this account.' }
    $admission = Get-Item -LiteralPath (Join-Path $stageRoot.FullName 'normal-repair-admission.txt') -Force
    if ($admission.PSIsContainer -or ($admission.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $admission.Length -gt 160 -or
        [IO.File]::ReadAllText($admission.FullName) -cne ('github-hosted-windows-x64|' + $SelectedSid + '|' + $Source)) {
        throw 'Repair admission record mismatch.'
    }
    Write-Output 'HUB_NORMAL_REPAIR_WITNESS stage=admission'
    $base = [IO.Path]::GetFullPath([Environment]::GetFolderPath('UserProfile'))
    $application = [IO.Path]::GetFullPath($Existing)
    $parent = [IO.Path]::GetDirectoryName($application)
    if ([IO.Path]::GetDirectoryName($parent) -ine $base -or
        [IO.Path]::GetFileName($parent) -cnotmatch '^Hub-CI-owned-[a-f0-9]{32}$' -or
        [IO.Path]::GetFileName($application) -cne 'App' -or
        $application -cnotmatch '^[A-Za-z]:\\[A-Za-z0-9_.\\-]+$') { throw 'Repair path not owned by this test.' }

    function Read-OwnedData([string]$Path,[long]$Limit) {
        $item = Get-Item -LiteralPath $Path -Force
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            $item.Length -le 0 -or $item.Length -gt $Limit) { throw 'Invalid owned file.' }
        return $item
    }
    function Confirm-Directory([string]$Path) {
        $item = Get-Item -LiteralPath $Path -Force
        if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Invalid owned directory.'
        }
    }
    foreach ($dir in @($base,$parent,$application,$env:APPDATA)) { Confirm-Directory $dir }
    Require-SetupIdentity $Installer
    $stagedInput = Read-OwnedData $Staged 131072
    if ((Get-FileHash -LiteralPath $stagedInput.FullName).Hash.ToLowerInvariant() -cne $ExpectedManifest) {
        throw 'Selected staged manifest changed before repair.'
    }
    $infoName = '.diagnostic-hub-installation.json'
    $ownerName = '.diagnostic-hub-ownership.json'
    $manifestName = '.diagnostic-hub-release.json'
    function Read-OwnedJson([string]$Root,[string]$Name) {
        $item = Read-OwnedData (Join-Path $Root $Name) 131072
        return (Get-Content -LiteralPath $item.FullName -Raw | ConvertFrom-Json)
    }
    $prior = Read-OwnedJson $application $infoName
    $priorOwner = Read-OwnedJson $application $ownerName
    if ($prior.installationId -cnotmatch '^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$' -or
        $priorOwner.transactionId -cnotmatch '^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$' -or
        $priorOwner.installationId -cne $prior.installationId -or $priorOwner.root -ine $application -or
        $prior.profile -cne 'dedicated') { throw 'Unexpected owned installation identity.' }
    Write-Output 'HUB_NORMAL_REPAIR_WITNESS stage=identity'
    $profile = $env:APPDATA
    foreach ($segment in @('DiagnosticHub','profiles',$prior.installationId)) {
        $profile = Join-Path $profile $segment
        if (-not (Test-Path -LiteralPath $profile)) { [void](New-Item -Type Directory -Path $profile) }
        Confirm-Directory $profile
    }
    $marker = Join-Path $profile 'hub-ci-preservation.txt'
    $markerStream = [IO.File]::Open($marker,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try {
        $token = [Security.Cryptography.RandomNumberGenerator]::GetBytes(48)
        $markerStream.Write($token,0,$token.Length)
    } finally { $markerStream.Dispose() }
    $markerDigest = (Get-FileHash -LiteralPath $marker).Hash
    Write-Output 'HUB_NORMAL_REPAIR_WITNESS stage=profile-marker'
    if (@(Get-CimInstance Win32_Process -Filter "Name='Diagnostic Hub.exe'" -ErrorAction Stop).Count -ne 0) {
        throw 'Hub is still active before repair.'
    }
    $launch = [Diagnostics.ProcessStartInfo]::new()
    $launch.FileName = $Installer
    $launch.WorkingDirectory = [IO.Path]::GetDirectoryName($Installer)
    $launch.UseShellExecute = $false
    $launch.RedirectStandardOutput = $true
    $launch.RedirectStandardError = $true
    # Ordinary NSIS location override, last and unquoted. No install-only observer mode.
    $launch.Arguments = '/NOLAUNCH /D=' + $application
    $repair = [Diagnostics.Process]::Start($launch)
    if ($null -eq $repair) { throw 'Repair did not start.' }
    try {
        $pidOwned = $repair.Id
        $birth = $repair.StartTime.ToFileTimeUtc()
        Require-Standard $repair $Installer
        Write-Output 'HUB_NORMAL_REPAIR_WITNESS stage=repair-process'
        $outTask = [HubAppStreamPresence]::Read($repair.StandardOutput)
        $errTask = [HubAppStreamPresence]::Read($repair.StandardError)
        $review = [IntPtr]::Zero
        foreach ($stage in @('welcome','location','options','review','finish')) {
            $time = [Diagnostics.Stopwatch]::StartNew()
            $done = $false
            do {
                if ($repair.HasExited -or $repair.StartTime.ToFileTimeUtc() -ne $birth) { throw ('Repair process changed at ' + $stage) }
                $w = if ($stage -ceq 'finish') { $review } else { [HubHostedInstall]::Find($pidOwned) }
                if ($w -ne [IntPtr]::Zero) {
                    Require-Standard $repair $Installer
                    switch -CaseSensitive ($stage) {
                        'options' {
                            if ([HubHostedInstall]::SelectRepairOption($w,$pidOwned)) {
                                $done = [HubHostedInstall]::Advance($w,$pidOwned,'options',$application)
                            }
                        }
                        'review' {
                            $done = [HubHostedInstall]::AdvanceRepairReview($w,$pidOwned,$application)
                            if ($done) { $review = $w }
                        }
                        'finish' { $done = [HubHostedInstall]::AdvanceRepairFinish($w,$pidOwned,$application) }
                        default { $done = [HubHostedInstall]::Advance($w,$pidOwned,$stage,$application) }
                    }
                }
                if (-not $done) { Start-Sleep -Milliseconds 150 }
            } while (-not $done -and $time.ElapsedMilliseconds -lt 65000)
            if (-not $done) { throw ('Normal repair step unconfirmed: ' + $stage) }
            Write-Output ('HUB_NORMAL_REPAIR_WITNESS stage=' + $stage)
        }
        if (-not $repair.WaitForExit(15000) -or $repair.ExitCode -ne 0 -or
            -not $outTask.Wait(1500) -or -not $errTask.Wait(1500) -or
            $outTask.Result -ceq 'overflow' -or $errTask.Result -cne 'empty') {
            throw 'Normal repair retirement or streams were not verified.'
        }
    } finally {
        if (-not $repair.HasExited) {
            $repair.Kill($true)
            if (-not $repair.WaitForExit(5000)) { throw 'Owned repair process did not retire.' }
        }
        $repair.Dispose()
    }
    if (@(Get-CimInstance Win32_Process -Filter "Name='Diagnostic Hub.exe'" -ErrorAction Stop).Count -ne 0) {
        throw 'Hub still active after repair.'
    }
    foreach ($dir in @($parent,$application,$profile)) { Confirm-Directory $dir }
    if ((Read-OwnedData $marker 128).Length -ne 48 -or (Get-FileHash -LiteralPath $marker).Hash -cne $markerDigest) {
        throw 'Owned profile marker changed during repair.'
    }
    $post = Read-OwnedJson $application $infoName
    $postOwner = Read-OwnedJson $application $ownerName
    $installed = Read-OwnedJson $application $manifestName
    $stagedInput = Read-OwnedData $Staged 131072
    if ((Get-FileHash -LiteralPath $stagedInput.FullName).Hash.ToLowerInvariant() -cne $ExpectedManifest) {
        throw 'Selected staged manifest changed after repair.'
    }
    $shipped = Get-Content -LiteralPath $stagedInput.FullName -Raw | ConvertFrom-Json
    if ($post.installationId -cne $prior.installationId -or $post.profile -cne 'dedicated' -or
        $postOwner.installationId -cne $prior.installationId -or $postOwner.root -ine $application -or
        $postOwner.transactionId -ceq $priorOwner.transactionId -or
        $postOwner.transactionId -cnotmatch '^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$' -or
        $installed.sourceCommit -cne $shipped.sourceCommit -or $installed.layout -cne 'windows-nsis' -or
        $installed.files.Count -ne 74 -or $shipped.files.Count -ne 72 -or
        $post.manifestSHA256 -cne (Get-FileHash -LiteralPath (Join-Path $application $manifestName)).Hash.ToLowerInvariant()) {
        throw 'Repair did not produce a new owned transaction with the selected payload.'
    }
    $expected = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($item in $installed.files) { $expected.Add($item.path,$item) }
    foreach ($item in $shipped.files) {
        if (-not $expected.ContainsKey($item.path) -or $expected[$item.path].bytes -ne $item.bytes -or
            $expected[$item.path].sha256 -cne $item.sha256) { throw 'Repair manifest differs from the staged payload.' }
    }
    foreach ($item in $installed.files) {
        if ($item.path -cnotmatch '^[A-Za-z0-9_.+ ()/-]+$' -or $item.path.StartsWith('/') -or
            $item.path -match '(?:^|/)\.{1,2}(?:/|$)' -or $item.sha256 -cnotmatch '^[a-f0-9]{64}$') { throw 'Invalid repaired path.' }
        $file = $application
        $parts = $item.path.Split('/')
        for ($i=0; $i -lt $parts.Count; $i++) {
            $file = Join-Path $file $parts[$i]
            if ($i -lt $parts.Count-1) { Confirm-Directory $file }
        }
        if ((Read-OwnedData $file 536870912).Length -ne $item.bytes -or
            (Get-FileHash -LiteralPath $file).Hash.ToLowerInvariant() -cne $item.sha256) {
            throw 'Repaired file differs from the selected payload.'
        }
    }
    Require-SetupIdentity $Installer
    Write-Output 'HUB_NORMAL_REPAIR diagnostic-only; same-owned-profile=preserved; owned-transaction=changed; payload=verified'
}
