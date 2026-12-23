param([switch]$ProbeOnly)
$ErrorActionPreference='Stop'
if ($env:GITHUB_REF -cne 'refs/heads/ci/v060-windows-assisted-setup-startup-text-20261223' -or
    $env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or
    $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or
    $env:RUNNER_ARCH -cne 'X64' -or $env:GITHUB_RUN_ATTEMPT -cne '1' -or
    -not [Environment]::UserInteractive) { throw 'Require disposable interactive GitHub-hosted Windows x64.' }
Add-Type -LiteralPath "$PWD/tests/hosted-windows-standard-downloader/TargetToken.cs"
$name='Diagnostic-Hub-Windows-x64-Setup.exe'
$version=(Get-Content -LiteralPath "$PWD/package.json" -Raw | ConvertFrom-Json).version
$tree=(& git rev-parse 'HEAD^{tree}').Trim()
if ($LASTEXITCODE -ne 0 -or $tree -cnotmatch '^[a-f0-9]{40}$') { throw 'Source tree unavailable.' }
# Probe uses package-shaped sentinels and never stages or invokes Setup.
$setupSha='0'*64; $size='1'; $addonSha='1'*64
$mode=if($ProbeOnly){'probe'}else{'setup'}
if (-not $ProbeOnly) {
    $archive=Get-Item -LiteralPath "$PWD/release/$name"
    $setupSha=(Get-FileHash -LiteralPath $archive.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $size=[string]$archive.Length
    $info=Get-Content -LiteralPath "$($archive.FullName).info.json" -Raw | ConvertFrom-Json
    if ($info.sha256 -cne $setupSha -or $info.bytes -ne $archive.Length -or
        $info.commit -cne $env:GITHUB_SHA -or $info.version -cne $version) { throw 'Exact source/package mismatch.' }
    $addon="$env:HUB_COMPILE_ROOT/build/windows_installer_authority.node"
    $addonSha=(Get-FileHash -LiteralPath $addon -Algorithm SHA256).Hash.ToLowerInvariant()
}
$compile=Get-Content -LiteralPath "$env:HUB_COMPILE_ROOT/source-identity.json" -Raw | ConvertFrom-Json
$selected=$compile.nodeExecutable
$declared=[IO.Path]::GetFullPath((Join-Path $env:RUNNER_TOOL_CACHE 'node/24.22.0/x64/node.exe'))
if ($compile.sourceCommit -cne $env:GITHUB_SHA -or $compile.sourceTree -cne $tree -or
    $compile.selectedNode -cne 'v24.22.0' -or $selected.platform -cne 'win32' -or
    $selected.arch -cne 'x64' -or [string]$selected.path -ine $declared -or
    $selected.sha256 -cnotmatch '^[a-f0-9]{64}$') { throw 'Missing exact compile-time Node identity.' }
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
    }
    if (-not $ProbeOnly) {
        $sources.Add('install.cjs',"$PSScriptRoot/install.cjs")
        $sources.Add('integrations.ps1',"$PSScriptRoot/integrations.ps1")
        foreach($helper in @('location-prebind.cjs','location-probe-channel.cjs','location-pin-bridge.cjs','location-probe-response.cjs')) { $sources.Add($helper,"$PSScriptRoot/$helper") }
        $sources.Add('windows_installer_authority.node',$addon)
        $sources.Add($name,$archive.FullName)
        $sources.Add($name+'.info.json',$archive.FullName+'.info.json')
    }
    foreach($relative in $sources.Keys) {
        $item=Get-Item -LiteralPath $sources[$relative]
        if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Aliased input.' }
        $dest=Join-Path $root $relative
        Copy-Item -LiteralPath $item.FullName -Destination $dest
        if ((Get-FileHash -LiteralPath $dest).Hash -cne (Get-FileHash -LiteralPath $item.FullName).Hash) { throw 'Stage copy changed.' }
    }
    $phase='start-child'
    $start=[Diagnostics.ProcessStartInfo]::new()
    $start.FileName=[IO.Path]::GetFullPath((Join-Path $env:WINDIR 'System32/WindowsPowerShell/v1.0/powershell.exe'))
    $start.WorkingDirectory=$root
    $start.UseShellExecute=$false
    $start.UserName=$accountName
    $start.Domain=$env:COMPUTERNAME
    $start.Password=$password
    $start.LoadUserProfile=$true
    $start.RedirectStandardOutput=$true
    $start.RedirectStandardError=$true
    $start.RedirectStandardInput=$true
    $phase='literal-sid'
    if ($sid -cnotmatch '^S-1-5-21-[0-9-]+$') { throw 'Unexpected standard token identity.' }
    $phase='literal-driver'
    $file=Join-Path $root 'driver.ps1'
    if ($file -cnotmatch '^[A-Za-z]:\\[^\x00-\x1f''"]+\\driver\.ps1$') { throw 'Unexpected staged driver path.' }
    $driver=Get-Item -LiteralPath $file -Force
    if ($driver.FullName -ine $file -or $driver.PSIsContainer -or
        ($driver.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $driver.Length -le 0 -or $driver.Length -gt 16384) { throw 'Invalid staged driver identity.' }
    $phase='stage-config'
    if ($env:GITHUB_SHA -cnotmatch '^[a-f0-9]{40}$' -or $tree -cnotmatch '^[a-f0-9]{40}$' -or
        $env:GITHUB_RUN_ID -cnotmatch '^[1-9][0-9]{0,20}$' -or $setupSha -cnotmatch '^[a-f0-9]{64}$' -or
        $addonSha -cnotmatch '^[a-f0-9]{64}$' -or $size -cnotmatch '^[1-9][0-9]{0,10}$' -or
        $version -cnotmatch '^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$') { throw 'Invalid staged setup config.' }
    $configPath=Join-Path $root 'setup-input.json'
    $configJSON=([ordered]@{Commit=$env:GITHUB_SHA;Tree=$tree;Run=$env:GITHUB_RUN_ID;
        SetupSha=$setupSha;SetupBytes=$size;AddonSha=$addonSha;Version=$version;Mode=$mode} | ConvertTo-Json -Compress)
    $configBytes=[Text.Encoding]::ASCII.GetBytes($configJSON)
    $configHash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($configBytes))
    $cfg=[IO.FileStream]::new($configPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try { $cfg.Write($configBytes,0,$configBytes.Length) } finally { $cfg.Dispose() }
    $staged=Get-Item -LiteralPath $configPath -Force
    if ($staged.PSIsContainer -or ($staged.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $staged.Length -ne $configBytes.Length -or (Get-FileHash -LiteralPath $configPath).Hash -cne $configHash) {
        throw 'Staged setup config identity changed.'
    }
    $bootstrapCode=@'
param([string]$DriverPath,[string]$ExpectedSid)
$ErrorActionPreference='Stop'
try {
    [Console]::WriteLine('HUB_ASSISTED_SETUP_BOOTSTRAP script-entered')
    $source=Get-Item -LiteralPath $DriverPath -Force
    if ($source.PSIsContainer -or $source.Length -gt 16384 -or ($source.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Invalid staged driver.' }
    [Console]::WriteLine('HUB_ASSISTED_SETUP_BOOTSTRAP staged-source-visible')
    $tokens=$null; $errors=$null
    [void][System.Management.Automation.Language.Parser]::ParseFile($source.FullName,[ref]$tokens,[ref]$errors)
    if (@($errors).Count -gt 0) { [Console]::Error.WriteLine('HUB_ASSISTED_SETUP_BOOTSTRAP child-parser-refused'); exit 1 }
    [Console]::WriteLine('HUB_ASSISTED_SETUP_BOOTSTRAP child-parser-passed')
    $configPath=Join-Path $source.DirectoryName 'setup-input.json'
    $cfg=Get-Item -LiteralPath $configPath -Force
    if ($cfg.PSIsContainer -or $cfg.Length -le 0 -or $cfg.Length -gt 4096 -or
        ($cfg.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Invalid staged setup config.' }
    $raw=[IO.File]::ReadAllBytes($cfg.FullName)
    $sha=[Security.Cryptography.SHA256]::Create()
    try { $digest=[BitConverter]::ToString($sha.ComputeHash($raw)).Replace('-','') }
    finally { $sha.Dispose() }
    if ($raw.Length -ne $cfg.Length -or $digest -cne '__CONFIG_DIGEST__') { throw 'Staged setup config changed.' }
    $setupInput=ConvertFrom-Json -InputObject ([Text.Encoding]::ASCII.GetString($raw))
    if ($setupInput.Mode -cne '__EXPECTED_MODE__') { throw 'Unexpected staged setup mode.' }
    [Console]::WriteLine('HUB_ASSISTED_SETUP_BOOTSTRAP staged-config-verified')
    & $source.FullName -Commit $setupInput.Commit -Tree $setupInput.Tree -Run $setupInput.Run -Sid $ExpectedSid `
        -SetupSha $setupInput.SetupSha -SetupBytes $setupInput.SetupBytes -AddonSha $setupInput.AddonSha -Version $setupInput.Version -Mode $setupInput.Mode
    exit $LASTEXITCODE
} catch {
    $n=$_.Exception.GetType().Name
    if ($n -notin @('PSSecurityException','UnauthorizedAccessException','ParseException','ParameterBindingException','ItemNotFoundException')) { $n='Other' }
    [Console]::Error.WriteLine('HUB_ASSISTED_SETUP_BOOTSTRAP '+$n)
    exit 1
}
'@
    $bootstrapPath=Join-Path $root 'bootstrap.ps1'
    $bootstrapCode=$bootstrapCode.Replace('__CONFIG_DIGEST__',$configHash).Replace('__EXPECTED_MODE__',$mode)
    $bytes=[Text.Encoding]::ASCII.GetBytes($bootstrapCode)
    $expectedHash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes))
    $owned=[IO.FileStream]::new($bootstrapPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try { $owned.Write($bytes,0,$bytes.Length) } finally { $owned.Dispose() }
    $raw=Get-Item -LiteralPath $bootstrapPath -Force
    if ($raw.PSIsContainer -or ($raw.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $raw.Length -ne $bytes.Length -or (Get-FileHash -LiteralPath $bootstrapPath).Hash -cne $expectedHash) {
        throw 'Staged bootstrap identity changed.'
    }
    $tokens=$null; $errors=$null
    [void][System.Management.Automation.Language.Parser]::ParseFile($bootstrapPath,[ref]$tokens,[ref]$errors)
    if (@($errors).Count -gt 0) { throw 'Staged bootstrap syntax refused.' }
    $entryCommand=@'
$ErrorActionPreference='Stop';[Console]::WriteLine('HUB_ASSISTED_SETUP_BOOTSTRAP entered');try{& '__BOOT__' -DriverPath '__DRIVER__' -ExpectedSid '__SID__';exit $LASTEXITCODE}catch{$n=$_.Exception.GetType().Name;if($n -notin @('PSSecurityException','UnauthorizedAccessException','ParseException','ParameterBindingException','ItemNotFoundException')){$n='Other'};[Console]::Error.WriteLine('HUB_ASSISTED_SETUP_BOOTSTRAP '+$n);exit 1}
'@
    $bootstrap=$entryCommand.Replace('__BOOT__',$bootstrapPath).Replace('__DRIVER__',$file).Replace('__SID__',$sid)
    $phase='command-length'
    # U+0022 is absent from command contents; 120 includes quoting and all fixed arguments.
    if (($start.FileName.Length+$bootstrap.Length+120) -ge 900 -or $bootstrap.Contains([char]34)) {
        throw 'Credentialed child command exceeds verified bound.'
    }
    Write-Output 'HUB_ASSISTED_SETUP_HOST_PHASE command-length-under-900'
    foreach($arg in @('-NoLogo','-NoProfile','-Command',$bootstrap)) {
        $start.ArgumentList.Add($arg)
    }
    $phase='process-start'
    try { $child=[Diagnostics.Process]::Start($start) }
    catch {
        $failure=$_.Exception
        for ($depth=0;$depth -lt 4 -and $null -ne $failure;$depth++) {
            if ($failure -is [ComponentModel.Win32Exception]) {
                $native=[int]$failure.NativeErrorCode
                if ($native -in @(2,3,5,87,206,267,740,1314,1326,1349,1385,1450,1816)) {
                    Write-Output ('HUB_ASSISTED_SETUP_HOST_START_WIN32 code='+$native)
                } else { Write-Output 'HUB_ASSISTED_SETUP_HOST_START_WIN32 code=OTHER' }
                break
            }
            $failure=$failure.InnerException
        }
        throw 'Owned credentialed process creation failed.'
    }
    $phase='process-adoption'
    if ($null -eq $child -or $child.SafeHandle.IsInvalid -or $child.SafeHandle.IsClosed) { throw 'Owned child unavailable.' }
    $boundMs=if($ProbeOnly){15000}else{115000}
    $qpcStart=[Diagnostics.Stopwatch]::GetTimestamp()
    $qpcFrequency=[Diagnostics.Stopwatch]::Frequency
    $qpcDeadline=$qpcStart+[long]($qpcFrequency*($boundMs/1000))
    $watch=[Diagnostics.Stopwatch]::StartNew()
    $phase='inspect-child'
    $birth=$child.StartTime.ToUniversalTime().Ticks
    $pidObserved=$child.Id
    $facts=[HubHostedTargetToken]::Observe($child)
    if ($facts.pid -ne $pidObserved -or $facts.image -ine $start.FileName -or $facts.token.userSid -cne $sid -or
        $facts.token.isElevated -or $facts.token.hasAdministratorsSid -or $facts.token.elevationType -ne 1 -or
        $facts.token.integrityRid -ne 8192 -or $child.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId) {
        throw 'Wrong child process owner/session.'
    }
    Write-Output 'HUB_ASSISTED_SETUP_HOST_PHASE child-token-and-session-verified'
    $child.StandardInput.WriteLine('GO_HUB_ASSISTED_SETUP_V2 '+$qpcDeadline.ToString([Globalization.CultureInfo]::InvariantCulture))
    $child.StandardInput.Close()
    $phase='observe-child'
    $done=@($false,$false)
    $outcome=0; $bootEntered=$false; $bootParsed=$false; $scriptEntered=$false; $configVerified=$false; $unexpectedError=$false; $lines=0; $seenChars=0
    $channels=@($child.StandardOutput,$child.StandardError)
    $tasks=@($channels[0].ReadLineAsync(),$channels[1].ReadLineAsync())
    while ($watch.ElapsedMilliseconds -lt $boundMs) {
        for ($i=0;$i -lt 2;$i++) {
            if ($done[$i] -or -not $tasks[$i].IsCompleted) { continue }
            $line=$tasks[$i].GetAwaiter().GetResult()
            if ($null -eq $line) { $done[$i]=$true;continue }
            $lines++; $seenChars+=$line.Length
            if ($lines -gt 100 -or $seenChars -gt 8192) { throw 'Bounded child observation exceeded.' }
            if ($i -eq 1) { $unexpectedError=$true }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_LAUNCH_(?:NATIVE stage=(?:precheck|environment|token|stdio|win32-create|handle-adoption|root-sample|unknown) win32=(?:0|2|3|5|6|50|87|123|126|193|206|267|577|740|1314|1326|1385|1450|1816|OTHER)|CUSTODY (?:unverified|creation-unknown|not-created|never-created-observer-released|early-exit|early-exit-observer-released|live-retained))$') {
                Write-Output $line
            }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_WELCOME sample=[1-5] dialog=(?:absent|ambiguous|owned-32770|identity-mismatch|sampling-failure) nextId=(?:0|1|2plus) nextMatch=(?:0|1|2plus) captionMatch=(?:0|1|2plus)(?: startup=(?:nsis-verifying|nsis-unpacking|stock-refused-architecture|stock-refused-windows-version|stock-refused-allusers|nsis-temp-error|unclassified))?$') {
                Write-Output $line
            }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_LOCATION click=(?:returned|timeout|unconfirmed|not-sent) candidate=(?:unseen|ambiguous|identity-refused|live-after-return|exit-zero|exit-nonzero|unknown) named=(?:verified|unverified) ini=(?:schema-matched|unverified) custody=(?:closed|unknown)$') { Write-Output $line }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_NEXT_RETURN phase=[0-2] subtype=(?:zero-unconfirmed|timeout|window-invalid|access-denied|handle-invalid|parameter-invalid|other)$') {
                Write-Output $line
            }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_FINISH_SAMPLE sample=[1-5] root=(?:live|exited|unknown|identity-mismatch) reason=(?:root-exited|no-root-dialog|ambiguous-root-dialog|sampled|sampling-failure|unknown) association=(?:owned-root-dialog|other) id1=(?:0|1|2plus) label=(?:finish|close|install|next|cancel|back|other) enabled=(?:yes|no|unknown) class=(?:button|other) progress=(?:yes|no) review=(?:yes|no)$' -or
                $line -cmatch '^HUB_ASSISTED_SETUP_FINISH_CALLBACKS reviewAttempted=(?:yes|no|unknown) reviewReturned=(?:yes|no|unknown) reviewLeave=(?:yes|no|unknown) installWorkerOk=(?:yes|no|unknown) finishAttempted=(?:yes|no|unknown) finishLeave=(?:yes|no|unknown) stream=(?:reported|pending|unconfirmed|unknown)$' -or
                $line -cmatch '^HUB_ASSISTED_SETUP_FINISH_PHASE (?:page-observed|callback-guard-passed|action-returned)$') {
                Write-Output $line
            }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_STARTUP_TEXT subtype=(?:zero-unconfirmed|timeout|window-invalid|access-denied|other)$') { Write-Output $line }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_STARTUP (?:sample=(?:[1-9]|10) category=(?:absent|welcome|owned-unclassified|nsis-verifying|nsis-unpacking|text-timeout)|fault=(?:SETUP_CREATED_PROCESS_REQUIRED|SETUP_CAPABILITY_REQUIRED|SETUP_CONTROL_STORAGE_REQUIRED|SETUP_WINDOW_ENUMERATION_LIMIT|SETUP_DIALOG_CHANGED|SETUP_CLASS_UNCONFIRMED|SETUP_CALLBACK_UNCONFIRMED|SETUP_CONTROL_CHANGED|SETUP_CONTROL_LIMIT|SETUP_CONTROL_PROCESS_CHANGED|SETUP_CONTROL_REPEATED|SETUP_CONTROL_ID_BOUND|SETUP_CONTROL_STYLE_UNCONFIRMED|SETUP_CONTROL_TEXT_UNCONFIRMED|SETUP_CONTROL_TEXT_BOUND|SETUP_DIALOG_ENUMERATION_UNCONFIRMED|SETUP_ROOT_ENDED_DURING_SAMPLE|SETUP_CONTROL_SAMPLE_LIMIT|CANCELLED_RETAINED|ERR_ASSERTION|OTHER))$') {
                Write-Output $line
            }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_(?:CHILD_PHASE (?:entered|standard-profile|desktop|desktop-verified|node-start)|NODE_PHASE (?:preflight|native-pin|native-launch|welcome-body|application-location|options-maintenance|review|finish|normal-exit|callback-retirement|handle-release|postimage|integrations)|FAILURE phase=[a-z-]{1,32} code=[A-Z0-9_]{1,88})$') {
                Write-Output $line
            }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_BOOTSTRAP (?:entered|script-entered|staged-source-visible|child-parser-refused|child-parser-passed|staged-config-verified|PSSecurityException|UnauthorizedAccessException|ParseException|ParameterBindingException|ItemNotFoundException|source-unavailable|Other)$') {
                Write-Output $line
                if ($i -eq 0 -and $line -ceq 'HUB_ASSISTED_SETUP_BOOTSTRAP entered') { $bootEntered=$true }
                if ($i -eq 0 -and $line -ceq 'HUB_ASSISTED_SETUP_BOOTSTRAP script-entered') { $scriptEntered=$true }
                if ($i -eq 0 -and $line -ceq 'HUB_ASSISTED_SETUP_BOOTSTRAP child-parser-passed') { $bootParsed=$true }
                if ($i -eq 0 -and $line -ceq 'HUB_ASSISTED_SETUP_BOOTSTRAP staged-config-verified') { $configVerified=$true }
            }
            if ($i -eq 0 -and (($ProbeOnly -and $line -ceq 'HUB_ASSISTED_SETUP_DESKTOP_PREFLIGHT_VERIFIED') -or
                (-not $ProbeOnly -and $line -cmatch '^HUB_ASSISTED_SETUP_DIAGNOSTIC \{[a-zA-Z0-9{}:"_. ,-]{100,1600}\}$'))) {
                $outcome++; Write-Output $line
            }
            $tasks[$i]=$channels[$i].ReadLineAsync()
        }
        if ($done[0] -and $done[1] -and $child.HasExited) { break }
        Start-Sleep -Milliseconds 80
    }
    $phase='observe-terminal'
    if (-not $child.HasExited -or $child.Id -ne $pidObserved -or
        $child.StartTime.ToUniversalTime().Ticks -ne $birth) {
        Write-Output 'HUB_ASSISTED_SETUP_HOST_PHASE child-exit-unverified'
        throw 'Owned observation deadline; no forced termination.'
    }
    $cleanExit=$done[0] -and $done[1]
    Write-Output ('HUB_ASSISTED_SETUP_HOST_EXIT code='+$child.ExitCode+' streamsClosed='+[int]$cleanExit)
    if (-not $cleanExit -or $child.ExitCode -ne 0 -or $unexpectedError -or $outcome -ne 1 -or
        -not $bootEntered -or -not $scriptEntered -or -not $bootParsed -or -not $configVerified) {
        throw 'No successful observation.'
    }
    if ($ProbeOnly) { Write-Output 'HUB_ASSISTED_SETUP_CONFIG_HANDSHAKE_PREFLIGHT_VERIFIED_NO_PACKAGE' }
} catch {
    Write-Output ('HUB_ASSISTED_SETUP_HOST_FAILURE stage='+$phase)
    throw 'Assisted setup diagnostic did not pass.'
} finally {
    if ($null -ne $child) { $child.Dispose() }
    if ($null -ne $account -and ($cleanExit -or $null -eq $child)) {
        Remove-LocalUser -SID $account.SID -ErrorAction Stop
    }
    # Unknown live effects are retained on disposable host until expiry; no kill or deletion.
    $password.Dispose()
}
