$ErrorActionPreference='Stop'
if ($env:GITHUB_REF -cnotin @('refs/heads/ci/v060-windows-setup-short-command-20261222','refs/heads/ci/v060-windows-assisted-setup-short-command-20261222') -or
    $env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or
    $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or
    $env:RUNNER_ARCH -cne 'X64' -or $env:GITHUB_RUN_ATTEMPT -cne '1' -or
    -not [Environment]::UserInteractive) { throw 'Require disposable interactive GitHub-hosted Windows x64.' }
Add-Type -LiteralPath "$PWD/tests/hosted-windows-standard-downloader/TargetToken.cs"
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
    $source=Get-Item -LiteralPath "$PSScriptRoot/driver.ps1"
    if ($source.PSIsContainer -or $source.Length -gt 16384 -or ($source.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Invalid driver source.' }
    $file=Join-Path $root 'driver.ps1'
    Copy-Item -LiteralPath $source.FullName -Destination $file
    if ((Get-FileHash -LiteralPath $file).Hash -cne (Get-FileHash -LiteralPath $source.FullName).Hash) { throw 'Driver stage copy changed.' }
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
    $phase='literal-bindings'
    if ($sid -cnotmatch '^S-1-5-21-[0-9-]+$' -or $file -notmatch '^[A-Za-z]:\\[^\x00-\x1f''"]+\\driver\.ps1$') { throw 'Unexpected literal binding.' }
    $phase='stage-bootstrap'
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
    & $source.FullName -Sid $ExpectedSid -Mode probe
    exit $LASTEXITCODE
} catch {
    $n=$_.Exception.GetType().Name
    if ($n -notin @('PSSecurityException','UnauthorizedAccessException','ParseException','ParameterBindingException','ItemNotFoundException')) { $n='Other' }
    [Console]::Error.WriteLine('HUB_ASSISTED_SETUP_BOOTSTRAP '+$n)
    exit 1
}
'@
    $bootstrapPath=Join-Path $root 'bootstrap.ps1'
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
    $watch=[Diagnostics.Stopwatch]::StartNew()
    $boundMs=15000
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
    $child.StandardInput.WriteLine('GO_HUB_ASSISTED_SETUP_V1')
    $child.StandardInput.Close()
    $phase='observe-child'
    $done=@($false,$false)
    $outcome=0; $bootEntered=$false; $bootParsed=$false; $scriptEntered=$false; $unexpectedError=$false; $lines=0; $seenChars=0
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
            if ($line -cmatch '^HUB_ASSISTED_SETUP_(?:CHILD_PHASE (?:entered|standard-profile|desktop|desktop-verified|node-start)|NODE_PHASE (?:preflight|native-pin|native-launch|welcome-body|application-location|options-maintenance|review|finish|normal-exit|callback-retirement|handle-release|postimage|integrations)|FAILURE phase=[a-z-]{1,32} code=[A-Z0-9_]{1,88})$') {
                Write-Output $line
            }
            if ($line -cmatch '^HUB_ASSISTED_SETUP_BOOTSTRAP (?:entered|script-entered|staged-source-visible|child-parser-refused|child-parser-passed|PSSecurityException|UnauthorizedAccessException|ParseException|ParameterBindingException|ItemNotFoundException|source-unavailable|Other)$') {
                Write-Output $line
                if ($i -eq 0 -and $line -ceq 'HUB_ASSISTED_SETUP_BOOTSTRAP entered') { $bootEntered=$true }
                if ($i -eq 0 -and $line -ceq 'HUB_ASSISTED_SETUP_BOOTSTRAP script-entered') { $scriptEntered=$true }
                if ($i -eq 0 -and $line -ceq 'HUB_ASSISTED_SETUP_BOOTSTRAP child-parser-passed') { $bootParsed=$true }
            }
            if ($i -eq 1 -and $line -cmatch '(?:^|: )(?:PSSecurityException|UnauthorizedAccess|ParserError|ParameterBindingException)(?:$|[,\s])') {
                Write-Output 'HUB_ASSISTED_SETUP_BOOTSTRAP fixed-host-startup-error'
            }
            if ($i -eq 0 -and $line -ceq 'HUB_ASSISTED_SETUP_DESKTOP_PREFLIGHT_VERIFIED') {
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
    if ($unexpectedError) { Write-Output 'HUB_ASSISTED_SETUP_HOST_PHASE child-stderr-observed' }
    if (-not $cleanExit -or $child.ExitCode -ne 0 -or $unexpectedError -or $outcome -ne 1 -or -not $bootEntered -or -not $scriptEntered -or -not $bootParsed) {
        throw 'No successful observation.'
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
