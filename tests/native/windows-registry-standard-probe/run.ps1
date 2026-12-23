$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
$phase='admission';$account=$null;$child=$null;$closed=$false;$observed=$false
function Park {while($true){Start-Sleep -Seconds 10}}
function Progress([string]$p){Write-Output ('HUB_REGISTRY_ANCESTOR_PROBE_PROGRESS phase='+$p)}
try{
  Progress 'admission'
  if($env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or $env:GITHUB_REF -cne 'refs/heads/ci/v060-windows-registry-ancestor-prereq-20261223' -or
     $env:GITHUB_EVENT_NAME -cne 'push' -or $env:GITHUB_RUN_ATTEMPT -cne '1' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
     $env:RUNNER_OS -cne 'Windows' -or $env:RUNNER_ARCH -cne 'X64' -or -not [Environment]::UserInteractive){throw 'Hosted only'}
  $source=(Get-Location).Path
  $tree=(& git rev-parse 'HEAD^{tree}').Trim()
  if($LASTEXITCODE -ne 0 -or $tree -cnotmatch '^[a-f0-9]{40}$' -or $env:GITHUB_SHA -cnotmatch '^[a-f0-9]{40}$' -or
     $env:GITHUB_RUN_ID -cnotmatch '^[1-9][0-9]{0,20}$'){throw 'Source'}
  $pinsSource=Join-Path $source 'tests/native/windows-registry-fixture/RegistryProofPins.cs'
  $tokenSource=Join-Path $source 'tests/hosted-windows-standard-downloader/TargetToken.cs'
  $driverSource=Join-Path $source 'tests/native/windows-registry-standard-probe/driver.ps1'
  $pipeSource=Join-Path $source 'tests/native/windows-registry-standard-probe/ProbePipe.cs'
  $prereqSource=Join-Path $source 'tests/native/windows-registry-standard-probe/RegistryAncestorPrereq.cs'
  $phase='pins-compile';Progress $phase;Add-Type -LiteralPath $pinsSource
  $phase='token-compile';Progress $phase;Add-Type -LiteralPath $tokenSource
  $phase='pipe-compile';Progress $phase;Add-Type -LiteralPath $pipeSource
  [RegistryStandardProbeLine]::SelfTest()
  $phase='pwsh-process';Progress $phase;$pwsh=(Get-Process -Id $PID).Path
  $phase='pwsh-item';Progress $phase;$pitem=Get-Item -LiteralPath $pwsh -Force
  $phase='pwsh-version';Progress $phase;if($PSVersionTable.PSVersion.Major -lt 7){throw 'pwsh'}
  $phase='pwsh-container';Progress $phase;if($pitem.PSIsContainer){throw 'pwsh'}
  $phase='pwsh-reparse';Progress $phase;if($pitem.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'pwsh'}
  $phase='pwsh-basename';Progress $phase;if(-not [string]::Equals($pitem.Name,'pwsh.exe',[StringComparison]::OrdinalIgnoreCase)){throw 'pwsh'}
  $phase='pwsh-location';Progress $phase;if(-not $pwsh.StartsWith(($env:ProgramFiles+'\PowerShell\'),[StringComparison]::OrdinalIgnoreCase)){throw 'pwsh'}
  $phase='account';Progress $phase
  $name='hubr'+[Guid]::NewGuid().ToString('N').Substring(0,12)
  $password=[Security.SecureString]::new();$random=[Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
  foreach($c in ('Aa5!'+[Convert]::ToBase64String($random)).ToCharArray()){$password.AppendChar($c)}
  [Array]::Clear($random,0,$random.Length);$password.MakeReadOnly()
  $account=New-LocalUser -Name $name -Password $password -Description 'Disposable Hub inert standard-user CI probe' -AccountExpires ((Get-Date).AddMinutes(15))
  if($null -eq $account -or $account.Name -cne $name -or -not $account.SID){throw 'Account'}
  $sid=$account.SID.Value;if($sid -cnotmatch '^S-1-5-21-[0-9-]+$'){throw 'SID'}
  $phase='stage-directory';Progress $phase
  $stage=Join-Path $env:ProgramData ('HubRegistryStandardProbeCI-'+[Guid]::NewGuid().ToString('N'))
  if(Test-Path -LiteralPath $stage){throw 'Stage'}
  $directory=New-Item -ItemType Directory -Path $stage
  if($directory.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Stage'}
  $phase='stage-acl';Progress $phase
  $acl=Get-Acl -LiteralPath $stage;$acl.SetAccessRuleProtection($true,$false)
  $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User
  foreach($principal in @($owner,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'),$account.SID)){
    $rights=if($principal -eq $account.SID){'ReadAndExecute'}else{'FullControl'}
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal,$rights,'ContainerInherit,ObjectInherit','None','Allow'))
  }
  Set-Acl -LiteralPath $stage -AclObject $acl
  $phase='stage-copy';Progress $phase
  foreach($pair in @(@($driverSource,'driver.ps1'),@($pinsSource,'RegistryProofPins.cs'),@($tokenSource,'TargetToken.cs'),@($prereqSource,'RegistryAncestorPrereq.cs'))){
    $item=Get-Item -LiteralPath $pair[0] -Force
    if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -gt 65536){throw 'Source'}
    $dest=Join-Path $stage $pair[1];if(Test-Path -LiteralPath $dest){throw 'Destination'}
    Copy-Item -LiteralPath $item.FullName -Destination $dest
    if((Get-FileHash -LiteralPath $dest).Hash -cne (Get-FileHash -LiteralPath $item.FullName).Hash){throw 'Source copy'}
  }
  $phase='sentinel';Progress $phase
  $sentinel=Join-Path $stage 'sentinel.txt';$data=[Text.Encoding]::ASCII.GetBytes('HUB-STANDARD-USER-INERT-SENTINEL-V1')
  $fd=[IO.File]::Open($sentinel,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$fd.Write($data,0,$data.Length);$fd.Flush($true)}finally{$fd.Dispose()}
  function Hash([string]$p){return (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}
  $phase='config';Progress $phase
  $cfg=[ordered]@{run=$env:GITHUB_RUN_ID;commit=$env:GITHUB_SHA;tree=$tree;pwsh=$pwsh;
    pinsHash=(Hash (Join-Path $stage 'RegistryProofPins.cs'));tokenHash=(Hash (Join-Path $stage 'TargetToken.cs'));sentinelHash=(Hash $sentinel);prereqHash=(Hash (Join-Path $stage 'RegistryAncestorPrereq.cs'))}
  $config=Join-Path $stage 'config.json';$bytes=[Text.Encoding]::ASCII.GetBytes(($cfg|ConvertTo-Json -Compress))
  if($bytes.Length -gt 4096){throw 'Config'}
  $fd=[IO.File]::Open($config,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$fd.Write($bytes,0,$bytes.Length);$fd.Flush($true)}finally{$fd.Dispose()}
  $digest=Hash $config
  $phase='driver-start';Progress $phase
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
  $out=[RegistryStandardProbePipe]::new($child.StandardOutput.BaseStream)
  $err=[RegistryStandardProbePipe]::new($child.StandardError.BaseStream)
  $phase='driver-token';Progress $phase
  $actual=[HubHostedTargetToken]::Observe($child)
  if($actual.image -ine $pwsh -or $actual.token.userSid -cne $sid -or $actual.token.isElevated -or
     $actual.token.hasAdministratorsSid -or $actual.token.elevationType -ne 1 -or $actual.token.integrityRid -ne 8192){throw 'Driver token'}
  $phase='driver-go';Progress $phase
  $child.StandardInput.WriteLine('GO_HUB_REGISTRY_ANCESTOR_PROBE_V1');$child.StandardInput.Close()
  $phase='driver-closure';Progress $phase
  $clock=[Diagnostics.Stopwatch]::StartNew()
  while($clock.Elapsed.TotalSeconds -lt 60 -and (-not $child.HasExited -or -not $out.IsComplete -or -not $err.IsComplete)){
    if(-not $observed -and -not $out.IsComplete){
      $mark=$out.ObservedRefusal()
      if($mark -cne 'none'){
        Write-Output ('HUB_REGISTRY_ANCESTOR_PROBE_DRIVER_OBSERVED status='+$mark+' stream=open-at-observation')
        $observed=$true
      }
    }
    Start-Sleep -Milliseconds 100
  }
  if(-not $child.HasExited -or -not $out.IsComplete -or -not $err.IsComplete -or $clock.Elapsed.TotalSeconds -ge 60){throw 'Driver closure'}
  $child.WaitForExit();$closed=$true
  $o=$out.Final();$e=$err.Final();$code=$child.ExitCode
  if($code -ne 0 -or $o -cne 'pass' -or $e -cne 'empty'){
    if($code -eq 1 -and $e -ceq 'empty' -and $o -cin @('refused-registry-compile','refused-registry-probe','refused-registry-hkcu-open-missing','refused-registry-hkcu-open-denied','refused-registry-hkcu-open-other','refused-registry-ancestor1-open-missing','refused-registry-ancestor1-open-denied','refused-registry-ancestor1-open-other','refused-registry-ancestor1-link-present','refused-registry-ancestor1-link-denied','refused-registry-ancestor1-link-other','refused-registry-ancestor2-open-missing','refused-registry-ancestor2-open-denied','refused-registry-ancestor2-open-other','refused-registry-ancestor2-link-present','refused-registry-ancestor2-link-denied','refused-registry-ancestor2-link-other','refused-registry-ancestor3-open-missing','refused-registry-ancestor3-open-denied','refused-registry-ancestor3-open-other','refused-registry-ancestor3-link-present','refused-registry-ancestor3-link-denied','refused-registry-ancestor3-link-other','refused-registry-ancestor4-open-missing','refused-registry-ancestor4-open-denied','refused-registry-ancestor4-open-other','refused-registry-ancestor4-link-present','refused-registry-ancestor4-link-denied','refused-registry-ancestor4-link-other','refused-registry-ancestor5-open-missing','refused-registry-ancestor5-open-denied','refused-registry-ancestor5-open-other','refused-registry-ancestor5-link-present','refused-registry-ancestor5-link-denied','refused-registry-ancestor5-link-other','refused-registry-close','refused-registry-transport','refused-registry-repeat')){
      try{if($env:GITHUB_OUTPUT){[IO.File]::AppendAllText($env:GITHUB_OUTPUT,('category='+$o+"`n"),[Text.UTF8Encoding]::new($false))}}catch{}
    }
    if($o.StartsWith('refused-',[StringComparison]::Ordinal)){Write-Output ('HUB_REGISTRY_ANCESTOR_PROBE_DRIVER_OBSERVED status='+$o+' stream=closed')}
    throw 'Driver proof'
  }
  $child.Dispose()
  $phase='account-close';Progress $phase
  Remove-LocalUser -SID $account.SID
  Write-Output 'HUB_REGISTRY_ANCESTOR_PROBE_PASS noApp=true registryReadOnly=true registryMutation=false'
}catch{
  if($phase -cnotin @('admission','pins-compile','token-compile','pipe-compile','pwsh-process','pwsh-item','pwsh-version','pwsh-container','pwsh-reparse','pwsh-basename','pwsh-location','account','stage-directory','stage-acl','stage-copy','sentinel','config','driver-start','driver-token','driver-go','driver-closure','account-close')){$phase='admission'}
  Write-Output ('HUB_REGISTRY_ANCESTOR_PROBE_REFUSED phase='+$phase)
  if($null -ne $child -and -not $closed){Park}
  exit 1
}
