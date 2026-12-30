param([switch]$ProbeOnly)
$ErrorActionPreference='Stop'
if ($env:GITHUB_REF -cne 'refs/heads/ci/v060-windows-4b59749-staged-job-streams' -or
    $env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or
    $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or
    $env:RUNNER_ARCH -cne 'X64' -or $env:GITHUB_RUN_ATTEMPT -cne '1' -or
    -not [Environment]::UserInteractive) { throw 'Require disposable interactive GitHub-hosted Windows x64.' }
$witness=$env:HUB_WINDOWS_WITNESS
if ($witness -cne 'job-retirement') { throw 'Unsupported native witness.' }
Add-Type -LiteralPath "$PWD/tests/hosted-windows-standard-downloader/TargetToken.cs"
$name='Diagnostic-Hub-Windows-x64-Setup.exe'
$controllerTree=(& git rev-parse 'HEAD^{tree}').Trim()
if ($LASTEXITCODE -ne 0 -or $controllerTree -cnotmatch '^[a-f0-9]{40}$') { throw 'Observer source tree unavailable.' }
$productCheckout=Join-Path $env:HUB_COMPILE_ROOT 'product'
$commit=(& git -C $productCheckout rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $commit -cnotmatch '^[a-f0-9]{40}$' -or $commit -cne $env:HUB_WINDOWS_SETUP_COMMIT) {
    throw 'Product source mismatch.'
}
$tree=(& git -C $productCheckout rev-parse 'HEAD^{tree}').Trim()
if ($LASTEXITCODE -ne 0 -or $tree -cnotmatch '^[a-f0-9]{40}$' -or $tree -cne $env:HUB_WINDOWS_SETUP_TREE) {
    throw 'Product source tree mismatch.'
}
$package=& git -C $productCheckout show 'HEAD:package.json'
if ($LASTEXITCODE -ne 0) { throw 'Product manifest unavailable.' }
$version=(($package -join "`n") | ConvertFrom-Json).version
if ($version -cne '0.6.0') { throw 'Product version mismatch.' }
# Probe uses package-shaped sentinels and never stages or invokes Setup.
$setupSha='0'*64; $size='1'; $addonSha='1'*64
$mode=if($ProbeOnly){'probe'}else{'setup'}
if (-not $ProbeOnly) {
    $archive=Get-Item -LiteralPath "$PWD/release/$name" -Force
    $descriptor=Get-Item -LiteralPath "$($archive.FullName).info.json" -Force
    if ($archive.PSIsContainer -or ($archive.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $archive.Length -le 0 -or $archive.Length -gt 268435456 -or
        $descriptor.PSIsContainer -or ($descriptor.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $descriptor.Length -le 0 -or $descriptor.Length -gt 16384) { throw 'Frozen Setup inputs unavailable.' }
    $setupSha=(Get-FileHash -LiteralPath $archive.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $size=[string]$archive.Length
    $info=Get-Content -LiteralPath $descriptor.FullName -Raw | ConvertFrom-Json
    if ($setupSha -cne $env:HUB_WINDOWS_SETUP_SHA256 -or $info.sha256 -cne $setupSha -or
        $info.bytes -ne $archive.Length -or $info.commit -cne $commit -or $info.version -cne $version -or
        $info.payloadManifestSHA256 -cne $env:HUB_WINDOWS_PAYLOAD_SHA256) { throw 'Exact source/package mismatch.' }
    $addon="$env:HUB_COMPILE_ROOT/build/windows_installer_authority.node"
    $addonSha=(Get-FileHash -LiteralPath $addon -Algorithm SHA256).Hash.ToLowerInvariant()
}
$compile=Get-Content -LiteralPath "$env:HUB_COMPILE_ROOT/source-identity.json" -Raw | ConvertFrom-Json
$selected=$compile.nodeExecutable
$declared=[IO.Path]::GetFullPath((Join-Path $env:RUNNER_TOOL_CACHE 'node/24.22.0/x64/node.exe'))
if ($compile.sourceCommit -cne $env:GITHUB_SHA -or $compile.sourceTree -cne $controllerTree -or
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
        foreach($helper in @('location-prebind.cjs','location-probe-channel.cjs','location-pin-bridge.cjs','location-probe-response.cjs','app-job-retirement.cjs')) { $sources.Add($helper,"$PSScriptRoot/$helper") }
        $sources.Add('windows_installer_authority.node',$addon)
        $sources.Add('windows-maintenance-witness.exe',"$env:HUB_COMPILE_ROOT/build/windows-maintenance-witness.exe")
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
    $configJSON=([ordered]@{Commit=$commit;Tree=$tree;Run=$env:GITHUB_RUN_ID;
        SetupSha=$setupSha;SetupBytes=$size;AddonSha=$addonSha;Version=$version;Mode=$mode;Witness=$witness} | ConvertTo-Json -Compress)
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
    if ($setupInput.Mode -cne '__EXPECTED_MODE__' -or $setupInput.Witness -cne 'job-retirement') { throw 'Unexpected staged setup mode.' }
    [Console]::WriteLine('HUB_ASSISTED_SETUP_BOOTSTRAP staged-config-verified')
    & $source.FullName -Commit $setupInput.Commit -Tree $setupInput.Tree -Run $setupInput.Run -Sid $ExpectedSid `
        -SetupSha $setupInput.SetupSha -SetupBytes $setupInput.SetupBytes -AddonSha $setupInput.AddonSha -Version $setupInput.Version -Mode $setupInput.Mode -Witness $setupInput.Witness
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
    $admissionMs=if($ProbeOnly){15000}else{150000}
    $boundMs=if($ProbeOnly){$admissionMs}else{540000}
    $qpcStart=[Diagnostics.Stopwatch]::GetTimestamp()
    $qpcFrequency=[Diagnostics.Stopwatch]::Frequency
    $qpcDeadline=$qpcStart+[long]($qpcFrequency*($admissionMs/1000))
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
    $jobComponent=$null
    $channels=@($child.StandardOutput,$child.StandardError)
    $tasks=@($channels[0].ReadLineAsync(),$channels[1].ReadLineAsync())
    while ($watch.ElapsedMilliseconds -lt $boundMs) {
        for ($i=0;$i -lt 2;$i++) {
            if ($done[$i] -or -not $tasks[$i].IsCompleted) { continue }
            $line=$tasks[$i].GetAwaiter().GetResult()
            if ($null -eq $line) { $done[$i]=$true;continue }
            $lines++; $seenChars+=$line.Length
            if ($lines -gt 120 -or $seenChars -gt 10240) { throw 'Bounded child observation exceeded.' }
            if ($i -eq 1) { $unexpectedError=$true }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_LAUNCH_(?:NATIVE stage=(?:precheck|environment|token|stdio|win32-create|handle-adoption|root-sample|unknown) win32=(?:0|2|3|5|6|50|87|123|126|193|206|267|577|740|1314|1326|1385|1450|1816|OTHER)|CUSTODY (?:unverified|creation-unknown|not-created|never-created-observer-released|early-exit|early-exit-observer-released|live-retained))$') {
                Write-Output $line
            }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_WELCOME sample=[1-5] dialog=(?:absent|ambiguous|owned-32770|identity-mismatch|sampling-failure) nextId=(?:0|1|2plus) nextMatch=(?:0|1|2plus) captionMatch=(?:0|1|2plus)(?: startup=(?:nsis-verifying|nsis-unpacking|stock-refused-architecture|stock-refused-windows-version|stock-refused-allusers|nsis-temp-error|unclassified))?$') {
                Write-Output $line
            }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_LOCATION_ADMISSION stage=(?:budget-before|bind|channel-before|budget-before-pin|prepare-pin|pin|budget-after-pin|namespace-after-pin|channel-after-pin|dispatch|post-probe-read|unknown) reason=(?:other|REPARSE_OR_TYPE_REFUSED|HARD_LINK_REFUSED|LOCAL_FIXED_VOLUME_REQUIRED|LOCAL_VOLUME_GUID|THREAD_TOKEN_QUERY|NAPI_FAILURE|PREPARE_ARGUMENTS|DIGEST_INVALID|unverified-name|size|identity|changed|namespace-bound|unexpected-namespace|namespace-identity-unknown|ambiguous-name|replaced-namespace|fresh-namespace-absent|fresh-namespace-multiple|read-close-unconfirmed|namespace-close-unconfirmed|manifest-digest|manifest-shape|member-shape|duplicate-member|member-missing|pin-facts-unconfirmed|pin-member-unconfirmed|pin-release-unconfirmed|pin-not-fresh|location-dispatch-not-fresh|release-not-fresh|namespace-unverified|channel-not-fresh|ERR_ASSERTION|ENOENT|EACCES|EPERM|EBUSY|EISDIR|ENOTDIR|EINVAL|EMFILE|ENFILE|EIO|ENOSPC|ASYNC_COMPLETION_RETAINED|ASYNC_QUEUE_UNCONFIRMED|CAPABILITY_INVALIDATED|CAPABILITY_NOT_ACTIVE|CAPABILITY_UNISSUED|FILE_ATTRIBUTES|FILE_DIGEST|FILE_GROWTH|FILE_ID|FILE_ID_CHANGED|FILE_LINK_INFO|FILE_PARENT_MISMATCH|FILE_PINS_REQUIRED|FILE_READ|FILE_SIZE|FILE_SIZE_BOUND|FILE_SIZE_QUERY|FINAL_PATH_UNAVAILABLE|HASH_CLOSE_UNCONFIRMED|HASH_CREATE|HASH_DATA|HASH_FINISH|HASH_OBJECT|HASH_OBJECT_BOUND|HASH_PROVIDER|HASH_PROVIDER_CLOSE_UNCONFIRMED|HOST_ACQUISITION_UNCONFIRMED|HOST_ADMIN_MEMBER|HOST_CAP_REFERENCE_UNKNOWN|HOST_ELEVATED|HOST_FINALIZER_BOOKKEEPING_UNCONFIRMED|HOST_HOOK_REMOVAL_ALREADY_SUBMITTED|HOST_IMPERSONATION_UNSUPPORTED|HOST_INTEGRITY|HOST_INTEGRITY_SID|HOST_LIFETIME_ALREADY_SUBMITTED|HOST_LIFETIME_ARGUMENTS|HOST_LIFETIME_NOT_ACTIVE|HOST_LIFETIME_REFERENCE_REQUIRED|HOST_LIFETIME_RESOURCE_UNKNOWN|HOST_SPLIT_TOKEN|HOST_TOKEN|LOCATION_ADMIN_MEMBER|LOCATION_ADMIN_SID|LOCATION_ADMISSION_UNCONFIRMED|LOCATION_BASELINE_REFUSED|LOCATION_BUDGET_ARGUMENTS|LOCATION_BUDGET_NOT_ADMITTED|LOCATION_BUDGET_UNCONFIRMED|LOCATION_CAP_REFERENCE_MISSING|LOCATION_CHILD_BIRTH|LOCATION_CHILD_CHANGED|LOCATION_CHILD_CONTRADICTION|LOCATION_CHILD_EXIT|LOCATION_CHILD_NOT_LIVE|LOCATION_CHILD_PARENT_UNCONFIRMED|LOCATION_CHILD_TOKEN|LOCATION_CURRENT_IMAGE_REFUSED|LOCATION_DUPLICATE_PROCESS|LOCATION_GROUP_BOUND|LOCATION_HANDLE|LOCATION_HOST_CLOCK|LOCATION_HOST_DEADLINE|LOCATION_HOST_RESERVE|LOCATION_IMAGE_CLOSE|LOCATION_IMAGE_NAME|LOCATION_IMAGE_REFUSED|LOCATION_LEDGER_BOUND|LOCATION_MESSAGE_UNCONFIRMED|LOCATION_PARENT_TOKEN|LOCATION_PAYLOAD_SCOPE|LOCATION_PIN_CHANGED|LOCATION_PROCESS_TIMES|LOCATION_READ_CANCELLED|LOCATION_READ_CAP_INACTIVE|LOCATION_READ_PIN_MISSING|LOCATION_READ_RELEASE_RESERVED|LOCATION_RESULT_SHAPE|LOCATION_ROOT_REFUSED|LOCATION_SNAPSHOT_BOUND|LOCATION_SNAPSHOT_CLOSE|LOCATION_SNAPSHOT_END|LOCATION_SNAPSHOT_FIRST|LOCATION_TEMP_IDENTITY|LOCATION_TEMP_SCOPE|LOCATION_TOKEN_CLOSE|LOCATION_TOKEN_ELEVATION|LOCATION_TOKEN_IDENTITY|LOCATION_TOKEN_INTEGRITY|LOCATION_TRANSITION_NOT_ACKNOWLEDGED|LOCATION_WATCHER_JOIN_ALREADY_ATTEMPTED|LOCATION_WATCHER_JOIN_UNCONFIRMED|LOCATION_WATCHER_NOT_ARMED|LOCATION_WATCHER_RELEASE_UNCONFIRMED|LOCATION_WITNESS_ARGUMENTS|LOCATION_WITNESS_CUSTODY_UNCONFIRMED|LOCATION_WITNESS_REQUIRED|NATIVE_EXCEPTION_RETAINED|NATIVE_SETUP_EXCEPTION_RETAINED|OPEN_PIN|OP_ALREADY_SUBMITTED|OP_ARGUMENTS|PIN_CHANGED_BEFORE_CREATION|ROOT_CHARACTER_INVALID|ROOT_COMPONENT_INVALID|ROOT_DEPTH|ROOT_DEVICE_REFUSED|ROOT_INVALID|SETUP_ACTION_ALREADY_SUBMITTED|SETUP_ACTION_BUTTON_MISMATCH|SETUP_ACTION_BUTTON_NOT_READY|SETUP_ACTION_CHOICES_REQUIRED|SETUP_ACTION_CHOICES_STYLE_UNCONFIRMED|SETUP_ACTION_CHOICES_TEXT_REQUIRED|SETUP_ACTION_CONTROL_AMBIGUOUS|SETUP_ACTION_CONTROL_MISSING|SETUP_ACTION_CONTROL_NOT_READY|SETUP_ACTION_EDIT_REQUIRED|SETUP_ACTION_LAUNCH_CHOICE_MISMATCH|SETUP_ACTION_MESSAGE_UNCONFIRMED|SETUP_ACTION_READONLY_EDIT_REQUIRED|SETUP_ACTION_REVIEW_REQUIRED|SETUP_ACTION_ROOT_CHANGED|SETUP_ACTION_ROOT_ENDED|SETUP_ACTION_TARGET_MISMATCH|SETUP_ACTION_TEXT_BOUND|SETUP_ACTION_TEXT_UNCONFIRMED|SETUP_CALLBACK_FRAME_BOUND|SETUP_CALLBACK_FRAME_LIMIT|SETUP_CALLBACK_UNCONFIRMED|SETUP_CANARY_FIXED_IMAGE|SETUP_CANARY_VARIANT|SETUP_CAPABILITY_INVALIDATED|SETUP_CAPABILITY_REQUIRED|SETUP_CAPABILITY_UNISSUED|SETUP_CHECK_INVALID|SETUP_CHECK_UNCONFIRMED|SETUP_CLASS_UNCONFIRMED|SETUP_COMMAND_BOUND|SETUP_CONTROL_CHANGED|SETUP_CONTROL_ID_BOUND|SETUP_CONTROL_LIMIT|SETUP_CONTROL_PROCESS_CHANGED|SETUP_CONTROL_REPEATED|SETUP_CONTROL_SAMPLE_LIMIT|SETUP_CONTROL_STORAGE_REQUIRED|SETUP_CONTROL_STYLE_UNCONFIRMED|SETUP_CONTROL_TEXT_BOUND|SETUP_CONTROL_TEXT_UNCONFIRMED|SETUP_CREATED_IMAGE_IDENTITY|SETUP_CREATED_IMAGE_PATH|SETUP_CREATED_IMAGE_QUERY|SETUP_CREATED_PROCESS_REQUIRED|SETUP_DIALOG_CHANGED|SETUP_DIALOG_ENUMERATION_UNCONFIRMED|SETUP_DRIVE_MAPPING|SETUP_DRIVE_MAPPING_CHANGED|SETUP_ENVIRONMENT_BOUND|SETUP_ENVIRONMENT_UNAVAILABLE|SETUP_FILE_DIGEST|SETUP_FILE_ID_CHANGED|SETUP_FILE_PARENT_MISMATCH|SETUP_FILE_SIZE|SETUP_FILE_SIZE_BOUND|SETUP_FILE_SIZE_QUERY|SETUP_FIXED_IMAGE|SETUP_INSTALL_PLAN_REQUIRED|SETUP_INSTALL_TARGET_IS_STAGE|SETUP_LAUNCH_DOS_IDENTITY|SETUP_LAUNCH_PATH_ALIAS|SETUP_NATIVE_ARCHITECTURE_UNCONFIRMED|SETUP_NEXT_BUTTON_CHANGED|SETUP_NEXT_BUTTON_NOT_READY|SETUP_NEXT_LIMIT|SETUP_NEXT_LOCATION_AMBIGUOUS|SETUP_NEXT_LOCATION_CHANGED|SETUP_NEXT_LOCATION_MISSING|SETUP_NEXT_LOCATION_UNCONFIRMED|SETUP_NEXT_MESSAGE_UNCONFIRMED|SETUP_NEXT_NONDEFAULT_OPTIONS|SETUP_NEXT_NOT_ADMITTED|SETUP_NEXT_WRONG_PAGE|SETUP_OBSERVER_ENABLE_UNCONFIRMED|SETUP_PARENT_ARCHITECTURE_UNCONFIRMED|SETUP_PIN_CHANGED|SETUP_PIN_REQUIRED|SETUP_PREPARE_ARGUMENTS|SETUP_ROOT_ENDED_DURING_SAMPLE|SETUP_STARTUP_NOT_ADMITTED|SETUP_WINDOW_ENUMERATION_LIMIT|TOKEN_BOUND|TOKEN_INFO)$') { Write-Output $line }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_LOCATION click=(?:returned|timeout|unconfirmed|not-sent) candidate=(?:unseen|ambiguous|identity-refused|live-after-return|exit-zero|exit-nonzero|unknown) named=(?:verified|unverified) ini=(?:schema-matched|unverified) custody=(?:closed|unknown)$') { Write-Output $line }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_NEXT_RETURN phase=[0-2] subtype=(?:zero-unconfirmed|timeout|window-invalid|access-denied|handle-invalid|parameter-invalid|other)$') {
                Write-Output $line
            }
            if ($line -ceq 'HUB_ASSISTED_SETUP_NATIVE_REGISTRY present=verified absence=verified') { Write-Output $line }
            if ($line -cmatch '^HUB_WINDOWS_MAINTENANCE (?:public-window-observed|public-exit-zero|busy-repair-dispatched|busy-refusal-observed|busy-modal-acknowledged|busy-postimage-unchanged|busy-protected-reply-postimage-unchanged|repair-dispatched|repair-finish-exit-zero|repair-payload-profile-integrations-verified|interrupt-repair-dispatched|interrupted-owned-job-retired|recovery-review-observed|recovery-dispatched|recovery-finish-exit-zero|recovery-exact-payload-profile-integrations-verified|refused-[a-z-]{3,40})$' -or
                $line -cmatch '^HUB_ASSISTED_SETUP_NODE_PHASE (?:public-launch-busy|repair|interrupted-recovery|app-job-retirement)$') { Write-Output $line }
            if ($i -eq 0 -and $line -cmatch '^HUB_WINDOWS_APP_JOB_COMPONENT (\{[a-zA-Z0-9{}:"_. ,-]{100,1800}\})$') {
                if ($ProbeOnly -or $null -ne $jobComponent) { throw 'Unexpected retirement component.' }
                $jobComponent=$Matches[1] | ConvertFrom-Json
            }
            if ($i -eq 0 -and ($line -cmatch '^HUB_WINDOWS_RECOVERY_REVIEW protected-probe-(?:verified|unverified)$' -or
                $line -cmatch '^HUB_WINDOWS_RECOVERY_WINDOW sample=(?:[1-4]|finish-present|finish-missing) elapsedMs=[0-9]{1,6} setup=(?:live|exit-zero|exit-nonzero|unknown) wizard=(?:enabled|disabled|absent|unknown) modal=(?:ok|other|absent|unknown) title=(?:initial|other|unread|unknown) buttonId1=(?:finish|close|recover|next|unread|other|absent|unknown) buttonEnabled=(?:yes|no|unknown) finishId=(?:-1|[0-9]{1,5}|absent|unknown) progress=(?:yes|no|unknown) completed=(?:yes|no|unknown)$' -or
                $line -cmatch '^HUB_WINDOWS_RECOVERY_POSTIMAGE afterNativeFailure=(?:verified|unverified)$' -or
                $line -cmatch '^HUB_WINDOWS_RECOVERY_EVIDENCE sample=(?:[1-4]|finish-present|finish-missing) reply=(?:worker-reported-recovered|recovery-review|recovery-owner|recovery-busy|busy-live|busy-became-active|review-state|registry-read|registry-write|registry-remove|process-census|owner-identity|powershell-timeout|privilege-timeout|owner-timeout|process-census-timeout|successor-timeout|registry-read-timeout|registry-write-timeout|registry-remove-timeout|native-process-census|native-registry-read|powershell-image|system-directory|standard-user|setup-channel|other|unavailable) journal=(?:checkpoint|rolling-back|absent|unknown) lock=(?:interrupted-owner|changed|absent|unknown) staged=(?:present|absent|unknown)$')) { Write-Output $line }
            if ($line -cmatch '^HUB_WINDOWS_INTERRUPTION_DIAGNOSTIC \{"run":"[0-9]{1,20}","commit":"[a-f0-9]{40}","tree":"[a-f0-9]{40}","setupSha":"[a-f0-9]{64}","checkpointSHA256":"[a-f0-9]{64}","originalManifestSHA256":"[a-f0-9]{64}","stockRollback":true,"stagedRemoved":true,"releaseAcceptance":false\}$') { Write-Output $line }
            if ($line -cmatch '^HUB_WINDOWS_BUSY_MODAL sample=[1-6] process=(?:live|exited) windows=[0-9]{1,3} dialogs=[0-9]{1,3} owned=(?:yes|no) primary=(?:none|enabled|disabled) body=(?:none|other|partial|exact) button=(?:none|caption|id-ok)$') { Write-Output $line }
            if ($line -cmatch '^HUB_WINDOWS_BUSY_CONTROL id=(?:-1|[0-9]{1,5}) owner=verified thread=verified$') { Write-Output $line }
            if ($line -cmatch '^HUB_WINDOWS_MAINTENANCE busy-wizard-(?:close-control|cancel-control|window-close|confirmed-close)$' -or
                $line -cmatch '^HUB_WINDOWS_BUSY_WIZARD_EXIT code=[12]$') { Write-Output $line }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_REPAIR_RESPONSE category=(?:busy-live|busy-became-active|review-state|registry-read|registry-write|registry-remove|process-census|owner-identity|powershell-timeout|privilege-timeout|owner-timeout|process-census-timeout|successor-timeout|registry-read-timeout|registry-write-timeout|registry-remove-timeout|native-process-census|native-registry-read|powershell-image|system-directory|standard-user|setup-channel|other|unavailable)$') { Write-Output $line }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_CURRENT_FAILURE category=(?:registry-read|registry-write|registry-remove|process-census|owner-identity|powershell-timeout|privilege-timeout|owner-timeout|process-census-timeout|successor-timeout|registry-read-timeout|registry-write-timeout|registry-remove-timeout|native-process-census|native-registry-read|powershell-image|system-directory|standard-user|setup-channel|other|unavailable)$') {
                Write-Output $line
            }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_FINISH_SAMPLE sample=[1-5] root=(?:live|exited|unknown|identity-mismatch) reason=(?:root-exited|no-root-dialog|ambiguous-root-dialog|sampled|sampling-failure|unknown) association=(?:owned-root-dialog|other) id1=(?:0|1|2plus) label=(?:finish|close|install|next|cancel|back|other) enabled=(?:yes|no|unknown) class=(?:button|other) progress=(?:yes|no) review=(?:yes|no) topology=(?:not-applicable|owner-linked-modal-like|owner-linked-other|no-pair-link-observed|many-unclassified|unstable)$' -or
                $line -cmatch '^HUB_ASSISTED_SETUP_WORKER_DETAIL status=(?:reported|pending|unconfirmed|conflicting|not-reported|unknown) launch=(?:launch-error|exit-zero|exit-nonzero|unknown) response=(?:unconfirmed|not-visible|unbound|mismatch|ambiguous|current-invalid|current-not-ok|current-ok|unknown) stage=(?:unknown|platform-elevation|profile-singleton|ready|context|transaction|post-transaction|response-write|txn-review|txn-lock|txn-recheck|txn-space|txn-verify-source|txn-uninstaller|txn-stage-meta|txn-copy|txn-verify-stage|txn-activate|txn-integrate|txn-release|lock-parent|lock-work|lock-existing|lock-owner-live|lock-stale-remove|lock-identity|lock-create|lock-write|lock-sync|lock-close|identity-root|identity-image|identity-spawn|identity-timeout|identity-nonzero|identity-query|identity-module|identity-time|identity-serialize|identity-nonjson|identity-shape|identity-pid|identity-path|identity-time-reply|identity-absent|identity-self-path|identity-lock-serialize|txn-recheck-busy-query|txn-recheck-busy-timeout|txn-recheck-busy-json|txn-recheck-busy-paths|txn-recheck-busy-uninspectable|txn-recheck-busy-compare|txn-recheck-busy-live|txn-recheck-probe|txn-recheck-token|txn-recheck-recovery|txn-recheck-owned|txn-recheck-inventory|txn-int-prior|txn-int-shortcut-read|txn-int-shortcut-remove|txn-int-shortcut-parent|txn-int-shortcut-ancestry|txn-int-shortcut-write|txn-int-shortcut-digest|txn-int-shortcut-save|txn-int-reg-read|txn-int-reg-write|txn-int-reg-save|txn-int-final-owner|txn-reg-key|txn-reg-root|txn-reg-image|txn-reg-spawn|txn-reg-timeout|txn-reg-nonzero|txn-reg-json|txn-reg-conflict)$' -or
                $line -cmatch '^HUB_ASSISTED_SETUP_FINISH_CALLBACKS reviewAttempted=(?:yes|no|unknown) reviewReturned=(?:yes|no|unknown) reviewLeave=(?:yes|no|unknown) installWorkerOk=(?:yes|no|unknown) finishAttempted=(?:yes|no|unknown) finishLeave=(?:yes|no|unknown) stream=(?:reported|pending|unconfirmed|unknown) workerFailure=(?:status-not-zero|response-not-ok|both|conflicting|not-reported|unknown)$' -or
                $line -cmatch '^HUB_ASSISTED_SETUP_FINISH_PHASE (?:page-observed|callback-guard-passed|action-returned)$') {
                Write-Output $line
            }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_STARTUP_TEXT subtype=(?:zero-unconfirmed|timeout|window-invalid|access-denied|other)$') { Write-Output $line }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_REVIEW (?:sample=[1-5] category=(?:text-timeout|verified))$' -or
                $line -cmatch '^HUB_ASSISTED_SETUP_REVIEW_READ stage=(?:observe|apply) subtype=(?:zero-unconfirmed|timeout|window-invalid|access-denied|other)$') { Write-Output $line }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_STARTUP (?:sample=(?:[1-9]|10) category=(?:absent|welcome|owned-unclassified|nsis-verifying|nsis-unpacking|text-timeout)|fault=(?:SETUP_CREATED_PROCESS_REQUIRED|SETUP_CAPABILITY_REQUIRED|SETUP_CONTROL_STORAGE_REQUIRED|SETUP_WINDOW_ENUMERATION_LIMIT|SETUP_DIALOG_CHANGED|SETUP_CLASS_UNCONFIRMED|SETUP_CALLBACK_UNCONFIRMED|SETUP_CONTROL_CHANGED|SETUP_CONTROL_LIMIT|SETUP_CONTROL_PROCESS_CHANGED|SETUP_CONTROL_REPEATED|SETUP_CONTROL_ID_BOUND|SETUP_CONTROL_STYLE_UNCONFIRMED|SETUP_CONTROL_TEXT_UNCONFIRMED|SETUP_CONTROL_TEXT_BOUND|SETUP_DIALOG_ENUMERATION_UNCONFIRMED|SETUP_ROOT_ENDED_DURING_SAMPLE|SETUP_CONTROL_SAMPLE_LIMIT|CANCELLED_RETAINED|ERR_ASSERTION|OTHER))$') {
                Write-Output $line
            }
            if (
                $line -cmatch '^HUB_ASSISTED_SETUP_FAILURE phase=finish code=FINISH_PAGE_AMBIGUOUS callback=(?:native-read-refused|validation-refused|projection-refused|unknown) stream=unknown reviewLeave=unknown workerOk=unknown finishLeave=unknown worker=unknown detail=unknown launch=unknown response=unknown stage=unknown$' -or
                $line -cmatch '^HUB_ASSISTED_SETUP_FAILURE phase=finish code=FINISH_PAGE_AMBIGUOUS callback=observed stream=reported reviewLeave=(?:yes|no) workerOk=no finishLeave=no worker=(?:status-not-zero|response-not-ok|both) detail=reported launch=(?:launch-error|exit-zero|exit-nonzero) response=(?:unconfirmed|not-visible|unbound|mismatch|ambiguous|current-invalid|current-not-ok|current-ok) stage=(?:unknown|platform-elevation|profile-singleton|ready|context|transaction|post-transaction|response-write|txn-review|txn-lock|txn-recheck|txn-space|txn-verify-source|txn-uninstaller|txn-stage-meta|txn-copy|txn-verify-stage|txn-activate|txn-integrate|txn-release|lock-parent|lock-work|lock-existing|lock-owner-live|lock-stale-remove|lock-identity|lock-create|lock-write|lock-sync|lock-close|identity-root|identity-image|identity-spawn|identity-timeout|identity-nonzero|identity-query|identity-module|identity-time|identity-serialize|identity-nonjson|identity-shape|identity-pid|identity-path|identity-time-reply|identity-absent|identity-self-path|identity-lock-serialize|txn-recheck-busy-query|txn-recheck-busy-timeout|txn-recheck-busy-json|txn-recheck-busy-paths|txn-recheck-busy-uninspectable|txn-recheck-busy-compare|txn-recheck-busy-live|txn-recheck-probe|txn-recheck-token|txn-recheck-recovery|txn-recheck-owned|txn-recheck-inventory|txn-int-prior|txn-int-shortcut-read|txn-int-shortcut-remove|txn-int-shortcut-parent|txn-int-shortcut-ancestry|txn-int-shortcut-write|txn-int-shortcut-digest|txn-int-shortcut-save|txn-int-reg-read|txn-int-reg-write|txn-int-reg-save|txn-int-final-owner|txn-reg-key|txn-reg-root|txn-reg-image|txn-reg-spawn|txn-reg-timeout|txn-reg-nonzero|txn-reg-json|txn-reg-conflict)$' -or
                $line -cmatch '^HUB_ASSISTED_SETUP_FAILURE phase=finish code=FINISH_PAGE_AMBIGUOUS callback=observed stream=(?:reported|pending|unconfirmed) reviewLeave=(?:yes|no) workerOk=(?:yes|no) finishLeave=(?:yes|no) worker=(?:status-not-zero|response-not-ok|both|conflicting|not-reported) detail=(?:pending|unconfirmed|conflicting|not-reported) launch=unknown response=unknown stage=unknown$') { Write-Output $line }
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
    if ($ProbeOnly) {
        Write-Output 'HUB_ASSISTED_SETUP_CONFIG_HANDSHAKE_PREFLIGHT_VERIFIED_NO_PACKAGE'
    } else {
        if ($null -eq $jobComponent -or $jobComponent.kind -cne 'windows-installed-app-job-component' -or
            $jobComponent.schemaVersion -ne 2 -or $jobComponent.run -cne $env:GITHUB_RUN_ID -or
            $jobComponent.commit -cne $commit -or $jobComponent.tree -cne $tree -or
            $jobComponent.setupSha -cne $setupSha -or $jobComponent.version -cne $version -or
            $jobComponent.payloadManifestSha -cne $env:HUB_WINDOWS_PAYLOAD_SHA256 -or
            $jobComponent.offlineObserved -ne $false -or $jobComponent.independentlyObservedRetirement -ne $false -or
            $jobComponent.runtimeStreamsCaptured -ne $true -or $jobComponent.releaseAcceptance -ne $false) {
            throw 'Retirement component did not bind the selected case and its diagnostic scope.'
        }
        $observerFile=Join-Path $env:HUB_COMPILE_ROOT 'build/windows-maintenance-witness.exe'
        if ($jobComponent.observerSha -cne (Get-FileHash -LiteralPath $observerFile -Algorithm SHA256).Hash.ToLowerInvariant()) {
            throw 'Retirement component observer changed.'
        }
        $receipt=[ordered]@{
            sourceBuildRun=$env:HUB_WINDOWS_BUILD_RUN; sourceArtifact=$env:HUB_WINDOWS_ARTIFACT;
            sourceArtifactSHA256=$env:HUB_WINDOWS_ARTIFACT_SHA256; sourceSetupBytes=$archive.Length;
            observerCommit=$env:GITHUB_SHA; observerTree=$controllerTree; runAttempt=$env:GITHUB_RUN_ATTEMPT;
            installedAppJobComponent=$jobComponent; releaseAcceptance=$false
        } | ConvertTo-Json -Compress -Depth 5
        $receiptPath=Join-Path $env:HUB_COMPILE_ROOT 'windows-installed-app-job-streams-component.json'
        $receiptBytes=[Text.Encoding]::ASCII.GetBytes($receipt+"`n")
        $output=[IO.FileStream]::new($receiptPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try { $output.Write($receiptBytes,0,$receiptBytes.Length) } finally { $output.Dispose() }
        Write-Output ('HUB_WINDOWS_APP_JOB_COMPONENT '+($jobComponent | ConvertTo-Json -Compress -Depth 4))
    }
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
