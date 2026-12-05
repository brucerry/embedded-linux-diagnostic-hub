# The selected disposable Windows standard-user controller owns this stage.
function Get-RealProfile([string]$Profile) {
    $dir=Get-Item -LiteralPath $Profile -Force
    if (-not $dir.PSIsContainer -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Profile scope refused.' }
    $lines=@(& (Join-Path $PSScriptRoot 'hub-node.exe') (Join-Path $PSScriptRoot 'portable-real-profile.mjs') --snapshot-real $dir.FullName)
    if ($LASTEXITCODE -ne 0 -or $lines.Count -ne 1 -or $lines[0].Length -gt 768) { throw 'Portable profile receipt refused.' }
    $x=$lines[0] | ConvertFrom-Json
    if ($x.profileIdentity -cnotmatch '^[a-f0-9]{64}$' -or $x.aggregate.sha256 -cnotmatch '^[a-f0-9]{64}$' -or
        $x.preferencesSHA256 -cnotmatch '^[a-f0-9]{64}$' -or $x.localStateSHA256 -cnotmatch '^[a-f0-9]{64}$') { throw 'Native profile receipt missing fields.' }
    return $lines[0]
}
function Start-RealPortableProfile([string]$LauncherPath,[string]$OwnedHome) {
    $sha='e8efaf74152a8d116e180a0f7c3ea8abe24658801e5210db01728240895c2224'
    $exe=Get-Item -LiteralPath $LauncherPath -Force
    if ($exe.PSIsContainer -or ($exe.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $exe.Length -ne 102619027 -or
        (Get-FileHash -LiteralPath $LauncherPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $sha) { throw 'Old exact portable refused.' }
    $privateTemp=Join-Path $OwnedHome 'legacy-extract'
    if (Test-Path -LiteralPath $privateTemp) { throw 'Old extraction path not empty.' }
    [void][IO.Directory]::CreateDirectory($privateTemp)
    $tmpItem=Get-Item -LiteralPath $privateTemp -Force
    if ($tmpItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Old extraction path alias.' }
    $oldProfiles=@('Diagnostic Hub','embedded-linux-diagnostic-hub') | ForEach-Object { Join-Path $env:APPDATA $_ }
    if (@($oldProfiles | Where-Object {Test-Path -LiteralPath $_}).Count) { throw 'Old profile already exists.' }
    $pInfo=[Diagnostics.ProcessStartInfo]::new()
    $pInfo.FileName=$LauncherPath
    $pInfo.WorkingDirectory=$OwnedHome
    $pInfo.UseShellExecute=$false
    $pInfo.RedirectStandardOutput=$true
    $pInfo.RedirectStandardError=$true
    $pInfo.Environment.Clear()
    foreach($n in @('SystemRoot','WINDIR','SystemDrive','PATH','PATHEXT','COMSPEC','USERPROFILE','APPDATA','LOCALAPPDATA','ProgramData','ProgramFiles','ProgramFiles(x86)','CommonProgramFiles','USERNAME','USERDOMAIN','HOMEDRIVE','HOMEPATH','OS','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE')){
        $v=[Environment]::GetEnvironmentVariable($n)
        if ($v) {$pInfo.Environment[$n]=$v}
    }
    $pInfo.Environment['TEMP']=$privateTemp
    $pInfo.Environment['TMP']=$privateTemp
    if ($pInfo.ArgumentList.Count -ne 0 -or $pInfo.Arguments.Length -ne 0) { throw 'Portable default profile requires normal launch.' }
    $launcher=[Diagnostics.Process]::Start($pInfo)
    if ($null -eq $launcher -or $launcher.SafeHandle.IsInvalid) { throw 'Old portable launcher unavailable.' }
    $child=$null; $ownerVerified=$false
    try {
        $out=[HubAppStreamPresence]::Read($launcher.StandardOutput)
        $err=[HubAppStreamPresence]::Read($launcher.StandardError)
        Require-Standard $launcher $LauncherPath
        $lt=$launcher.StartTime.ToFileTimeUtc()
        $deadline=[Diagnostics.Stopwatch]::StartNew()
        while ($null -eq $child -and $deadline.ElapsedMilliseconds -lt 60000) {
            if($launcher.HasExited){throw 'Old wrapper retired before an app window.'}
            $rows=@(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($launcher.Id) AND Name='Diagnostic Hub.exe'" -ErrorAction Stop)
            if($rows.Count -gt 1){throw 'Ambiguous older app lineage.'}
            if($rows.Count -eq 1) {
                $row=$rows[0]
                $p=[Diagnostics.Process]::GetProcessById([int]$row.ProcessId)
                try {
                    $p.Refresh()
                    $same=$p.StartTime.ToFileTimeUtc() -ge $lt
                    $img=$row.ExecutablePath
                    if (-not $same -or -not $img -or
                        -not $img.StartsWith($privateTemp+'\',[StringComparison]::OrdinalIgnoreCase) -or
                        [IO.Path]::GetFileName($img) -cne 'Diagnostic Hub.exe') { throw 'Old GUI image outside owned extraction.' }
                    Require-Standard $p $img
                    $fi=Get-Item -LiteralPath $img -Force
                    if ($fi.PSIsContainer -or ($fi.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
                        ($fi.VersionInfo.ProductVersion -notmatch '\A0\.5\.2(?:\.0)?\z')) { throw 'Wrong old runtime version.' }
                    if ($p.MainWindowHandle -ne [IntPtr]::Zero -and $p.MainWindowTitle -match 'Diagnostic Hub'){
                        $child=$p; $ownerVerified=$true
                    }
                } finally { if ($null -eq $child) {$p.Dispose()} }
            }
            if ($null -eq $child) { Start-Sleep -Milliseconds 200 }
        }
        if (-not $ownerVerified) { throw 'Normal portable window not confirmed.' }
        Write-Information 'HUB_REAL_PORTABLE_PHASE prior-window' -InformationAction Continue
        if (-not $child.CloseMainWindow()) { throw 'Normal portable close not posted.' }
        Write-Information 'HUB_REAL_PORTABLE_PHASE close-posted' -InformationAction Continue
        if (-not $child.WaitForExit(20000) -or $child.ExitCode -ne 0) { throw 'Normal portable child exit not confirmed.' }
        Write-Information 'HUB_REAL_PORTABLE_PHASE child-exited' -InformationAction Continue
        if (-not $launcher.WaitForExit(15000) -or $launcher.ExitCode -ne 0) { throw 'Normal portable wrapper exit not confirmed.' }
        Write-Information 'HUB_REAL_PORTABLE_PHASE wrapper-exited' -InformationAction Continue
        if (-not $out.Wait(1500) -or -not $err.Wait(1500)) { throw 'Old portable streams did not drain.' }
        Write-Information 'HUB_REAL_PORTABLE_PHASE streams-drained' -InformationAction Continue
        if ($out.Result -ceq 'overflow' -or $err.Result -cne 'empty') { throw 'Old portable output was not admitted.' }
        Write-Information 'HUB_REAL_PORTABLE_PHASE streams-admitted' -InformationAction Continue
        $timer=[Diagnostics.Stopwatch]::StartNew()
        do {
            $left=@(Get-CimInstance Win32_Process -Filter "Name='Diagnostic Hub.exe'" -ErrorAction Stop | Where-Object {
                $_.ExecutablePath -and $_.ExecutablePath.StartsWith($privateTemp+'\',[StringComparison]::OrdinalIgnoreCase)
            })
            if ($left.Count -eq 0) { break }
            if ($timer.ElapsedMilliseconds -gt 10000) {throw 'Old portable helper remained.'}
            Start-Sleep -Milliseconds 200
        } while($true)
        Write-Information 'HUB_REAL_PORTABLE_PHASE no-helpers' -InformationAction Continue
        $found=@($oldProfiles | Where-Object {Test-Path -LiteralPath $_ -PathType Container})
        if ($found.Count -ne 1) {throw 'Old default profile identity is missing or ambiguous.'}
        Write-Information 'HUB_REAL_PORTABLE_PHASE one-profile' -InformationAction Continue
        $baseline=Get-RealProfile $found[0]
        Write-Information 'HUB_REAL_PORTABLE_PHASE snapshot-read' -InformationAction Continue
        if ((Get-FileHash -LiteralPath $LauncherPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $sha) {throw 'Old pinned portable bytes changed.'}
        return [pscustomobject]@{profile=$found[0]; baseline=$baseline; closed=$true}
    } finally {
        if ($ownerVerified -and $child -and -not $child.HasExited) {$child.Kill($true); [void]$child.WaitForExit(5000)}
        if ($child) {$child.Dispose()}
        if (-not $launcher.HasExited) {$launcher.Kill();[void]$launcher.WaitForExit(5000)}
        $launcher.Dispose()
    }
}
