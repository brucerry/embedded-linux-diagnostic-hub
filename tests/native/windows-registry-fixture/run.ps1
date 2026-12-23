$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
$phase='admission';$account=$null;$child=$null;$safeClosed=$false;$observed=$false
function Park {while($true){Start-Sleep -Seconds 10}}
function Progress([string]$p){Write-Output ('HUB_REGISTRY_ROLLBACK_ACTUAL_PROGRESS phase='+$p)}
try{
  Progress 'admission'
  if($env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or $env:GITHUB_REF -cne 'refs/heads/ci/v060-windows-registry-rollback-actual-observe-20261223' -or
     $env:GITHUB_EVENT_NAME -cne 'push' -or $env:GITHUB_RUN_ATTEMPT -cne '1' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
     $env:RUNNER_OS -cne 'Windows' -or $env:RUNNER_ARCH -cne 'X64' -or -not [Environment]::UserInteractive){throw 'Hosted proof only'}

  $phase='admission-source';Progress $phase
  $source=(Get-Location).Path
  $tree=(& git rev-parse 'HEAD^{tree}').Trim()
  if($LASTEXITCODE -ne 0 -or $tree -cnotmatch '^[a-f0-9]{40}$' -or $env:GITHUB_SHA -cnotmatch '^[a-f0-9]{40}$' -or
     $env:GITHUB_RUN_ID -cnotmatch '^[1-9][0-9]{0,20}$'){throw 'Source'}
  $phase='admission-helper';Progress $phase
  $appSource=Join-Path $source 'release/win-unpacked'
  $helper=Join-Path $appSource 'resources/windows-setup-registry.exe'
  $compiled=Join-Path $env:HUB_PROOF_ROOT 'build/windows-setup-registry.exe'
  if((Get-FileHash -LiteralPath $helper).Hash -cne (Get-FileHash -LiteralPath $compiled).Hash){throw 'Helper changed'}
  $pinsSource=Join-Path $source 'tests/native/windows-registry-fixture/RegistryProofPins.cs'
  $tokenSource=Join-Path $source 'tests/hosted-windows-standard-downloader/TargetToken.cs'
  $driverSource=Join-Path $source 'tests/native/windows-registry-fixture/driver.ps1'
  $phase='admission-pins-compile';Progress $phase
  Add-Type -LiteralPath $pinsSource
  [RegistryProofDriverLine]::SelfTest()
  $phase='admission-token-compile';Progress $phase
  Add-Type -LiteralPath $tokenSource
  $phase='admission-pwsh-process';Progress $phase
  $pwsh=(Get-Process -Id $PID).Path
  $phase='admission-pwsh-item';Progress $phase
  $pitem=Get-Item -LiteralPath $pwsh -Force
  $phase='admission-pwsh-version';Progress $phase
  if($PSVersionTable.PSVersion.Major -lt 7){throw 'pwsh'}
  $phase='admission-pwsh-container';Progress $phase
  if($pitem.PSIsContainer){throw 'pwsh'}
  $phase='admission-pwsh-reparse';Progress $phase
  if($pitem.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'pwsh'}
  $phase='admission-pwsh-basename';Progress $phase
  if(-not [string]::Equals($pitem.Name,'pwsh.exe',[StringComparison]::OrdinalIgnoreCase)){throw 'pwsh'}
  $phase='admission-pwsh-location';Progress $phase
  if(-not $pwsh.StartsWith(($env:ProgramFiles+'\PowerShell\'),[StringComparison]::OrdinalIgnoreCase)){throw 'pwsh'}
  $phase='account';Progress $phase
  $name='hubr'+[Guid]::NewGuid().ToString('N').Substring(0,12)
  $password=[Security.SecureString]::new();$random=[Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
  foreach($c in ('Aa5!'+[Convert]::ToBase64String($random)).ToCharArray()){$password.AppendChar($c)}
  [Array]::Clear($random,0,$random.Length);$password.MakeReadOnly()
  $account=New-LocalUser -Name $name -Password $password -Description 'Disposable Hub rollback-only CI proof' -AccountExpires ((Get-Date).AddMinutes(15))
  if($null -eq $account -or $account.Name -cne $name -or -not $account.SID){throw 'Account'}
  $sid=$account.SID.Value
  if($sid -cnotmatch '^S-1-5-21-[0-9-]+$'){throw 'SID'}
  $phase='stage';Progress $phase
  $stage=Join-Path $env:ProgramData ('HubRegistryRollbackCI-'+[Guid]::NewGuid().ToString('N'))
  if(Test-Path -LiteralPath $stage){throw 'Stage'}
  $directory=New-Item -ItemType Directory -Path $stage
  if($directory.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Stage'}
  $acl=Get-Acl -LiteralPath $stage;$acl.SetAccessRuleProtection($true,$false)
  $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User
  foreach($principal in @($owner,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'),$account.SID)){
    $rights=if($principal -eq $account.SID){'ReadAndExecute'}else{'FullControl'}
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal,$rights,'ContainerInherit,ObjectInherit','None','Allow'))
  }
  Set-Acl -LiteralPath $stage -AclObject $acl
  $app=Join-Path $stage 'app';[IO.Directory]::CreateDirectory($app)|Out-Null
  $dirs=[System.Collections.Generic.Queue[object]]::new()
  $dirs.Enqueue(@($appSource,$app));$count=0;$total=[long]0
  while($dirs.Count -gt 0){
    $pair=$dirs.Dequeue();$from=Get-Item -LiteralPath $pair[0] -Force
    if(-not $from.PSIsContainer -or ($from.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Payload directory'}
    foreach($item in @(Get-ChildItem -LiteralPath $pair[0] -Force)){
      if(++$count -gt 4096 -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Payload bounds'}
      $dest=Join-Path $pair[1] $item.Name
      if(Test-Path -LiteralPath $dest){throw 'Payload collision'}
      if($item.PSIsContainer){[IO.Directory]::CreateDirectory($dest)|Out-Null;$dirs.Enqueue(@($item.FullName,$dest))}
      else{
        $total+=$item.Length
        if($item.Length -gt 536870912 -or $total -gt 2147483648){throw 'Payload bounds'}
        Copy-Item -LiteralPath $item.FullName -Destination $dest
        if((Get-FileHash -LiteralPath $dest).Hash -cne (Get-FileHash -LiteralPath $item.FullName).Hash){throw 'Payload copy'}
      }
    }
  }
  foreach($pair in @(@($driverSource,'driver.ps1'),@($pinsSource,'RegistryProofPins.cs'),@($tokenSource,'TargetToken.cs'))){
    $dest=Join-Path $stage $pair[1];Copy-Item -LiteralPath $pair[0] -Destination $dest
    if((Get-FileHash -LiteralPath $dest).Hash -cne (Get-FileHash -LiteralPath $pair[0]).Hash){throw 'Source copy'}
  }
  $exe=Get-Item -LiteralPath (Join-Path $app 'Diagnostic Hub.exe');$asar=Get-Item -LiteralPath (Join-Path $app 'resources/app.asar')
  $native=Get-Item -LiteralPath (Join-Path $app 'resources/windows-setup-registry.exe')
  function Hash([string]$p){return (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}
  $cfg=[ordered]@{run=$env:GITHUB_RUN_ID;commit=$env:GITHUB_SHA;tree=$tree;version='0.6.0';
    exeSize=$exe.Length;exeHash=(Hash $exe.FullName);asarSize=$asar.Length;asarHash=(Hash $asar.FullName);
    helperSize=$native.Length;helperHash=(Hash $native.FullName);
    driverHash=(Hash (Join-Path $stage 'driver.ps1'));pinsHash=(Hash (Join-Path $stage 'RegistryProofPins.cs'));
    tokenHash=(Hash (Join-Path $stage 'TargetToken.cs'))}
  $config=Join-Path $stage 'config.json'
  $bytes=[Text.Encoding]::ASCII.GetBytes(($cfg|ConvertTo-Json -Compress))
  if($bytes.Length -gt 4096){throw 'Config'}
  $fd=[IO.File]::Open($config,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$fd.Write($bytes,0,$bytes.Length);$fd.Flush($true)}finally{$fd.Dispose()}
  $digest=Hash $config
  $phase='driver';Progress $phase
  $start=[Diagnostics.ProcessStartInfo]::new()
  $start.FileName=$pwsh;$start.WorkingDirectory=$stage;$start.UseShellExecute=$false
  $start.UserName=$name;$start.Domain=$env:COMPUTERNAME;$start.Password=$password;$start.LoadUserProfile=$true
  $start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true;$start.RedirectStandardInput=$true
  $driver=Join-Path $stage 'driver.ps1'
  if($driver -match '[\x00-\x1f''"]' -or $config -match '[\x00-\x1f''"]'){throw 'Bootstrap path'}
  $bootstrap="& '$driver' -ConfigPath '$config' -ConfigHash '$digest' -ExpectedSid '$sid'"
  $start.Arguments='-NoProfile -NonInteractive -EncodedCommand '+[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($bootstrap))
  $child=[Diagnostics.Process]::Start($start)
  if($null -eq $child){throw 'Driver'}
  $out=[RegistryProofDriverPipe]::new($child.StandardOutput.BaseStream)
  $err=[RegistryProofDriverPipe]::new($child.StandardError.BaseStream)
  $actual=[HubHostedTargetToken]::Observe($child)
  if($actual.image -ine $pwsh -or $actual.token.userSid -cne $sid -or $actual.token.isElevated -or
     $actual.token.hasAdministratorsSid -or $actual.token.elevationType -ne 1 -or $actual.token.integrityRid -ne 8192){throw 'Driver token'}
  $child.StandardInput.WriteLine('GO_HUB_REGISTRY_ROLLBACK_V1');$child.StandardInput.Close()
  $phase='driver-closure';Progress $phase
  $clock=[Diagnostics.Stopwatch]::StartNew()
  while($clock.Elapsed.TotalSeconds -lt 110 -and (-not $child.HasExited -or -not $out.IsComplete -or -not $err.IsComplete)){
    if(-not $observed -and -not $out.IsComplete){
      $mark=$out.ObservedRefusal()
      if($mark -cne 'none'){Write-Output ('HUB_REGISTRY_ROLLBACK_ACTUAL_DRIVER_OBSERVED status='+$mark+' stream=open-at-observation');$observed=$true}
    }
    Start-Sleep -Milliseconds 100
  }
  if(-not $child.HasExited -or -not $out.IsComplete -or -not $err.IsComplete -or $clock.Elapsed.TotalSeconds -ge 110){throw 'Driver closure'}
  $child.WaitForExit()
  $o=$out.Result();$e=$err.Result();$code=$child.ExitCode
  if($e -cne 'empty' -or -not (($code -eq 0 -and $o -ceq 'pass') -or ($code -eq 1 -and $o -ceq 'startup-crlf'))){
    if($o.StartsWith('refused-',[StringComparison]::Ordinal)){Write-Output ('HUB_REGISTRY_ROLLBACK_ACTUAL_DRIVER_OBSERVED status='+$o+' stream=closed')}
    throw 'Driver proof'
  }
  $safeClosed=$true;$child.Dispose()
  Remove-LocalUser -SID $account.SID
  if($o -ceq 'startup-crlf'){Write-Output 'HUB_REGISTRY_ROLLBACK_ACTUAL_REFUSED phase=startup-crlf proofReceipt=yes normalClosure=yes';exit 1}
  Write-Output 'HUB_REGISTRY_ROLLBACK_ACTUAL_PASS registryRollbackOnly=true installerExecuted=false releaseAcceptance=false'
}catch{
  if($phase -cnotin @('admission','admission-source','admission-helper','admission-pins-compile','admission-token-compile','admission-pwsh-process','admission-pwsh-item','admission-pwsh-version','admission-pwsh-container','admission-pwsh-reparse','admission-pwsh-basename','admission-pwsh-location','account','stage','driver','driver-closure')){$phase='admission'}
  Write-Output ('HUB_REGISTRY_ROLLBACK_ACTUAL_REFUSED phase='+$phase)
  if($null -ne $child -and -not $safeClosed){Park}
  exit 1
}
