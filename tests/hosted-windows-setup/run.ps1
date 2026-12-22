$ErrorActionPreference='Stop'
if ($env:GITHUB_REF -cne 'refs/heads/ci/v060-windows-assisted-setup-node-20261222' -or
    $env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or
    $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or
    $env:RUNNER_ARCH -cne 'X64' -or $env:GITHUB_RUN_ATTEMPT -cne '1' -or
    -not [Environment]::UserInteractive) { throw 'Require disposable interactive GitHub-hosted Windows x64.' }
Add-Type -LiteralPath "$PWD/tests/hosted-windows-standard-downloader/TargetToken.cs"
$name='Diagnostic-Hub-Windows-x64-Setup.exe'
$archive=Get-Item -LiteralPath "$PWD/release/$name"
$setupSha=(Get-FileHash -LiteralPath $archive.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
$info=Get-Content -LiteralPath "$($archive.FullName).info.json" -Raw | ConvertFrom-Json
$version=(Get-Content -LiteralPath "$PWD/package.json" -Raw | ConvertFrom-Json).version
$tree=(& git rev-parse 'HEAD^{tree}').Trim()
if ($LASTEXITCODE -ne 0 -or $info.sha256 -cne $setupSha -or $info.bytes -ne $archive.Length -or
    $info.commit -cne $env:GITHUB_SHA -or $info.version -cne $version) { throw 'Exact source/package mismatch.' }
$addon="$env:HUB_COMPILE_ROOT/build/windows_installer_authority.node"
$addonSha=(Get-FileHash -LiteralPath $addon -Algorithm SHA256).Hash.ToLowerInvariant()
$compile=Get-Content -LiteralPath "$env:HUB_COMPILE_ROOT/source-identity.json" -Raw | ConvertFrom-Json
$selected=$compile.nodeExecutable
$declared=[IO.Path]::GetFullPath((Join-Path $env:RUNNER_TOOL_CACHE 'node/24.22.0/x64/node.exe'))
if ($compile.sourceCommit -cne $env:GITHUB_SHA -or $compile.sourceTree -cne $tree -or
    $compile.selectedNode -cne 'v24.22.0' -or $selected.platform -cne 'win32' -or
    $selected.arch -cne 'x64' -or [string]$selected.path -ine $declared -or
    $selected.sha256 -cnotmatch '^[a-f0-9]{64}
$accountName='hubs'+[Guid]::NewGuid().ToString('N').Substring(0,12)
$password=[Security.SecureString]::new()
$random=[Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
foreach ($c in ('Aa5!'+[Convert]::ToBase64String($random)).ToCharArray()) { $password.AppendChar($c) }
[Array]::Clear($random,0,$random.Length)
$password.MakeReadOnly()
$account=$null; $child=$null; $phase='account'; $cleanExit=$false
try {
    $account=New-LocalUser -Name $accountName -Password $password -Description 'Disposable Hub assisted Setup CI' -AccountExpires ((Get-Date).AddMinutes(15))
    if ($null -eq $account -or $account.Name -cne $accountName -or -not $account.SID) { throw 'Account identity unavailable.' }
    $sid=$account.SID.Value
    $phase='stage'
    $root=Join-Path $env:ProgramData ('HubAssistedSetupCI-'+[Guid]::NewGuid().ToString('N'))
    if (Test-Path -LiteralPath $root) { throw 'Scratch already exists.' }
    $entry=New-Item -ItemType Directory -Path $root
    if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Aliased scratch.' }
    $acl=Get-Acl -LiteralPath $root
    $acl.SetAccessRuleProtection($true,$false)
    $author=[Security.Principal.WindowsIdentity]::GetCurrent().User
    foreach ($principal in @($author,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'),$account.SID)) {
        $rights=if ($principal -eq $account.SID) {'ReadAndExecute'} else {'FullControl'}
        $rule=[Security.AccessControl.FileSystemAccessRule]::new($principal,$rights,'ContainerInherit,ObjectInherit','None','Allow')
        $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $root -AclObject $acl
    $sources=[ordered]@{
        'node.exe'=$node
        'driver.ps1'="$PSScriptRoot/driver.ps1"
        'install.cjs'="$PSScriptRoot/install.cjs"
        'integrations.ps1'="$PSScriptRoot/integrations.ps1"
        'windows_installer_authority.node'=$addon
    }
    $sources.Add($name,$archive.FullName)
    $sources.Add($name+'.info.json',$archive.FullName+'.info.json')
    foreach($relative in $sources.Keys) {
        $item=Get-Item -LiteralPath $sources[$relative]
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Aliased input.' }
        $dest=Join-Path $root $relative
        Copy-Item -LiteralPath $item.FullName -Destination $dest
        if ((Get-FileHash -LiteralPath $dest).Hash -cne (Get-FileHash -LiteralPath $item.FullName).Hash) { throw 'Stage copy changed.' }
    }
    $phase='standard-child'
    $start=[Diagnostics.ProcessStartInfo]::new()
    $start.FileName=Join-Path $env:WINDIR 'System32/WindowsPowerShell/v1.0/powershell.exe'
    $start.WorkingDirectory=$root
    $start.UseShellExecute=$false
    $start.UserName=$accountName
    $start.Domain=$env:COMPUTERNAME
    $start.Password=$password
    $start.LoadUserProfile=$true
    $start.RedirectStandardOutput=$true
    $start.RedirectStandardError=$true
    foreach($arg in @('-NoLogo','-NoProfile','-File',(Join-Path $root 'driver.ps1'),$env:GITHUB_SHA,$tree,$env:GITHUB_RUN_ID,$sid,$setupSha,([string]$archive.Length),$addonSha,$version)) {
        $start.ArgumentList.Add($arg)
    }
    $child=[Diagnostics.Process]::Start($start)
    if ($null -eq $child -or $child.SafeHandle.IsInvalid -or $child.SafeHandle.IsClosed) { throw 'Owned child unavailable.' }
    $out=$child.StandardOutput.ReadToEndAsync(); $err=$child.StandardError.ReadToEndAsync()
    $facts=[HubHostedTargetToken]::Observe($child)
    if ($facts.pid -ne $child.Id -or $facts.image -ine $start.FileName -or $facts.token.userSid -cne $sid -or
        $facts.token.isElevated -or $facts.token.hasAdministratorsSid -or $facts.token.elevationType -ne 1 -or
        $facts.token.integrityRid -ne 8192 -or $child.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId) {
        throw 'Wrong child process owner/session.'
    }
    if (-not $child.WaitForExit(115000) -or -not $out.Wait(3000) -or -not $err.Wait(3000)) { throw 'Owned observation deadline; no forced termination.' }
    $cleanExit=$true
    if ($out.Result.Length -gt 4096 -or $err.Result.Length -gt 4096) { throw 'Output exceeds budget.' }
    foreach($line in (($out.Result+"`n"+$err.Result) -split '\r?\n')) {
        if($line -cmatch '^HUB_ASSISTED_SETUP_(?:FAILURE phase=[a-z-]{1,32}|DIAGNOSTIC \{[a-zA-Z0-9{}:"_. ,-]{100,1600}\})$'){ Write-Output $line }
    }
    if ($child.ExitCode -ne 0 -or $err.Result.Length -ne 0 -or @($out.Result -split '\r?\n' | Where-Object { $_ -cmatch '^HUB_ASSISTED_SETUP_DIAGNOSTIC ' }).Count -ne 1) { throw 'No successful observation.' }
} catch {
    Write-Output ('HUB_ASSISTED_SETUP_HOST_FAILURE stage='+$phase)
    throw 'Assisted setup diagnostic did not pass.'
} finally {
    if ($null -ne $child) { $child.Dispose() }
    if ($null -ne $account -and ($cleanExit -or $phase -ne 'standard-child')) {
        Remove-LocalUser -SID $account.SID -ErrorAction Stop
    }
    # Unknown live effects are retained on disposable host until expiry; no kill or deletion.
    $password.Dispose()
}
) { throw 'Missing exact compile-time Node identity.' }
$item=Get-Item -LiteralPath $declared -Force
if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
    $item.Length -ne $selected.bytes -or $item.Length -gt 268435456 -or $item.Length -le 0 -or
    (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash.ToLowerInvariant() -cne $selected.sha256) {
    throw 'Compile-time Node changed.'
}
$node=$item.FullName
$attest=& $node -p "JSON.stringify({path:require('node:fs').realpathSync.native(process.execPath),version:process.version,platform:process.platform,arch:process.arch})"
if ($LASTEXITCODE -ne 0 -or @($attest).Count -ne 1) { throw 'Exact Node did not attest.' }
$runtime=$attest | ConvertFrom-Json
if ($runtime.path -ine $selected.path -or $runtime.version -cne $compile.selectedNode -or
    $runtime.platform -cne $selected.platform -or $runtime.arch -cne $selected.arch) { throw 'Incorrect Node identity.' }
$accountName='hubs'+[Guid]::NewGuid().ToString('N').Substring(0,12)
$password=[Security.SecureString]::new()
$random=[Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
foreach ($c in ('Aa5!'+[Convert]::ToBase64String($random)).ToCharArray()) { $password.AppendChar($c) }
[Array]::Clear($random,0,$random.Length)
$password.MakeReadOnly()
$account=$null; $child=$null; $phase='account'; $cleanExit=$false
try {
    $account=New-LocalUser -Name $accountName -Password $password -Description 'Disposable Hub assisted Setup CI' -AccountExpires ((Get-Date).AddMinutes(15))
    if ($null -eq $account -or $account.Name -cne $accountName -or -not $account.SID) { throw 'Account identity unavailable.' }
    $sid=$account.SID.Value
    $phase='stage'
    $root=Join-Path $env:ProgramData ('HubAssistedSetupCI-'+[Guid]::NewGuid().ToString('N'))
    if (Test-Path -LiteralPath $root) { throw 'Scratch already exists.' }
    $entry=New-Item -ItemType Directory -Path $root
    if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Aliased scratch.' }
    $acl=Get-Acl -LiteralPath $root
    $acl.SetAccessRuleProtection($true,$false)
    $author=[Security.Principal.WindowsIdentity]::GetCurrent().User
    foreach ($principal in @($author,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'),$account.SID)) {
        $rights=if ($principal -eq $account.SID) {'ReadAndExecute'} else {'FullControl'}
        $rule=[Security.AccessControl.FileSystemAccessRule]::new($principal,$rights,'ContainerInherit,ObjectInherit','None','Allow')
        $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $root -AclObject $acl
    $sources=[ordered]@{
        'node.exe'=$node
        'driver.ps1'="$PSScriptRoot/driver.ps1"
        'install.cjs'="$PSScriptRoot/install.cjs"
        'integrations.ps1'="$PSScriptRoot/integrations.ps1"
        'windows_installer_authority.node'=$addon
    }
    $sources.Add($name,$archive.FullName)
    $sources.Add($name+'.info.json',$archive.FullName+'.info.json')
    foreach($relative in $sources.Keys) {
        $item=Get-Item -LiteralPath $sources[$relative]
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Aliased input.' }
        $dest=Join-Path $root $relative
        Copy-Item -LiteralPath $item.FullName -Destination $dest
        if ((Get-FileHash -LiteralPath $dest).Hash -cne (Get-FileHash -LiteralPath $item.FullName).Hash) { throw 'Stage copy changed.' }
    }
    $phase='standard-child'
    $start=[Diagnostics.ProcessStartInfo]::new()
    $start.FileName=Join-Path $env:WINDIR 'System32/WindowsPowerShell/v1.0/powershell.exe'
    $start.WorkingDirectory=$root
    $start.UseShellExecute=$false
    $start.UserName=$accountName
    $start.Domain=$env:COMPUTERNAME
    $start.Password=$password
    $start.LoadUserProfile=$true
    $start.RedirectStandardOutput=$true
    $start.RedirectStandardError=$true
    foreach($arg in @('-NoLogo','-NoProfile','-File',(Join-Path $root 'driver.ps1'),$env:GITHUB_SHA,$tree,$env:GITHUB_RUN_ID,$sid,$setupSha,([string]$archive.Length),$addonSha,$version)) {
        $start.ArgumentList.Add($arg)
    }
    $child=[Diagnostics.Process]::Start($start)
    if ($null -eq $child -or $child.SafeHandle.IsInvalid -or $child.SafeHandle.IsClosed) { throw 'Owned child unavailable.' }
    $out=$child.StandardOutput.ReadToEndAsync(); $err=$child.StandardError.ReadToEndAsync()
    $facts=[HubHostedTargetToken]::Observe($child)
    if ($facts.pid -ne $child.Id -or $facts.image -ine $start.FileName -or $facts.token.userSid -cne $sid -or
        $facts.token.isElevated -or $facts.token.hasAdministratorsSid -or $facts.token.elevationType -ne 1 -or
        $facts.token.integrityRid -ne 8192 -or $child.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId) {
        throw 'Wrong child process owner/session.'
    }
    if (-not $child.WaitForExit(115000) -or -not $out.Wait(3000) -or -not $err.Wait(3000)) { throw 'Owned observation deadline; no forced termination.' }
    $cleanExit=$true
    if ($out.Result.Length -gt 4096 -or $err.Result.Length -gt 4096) { throw 'Output exceeds budget.' }
    foreach($line in (($out.Result+"`n"+$err.Result) -split '\r?\n')) {
        if($line -cmatch '^HUB_ASSISTED_SETUP_(?:FAILURE phase=[a-z-]{1,32}|DIAGNOSTIC \{[a-zA-Z0-9{}:"_. ,-]{100,1600}\})$'){ Write-Output $line }
    }
    if ($child.ExitCode -ne 0 -or $err.Result.Length -ne 0 -or @($out.Result -split '\r?\n' | Where-Object { $_ -cmatch '^HUB_ASSISTED_SETUP_DIAGNOSTIC ' }).Count -ne 1) { throw 'No successful observation.' }
} catch {
    Write-Output ('HUB_ASSISTED_SETUP_HOST_FAILURE stage='+$phase)
    throw 'Assisted setup diagnostic did not pass.'
} finally {
    if ($null -ne $child) { $child.Dispose() }
    if ($null -ne $account -and ($cleanExit -or $phase -ne 'standard-child')) {
        Remove-LocalUser -SID $account.SID -ErrorAction Stop
    }
    # Unknown live effects are retained on disposable host until expiry; no kill or deletion.
    $password.Dispose()
}
