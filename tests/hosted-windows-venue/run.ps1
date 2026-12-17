$ErrorActionPreference='Stop'
if(-not $IsWindows -or $env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:RUNNER_ARCH -cne 'X64' -or $env:GITHUB_RUN_ATTEMPT -cne '1' -or $env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or $env:GITHUB_REF -cne 'refs/heads/ci/v060-windows-desktop-receipt-20261217'){ throw 'Hosted scope refused.' }
$name = 'hubv' + [Guid]::NewGuid().ToString('N').Substring(0,12)
$root = Join-Path $env:ProgramData ('HubVenue-' + [Guid]::NewGuid().ToString('N'))
if ((Test-Path -LiteralPath $root) -or (Get-LocalUser -Name $name -ErrorAction SilentlyContinue)) { throw 'Owned staging collision.' }
$secret = [Security.SecureString]::new()
$random = [Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
foreach ($c in ('Aa5!'+[Convert]::ToBase64String($random)).ToCharArray()) {$secret.AppendChar($c)}
[Array]::Clear($random,0,$random.Length)
$secret.MakeReadOnly()
$created=$false; $createdReceipt=$false; $account=$null; $child=$null
$stage='create-disposable-standard-user'
$files=@('check.ps1','owned.ps1','TargetToken.cs','Venue.cs')
try {
    $account=New-LocalUser -Name $name -Password $secret -Description 'Disposable Hub desktop-only preflight' -AccountExpires ((Get-Date).AddMinutes(10))
    if($null -eq $account -or $account.Name -cne $name -or -not $account.Sid){throw 'Owned account refused.'}
    $stage='staging'
    $new=New-Item -ItemType Directory -Path $root
    $created=$true
    if($new.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Staging alias refused.'}
    $acl=Get-Acl -LiteralPath $root
    $acl.SetAccessRuleProtection($true,$false)
    $self=[Security.Principal.WindowsIdentity]::GetCurrent().User
    foreach($principal in @($self,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'),$account.Sid)){
        $rights=if($principal -eq $account.Sid){'ReadAndExecute'}else{'FullControl'}
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal,$rights,'ContainerInherit,ObjectInherit','None','Allow'))
    }
    Set-Acl -LiteralPath $root -AclObject $acl
    foreach($f in $files){
        $src=Join-Path $PSScriptRoot $f; $dst=Join-Path $root $f
        Copy-Item -LiteralPath $src -Destination $dst
        if((Get-FileHash -LiteralPath $src).Hash -cne (Get-FileHash -LiteralPath $dst).Hash){throw 'Staged controller differs.'}
    }
    $stage='protected-scope-receipt'
    if($env:GITHUB_RUN_ID -cnotmatch '^[1-9][0-9]{1,19}$' -or $env:GITHUB_SHA -cnotmatch '^[a-f0-9]{40}$'){throw 'Hosted run identity refused.'}
    $receipt=Join-Path $root 'hosted-venue-scope.txt'
    if(Test-Path -LiteralPath $receipt){throw 'Scope receipt already exists.'}
    $binding='hub-hosted-venue-v1|github-hosted|Windows|X64|1|brucerry/embedded-linux-diagnostic-hub|'+$env:GITHUB_RUN_ID+'|'+$env:GITHUB_SHA+'|'+$account.Sid.Value
    $body=[Text.Encoding]::ASCII.GetBytes($binding)
    $writer=[IO.File]::Open($receipt,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    $createdReceipt=$true
    try {$writer.Write($body,0,$body.Length)}finally{$writer.Dispose()}
    $scopeDigest=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($body)).ToLowerInvariant()
    $stage='own-desktop-preflight'
    $p=[Diagnostics.ProcessStartInfo]::new()
    $p.FileName=[IO.Path]::GetFullPath((Join-Path $PSHOME 'pwsh.exe'))
    $p.WorkingDirectory=$root; $p.UseShellExecute=$false; $p.LoadUserProfile=$true
    $p.UserName=$name; $p.Domain=$env:COMPUTERNAME; $p.Password=$secret
    $p.RedirectStandardOutput=$true; $p.RedirectStandardError=$true
    foreach($arg in @('-NoLogo','-NoProfile','-NonInteractive','-STA','-File',(Join-Path $root 'owned.ps1'),'-AccountSid',$account.Sid.Value,'-RunId',$env:GITHUB_RUN_ID,'-Controller',$env:GITHUB_SHA,'-ScopeDigest',$scopeDigest)){$p.ArgumentList.Add($arg)}
    $child=[Diagnostics.Process]::Start($p)
    if($null -eq $child){throw 'No owned child.'}
    $out=$child.StandardOutput.ReadToEndAsync(); $err=$child.StandardError.ReadToEndAsync()
    if(-not $child.WaitForExit(45000) -or -not $out.Wait(3000) -or -not $err.Wait(3000)){throw 'Owned child observation timed out.'}
    if($out.Result.Length -gt 1024 -or $err.Result.Length -gt 3840){throw 'Owned child output bound exceeded.'}
    $observed='unobserved'
    $line=$out.Result.TrimEnd([char[]]"`r`n")
    if($line -cmatch '^HUB_OWN_VENUE (scope:refused|token:refused|desktop:(?:refused|own-default-interactive-desktop|noninteractive|session-refused|station-refused|desktop-refused|platform-refused))$'){$observed=$Matches[1]}
    Write-Output ('::notice title=Own Windows desktop preflight::'+$observed)
    if($child.ExitCode -ne 0 -or $err.Result.Length -ne 0 -or $observed -cne 'desktop:own-default-interactive-desktop'){throw 'Interactive venue not verified.'}
} catch {
    Write-Output ('::error title=Windows preflight phase::'+$stage)
    throw 'Windows desktop venue not verified.'
} finally {
    try {
        if($null -ne $child){
            if(-not $child.HasExited){$child.Kill();if(-not $child.WaitForExit(5000)){throw 'Owned process did not exit.'}}
            $child.Dispose()
        }
    } finally {
        $secret.Dispose()
        if($null -ne $account){
            Remove-LocalUser -SID $account.Sid
            if(Get-LocalUser -SID $account.Sid -ErrorAction SilentlyContinue){throw 'Disposable account still exists.'}
        }
        if($created){
            if($createdReceipt){Remove-Item -LiteralPath $receipt -ErrorAction Stop}
            foreach($f in $files){$file=Join-Path $root $f;if(Test-Path -LiteralPath $file -PathType Leaf){Remove-Item -LiteralPath $file}}
            Remove-Item -LiteralPath $root
        }
    }
}
Write-Output '::notice title=Windows venue cleanup::owned account and staging retired; Setup never run'
