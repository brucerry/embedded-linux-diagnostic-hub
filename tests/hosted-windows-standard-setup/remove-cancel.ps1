# Invoked only by the protected hosted standard-user installer controller, after
# it verifies the Setup bytes and has independently checked the installed payload.
function Invoke-HubObserveAndCancelRemoval([string]$Root,[string]$InstallationId,[string]$Node,[string]$UninstallerSHA256,[long]$UninstallerBytes,[switch]$ConfirmRemove) {
    if (-not $IsWindows -or -not [Environment]::UserInteractive -or
        [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $AccountSid) {
        throw 'Removal observer requires the selected disposable account.'
    }
    $stageRoot=Get-Item -LiteralPath $PSScriptRoot -Force
    if (-not $stageRoot.PSIsContainer -or ($stageRoot.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $stageRoot.Parent.FullName -ine [Environment]::GetFolderPath('CommonApplicationData') -or
        $stageRoot.Name -cnotmatch '^HubCI-[a-f0-9]{32}$') { throw 'Removal staging root refused.' }
    $acl=Get-Acl -LiteralPath $stageRoot.FullName
    $access=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]) |
        Where-Object {$_.IdentityReference.Value -ceq $AccountSid})
    $write=[Security.AccessControl.FileSystemRights]'Write,Delete,ChangePermissions,TakeOwnership,DeleteSubdirectoriesAndFiles'
    if (-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ceq $AccountSid -or
        $access.Count -ne 1 -or $access[0].AccessControlType -ne 'Allow' -or
        ($access[0].FileSystemRights -band $write)) { throw 'Removal staging permissions refused.' }
    $mode = if ($ConfirmRemove) {'confirm-normal'} else {'observe-cancel'}
    $ticketName = if ($ConfirmRemove) {'remove-normal-admission.txt'} else {'remove-cancel-admission.txt'}
    $grant=Get-Item -LiteralPath (Join-Path $PSScriptRoot $ticketName) -Force
    if ($grant.PSIsContainer -or ($grant.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $grant.Length -gt 200 -or [IO.File]::ReadAllText($grant.FullName) -cne
        ('github-hosted-windows-x64|' + $mode + '|' + $AccountSid + '|' + $Source)) {
        throw 'Missing observe-and-cancel admission.'
    }
    foreach ($name in @('NODE_OPTIONS','NODE_PATH')) {
        if ($null -ne [Environment]::GetEnvironmentVariable($name)) {throw 'Unexpected Node environment override.'}
    }
    $app=[IO.Path]::GetFullPath($Root)
    Add-Type -LiteralPath (Join-Path $PSScriptRoot 'remove-launch.cs')
    . (Join-Path $PSScriptRoot 'remove-inventory.ps1')
    if ($InstallationId -cnotmatch '^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$' -or
        $UninstallerSHA256 -cnotmatch '^[a-f0-9]{64}$' -or
        -not [HubRemoveLaunch]::IsOwnedShape($app,(Join-Path ([IO.Path]::GetDirectoryName($app)) 'nsis-private')) -or
        [IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName($app)) -ine [Environment]::GetFolderPath('UserProfile')) {
        throw 'Removal canary root refused.'
    }
    $profileBase=$env:APPDATA
    $p=Get-Item -LiteralPath $profileBase -Force
    while ($null -ne $p) {
        if ($p.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Removal canary ancestor is aliased.'}
        $p=$p.Parent
    }
    foreach ($part in @('DiagnosticHub','profiles',$InstallationId,'reports')) {
        $profileBase=Join-Path $profileBase $part
        if (-not (Test-Path -LiteralPath $profileBase)) {[void](New-Item -Type Directory -Path $profileBase)}
        $q=Get-Item -LiteralPath $profileBase -Force
        if (-not $q.PSIsContainer -or ($q.Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw 'Removal canary folder is aliased.'}
    }
    foreach ($tag in @((Join-Path $profileBase 'hub-ci-removal-report.txt'),
             (Join-Path ([IO.Path]::GetDirectoryName($profileBase)) 'hub-ci-removal-profile.txt'),
             (Join-Path ([IO.Path]::GetDirectoryName($app)) 'hub-ci-removal-sibling.txt'))) {
        $marker=[IO.File]::Open($tag,'CreateNew','Write','None')
        try {
            $canary=[Security.Cryptography.RandomNumberGenerator]::GetBytes(48)
            $marker.Write($canary,0,$canary.Length)
        } finally {$marker.Dispose()}
    }
    $beforeSnapshot=Get-HubRemovalInventory $app $InstallationId $AccountSid 'before'
    $before=$beforeSnapshot | ConvertTo-Json -Compress -Depth 8
    $beforeMarks=$beforeSnapshot.marks | ConvertTo-Json -Compress -Depth 8
    $temp=Join-Path ([IO.Path]::GetDirectoryName($app)) 'nsis-private'
    Add-Type -LiteralPath (Join-Path $PSScriptRoot 'remove-observer.cs')
    if (-not [HubRemoveLaunch]::IsOwnedShape($app,$temp) -or (Test-Path -LiteralPath $temp)) {
        throw 'Removal private temp is not fresh.'
    }
    [void](New-Item -Type Directory -Path $temp)
    $original=Join-Path $app 'Uninstall Diagnostic Hub.exe'
    $savedTemp=$env:TEMP
    $savedTmp=$env:TMP
    $launch=$null
    $child=$null
    $origFile=$null
    $copyFile=$null
    try {
        $origFile=[IO.File]::Open($original,'Open','Read','Read')
        if ($origFile.Length -le 0 -or $origFile.Length -gt 268435456 -or $origFile.Length -ne $UninstallerBytes) {throw 'Uninstaller size refused.'}
        $expectedSHA=(Get-FileHash -InputStream $origFile).Hash.ToLowerInvariant()
        if ($expectedSHA -cne $UninstallerSHA256) {throw 'Uninstaller differs from reviewed installed manifest.'}
        $env:TEMP=$temp
        $env:TMP=$temp
        $launch=[HubRemoveLaunch]::CreatePaused($app,$temp)
        Require-Standard $launch.Process $original
        $birth=$launch.Born
        $parentId=$launch.Process.Id
        $launch.StartVerified($birth)
        if (-not $launch.Process.WaitForExit(12000) -or $launch.Process.ExitCode -ne 0) {
            throw 'Normal uninstaller did not finish its initial handoff.'
        }
        Write-Output 'HUB_REMOVE_CANCEL stage=launcher-handoff'
        $timer=[Diagnostics.Stopwatch]::StartNew()
        do {
            $rows=@(Get-CimInstance Win32_Process -Filter "ParentProcessId=$parentId" -OperationTimeoutSec 5 |
                Where-Object { $_.Name -cmatch '^Un_[A-Z]\.exe$' })
            if ($rows.Count -gt 1) { throw 'Ambiguous uninstaller copy lineage.' }
            if ($rows.Count -eq 0) {Start-Sleep -Milliseconds 200}
        } while ($rows.Count -eq 0 -and $timer.ElapsedMilliseconds -lt 8000)
        if ($rows.Count -ne 1) {throw 'Private uninstaller copy was not found.'}
        $row=$rows[0]
        $image=[string]$row.ExecutablePath
        $expectedDir=Join-Path $temp '~nsu.tmp'
        if ($image -ine (Join-Path $expectedDir $row.Name)) {throw 'Uninstaller copy outside the private temp.'}
        foreach ($path in @($temp,$expectedDir,$image)) {
            if ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw 'Uninstaller copy path is aliased.'
            }
        }
        $child=[Diagnostics.Process]::GetProcessById([int]$row.ProcessId)
        if ($child.SafeHandle.IsInvalid -or $child.SafeHandle.IsClosed) {throw 'Copy handle unavailable.'}
        $childTime=$child.StartTime.ToFileTimeUtc()
        $rowTime=$row.CreationDate.ToFileTimeUtc()
        if ([Math]::Abs($childTime-$rowTime) -gt 10) { throw 'CIM process birth differs from open handle.' }
        Require-Standard $child $image
        $copyFile=[IO.File]::Open($image,'Open','Read','Read')
        if ($copyFile.Length -ne $origFile.Length) { throw 'Copied uninstaller size differs.'}
        $copySHA=(Get-FileHash -InputStream $copyFile).Hash.ToLowerInvariant()
        Require-Standard $child $image
        if ($child.StartTime.ToFileTimeUtc() -ne $childTime) {throw 'Copy process changed.'}
        $json=[ordered]@{
            expected=@{root=$app;temp=$temp;sid=$AccountSid;sha256=$expectedSHA}
            launcher=@{pid=$parentId;born=$birth;exited=[string]$launch.Process.ExitTime.ToFileTimeUtc();exitCode=0;
                       image=$original;sid=$AccountSid;sha256=$expectedSHA;standardToken=$true;retainedHandle=$true}
            child=@{pid=$child.Id;born=[string]$childTime;parentPid=[int]$row.ParentProcessId;image=$image;
                    sid=$AccountSid;sha256=$copySHA;commandLine=[string]$row.CommandLine;standardToken=$true;
                    privateNonReparsePath=$true;recheckedHandle=$true}
        } | ConvertTo-Json -Compress -Depth 8
        $json | & $Node (Join-Path $PSScriptRoot 'remove-admit.mjs')
        if ($LASTEXITCODE -ne 0) {throw 'Uninstaller copy did not match expected lineage.'}
        Write-Output 'HUB_REMOVE_CANCEL stage=copy-bound'
        $timer.Restart()
        do {
            Require-Standard $child $image
            $window=[HubRemoveObserver]::FindUniqueConfirmation($child.Id,$app)
            if ($window -eq [IntPtr]::Zero) {Start-Sleep -Milliseconds 150}
        } while ($window -eq [IntPtr]::Zero -and $timer.ElapsedMilliseconds -lt 65000)
        Require-Standard $child $image
        if ($ConfirmRemove) {
            if ($window -eq [IntPtr]::Zero -or $child.StartTime.ToFileTimeUtc() -ne $childTime -or
                (Get-HubRemovalInventory $app $InstallationId $AccountSid 'before' | ConvertTo-Json -Compress -Depth 8) -cne $before) {
                throw 'Fresh removal inventory or identity differs.'
            }
            # The native worker must be able to move and delete its owned
            # installation; neither admission read handle is needed after the
            # child-held token, birth, image and file digests have matched.
            $origFile.Dispose(); $origFile=$null
            $copyFile.Dispose(); $copyFile=$null
            Require-Standard $child $image
            if ($child.StartTime.ToFileTimeUtc() -ne $childTime -or
                -not [HubRemoveObserver]::ConfirmOwnedRemovalOnce($window,$child.Id,$app)) {
                throw 'Scoped Uninstall action refused.'
            }
            Write-Output 'HUB_REMOVE_CONFIRM stage=uninstall-posted'
            $timer.Restart()
            $checked=$null
            do {
                Require-Standard $child $image
                if (-not (Test-Path -LiteralPath $app -ErrorAction Stop)) {
                    try {
                        $checked=Get-HubRemovalInventory $app $InstallationId $AccountSid 'after'
                    } catch { $checked=$null }
                }
                if ($null -eq $checked) {Start-Sleep -Milliseconds 250}
            } while ($null -eq $checked -and $timer.ElapsedMilliseconds -lt 90000)
            if ($null -eq $checked -or ($checked.marks | ConvertTo-Json -Compress -Depth 8) -cne $beforeMarks) {
                throw 'Exact removal inventory or preservation not observed before Finish.'
            }
            Require-Standard $child $image
            $timer.Restart()
            $finished=$false
            do {
                Require-Standard $child $image
                $finished=[HubRemoveObserver]::FinishOwnedRemovalOnce($window,$child.Id)
                if (-not $finished) {Start-Sleep -Milliseconds 150}
            } while (-not $finished -and $timer.ElapsedMilliseconds -lt 12000)
            if (-not $finished) {throw 'Exact Finish page not confirmed.'}
            Write-Output 'HUB_REMOVE_CONFIRM stage=finish-posted'
            if (-not $child.WaitForExit(15000) -or $child.ExitCode -ne 0) {
                throw 'Native uninstaller did not close normally.'
            }
            $final=Get-HubRemovalInventory $app $InstallationId $AccountSid 'after'
            if (($final | ConvertTo-Json -Compress -Depth 8) -cne ($checked | ConvertTo-Json -Compress -Depth 8)) {
                throw 'Post-exit inventory differs from Finish observation.'
            }
            $childPid=$child.Id
            $known=@(Get-CimInstance Win32_Process -Filter "ParentProcessId=$childPid OR ProcessId=$childPid OR Name='Diagnostic Hub.exe'" -OperationTimeoutSec 5)
            if ($known.Count -ne 0) {throw 'Residual uninstall process or Hub worker observed.'}
            Write-Output 'HUB_REMOVE_CONFIRM diagnostic-only; owned-entries-removed=true; fixtures-preserved=true; normal-exit=true'
            return
        }
        if (-not [HubRemoveObserver]::CancelBoundConfirmation($window,$child.Id,$app)) {
            throw 'Exact uninstall confirmation could not be safely canceled.'
        }
        Write-Output 'HUB_REMOVE_CANCEL stage=cancel-requested'
        if (-not $child.WaitForExit(12000) -or $child.ExitCode -ne 1) {
            throw 'NSIS copy did not terminate with normal Cancel status.'
        }
        $after=Get-HubRemovalInventory $app $InstallationId $AccountSid 'before' | ConvertTo-Json -Compress -Depth 8
        if ($before -cne $after) {throw 'Cancellation changed the owned integration or preservation markers.'}
        Write-Output 'HUB_REMOVE_CANCEL diagnostic-only; removed=false; fixtures-preserved=true'
    } finally {
        $env:TEMP=$savedTemp
        $env:TMP=$savedTmp
        if ($null -ne $copyFile) {$copyFile.Dispose()}
        if ($null -ne $origFile) {$origFile.Dispose()}
        if ($null -ne $child) {$child.Dispose()}
        if ($null -ne $launch) {$launch.Dispose()}
    }
}
