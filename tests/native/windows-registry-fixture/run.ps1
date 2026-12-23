$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
$phase='admission';$account=$null;$child=$null;$safeClosed=$false;$observed=$false;$openMark='none'
function Park {while($true){Start-Sleep -Seconds 10}}
$script:diagnosticAdmitted=$false
$script:diagnosticPhaseKeys=@('reached_admission','reached_admission_source','reached_admission_helper','reached_admission_pins_compile','reached_admission_token_compile','reached_admission_pwsh_process','reached_admission_pwsh_item','reached_admission_pwsh_version','reached_admission_pwsh_container','reached_admission_pwsh_reparse','reached_admission_pwsh_basename','reached_admission_pwsh_location','reached_account','reached_stage_directory','reached_stage_acl','reached_stage_payload_copy','reached_stage_source_copy','reached_stage_config','reached_driver_start','reached_driver_token','reached_driver_go','reached_driver_closure','reached_driver_terminal','reached_account_close')
$script:diagnosticBooleanKeys=@('parent_refused','park_requested','terminal_startup_crlf')
$script:diagnosticDriverKeys=@('driver_open','driver_closed')
$script:diagnosticDriverValues=@('refused-admission','refused-pins','refused-launch','refused-ready','refused-parent','refused-ack','refused-closure','refused-result','refused-output','startup-crlf','refused-result-read','refused-result-refusal-read','refused-result-unobserved','refused-result-streams','refused-result-release','refused-result-refusal-helper-admission','refused-result-refusal-helper-prepin','refused-result-refusal-helper-transport','refused-result-refusal-helper-postpin','refused-result-refusal-native-arg-count','refused-result-refusal-native-arg-pid','refused-result-refusal-native-arg-root','refused-result-refusal-native-arg-folder','refused-result-refusal-native-arg-uuid','refused-result-refusal-native-parent-open','refused-result-refusal-native-pp-alive','refused-result-refusal-native-pp-snapshot','refused-result-refusal-native-pp-first','refused-result-refusal-native-pp-relation','refused-result-refusal-native-pp-enum','refused-result-refusal-native-pp-image','refused-result-refusal-native-pp-late','refused-result-refusal-native-self-path','refused-result-refusal-native-self-open','refused-result-refusal-native-self-info','refused-result-refusal-native-self-module','refused-result-refusal-native-self-mapped','refused-result-refusal-native-self-final','refused-result-refusal-native-self-name','refused-result-refusal-native-self-size','refused-result-refusal-native-hkcu-open','refused-result-refusal-native-anc1-open','refused-result-refusal-native-anc2-open','refused-result-refusal-native-anc3-open','refused-result-refusal-native-anc4-open','refused-result-refusal-native-anc5-open','refused-result-refusal-native-anc1-link','refused-result-refusal-native-anc2-link','refused-result-refusal-native-anc3-link','refused-result-refusal-native-anc4-link','refused-result-refusal-native-anc5-link','refused-result-refusal-native-parent-reopen','refused-result-refusal-native-parent-alias','refused-result-refusal-native-parent-link','refused-result-refusal-native-close-hkcu','refused-result-refusal-native-close-anc','refused-result-refusal-native-parent-absent','refused-result-refusal-native-parent-late','refused-result-refusal-native-close-user','refused-result-refusal-native-self-recheck','refused-result-refusal-native-self-close','refused-result-refusal-native-parent-close','refused-result-refusal-native-ou-size-api','refused-result-refusal-native-pu-size-api','refused-result-refusal-native-ou-size-len','refused-result-refusal-native-pu-size-len','refused-result-refusal-native-ou-read-api','refused-result-refusal-native-pu-read-api','refused-result-refusal-native-ou-read-len','refused-result-refusal-native-pu-read-len','refused-result-refusal-native-oe-read-api','refused-result-refusal-native-pe-read-api','refused-result-refusal-native-oe-read-len','refused-result-refusal-native-pe-read-len','refused-result-refusal-native-ou-meta-len','refused-result-refusal-native-pu-meta-len','refused-result-refusal-native-ou-sid-range','refused-result-refusal-native-pu-sid-range','refused-result-refusal-native-ou-sid-valid','refused-result-refusal-native-pu-sid-valid','refused-result-refusal-native-ou-sid-size','refused-result-refusal-native-pu-sid-size','refused-result-refusal-native-own-token-open','refused-result-refusal-native-par-token-open','refused-result-refusal-native-sid-not-equal','refused-result-refusal-native-own-elevated','refused-result-refusal-native-par-elevated','refused-result-refusal-native-own-token-close','refused-result-refusal-native-par-token-close','refused-result-refusal-native-other','refused-result-refusal-streams')
$script:diagnosticSeen=[System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
function Diagnostic([string]$key,[string]$value){
  # Diagnostic transport only: neither positive proof nor negative transport may change existing acceptance.
  try{
    $allowed=(($key -cin $script:diagnosticPhaseKeys -or $key -cin $script:diagnosticBooleanKeys) -and $value -ceq 'yes') -or
      ($key -cin $script:diagnosticDriverKeys -and $value -cin $script:diagnosticDriverValues) -or
      ($key -ceq 'prerequisite_branch' -and $value -cin @('existing-parent','missing-parent'))
    if(-not $script:diagnosticAdmitted -or -not $allowed -or -not $env:GITHUB_OUTPUT -or -not $script:diagnosticSeen.Add($key)){return}
    [IO.File]::AppendAllText($env:GITHUB_OUTPUT,($key+'='+$value+"`n"),[Text.UTF8Encoding]::new($false))
  }catch{} # Missing or partial transport is diagnostic uncertainty; no retry or effect on proof.
}
function Progress([string]$p){
  if($p -cne 'driver-closure'){Diagnostic ('reached_'+$p.Replace('-','_')) 'yes'}
  Write-Output ('HUB_REGISTRY_PREREQ_ACTUAL_PROGRESS phase='+$p)
}
try{
  Progress 'admission'
  if($env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or $env:GITHUB_REF -cne 'refs/heads/ci/v060-windows-registry-packaged-fixed-token-20261223' -or
     $env:GITHUB_EVENT_NAME -cne 'push' -or $env:GITHUB_RUN_ATTEMPT -cne '1' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
     $env:RUNNER_OS -cne 'Windows' -or $env:RUNNER_ARCH -cne 'X64' -or -not [Environment]::UserInteractive){throw 'Hosted proof only'}
  $script:diagnosticAdmitted=$true
  Diagnostic 'reached_admission' 'yes'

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
  [RegistryProofPins]::RefusalSelfTest()
  [RegistryProofPins]::ResultBranchSelfTest()
  [RegistryProofPipe]::RefusalEofSelfTest()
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
  $account=New-LocalUser -Name $name -Password $password -Description 'Disposable Hub read-only prerequisite proof' -AccountExpires ((Get-Date).AddMinutes(15))
  if($null -eq $account -or $account.Name -cne $name -or -not $account.SID){throw 'Account'}
  $sid=$account.SID.Value
  if($sid -cnotmatch '^S-1-5-21-[0-9-]+$'){throw 'SID'}
  $phase='stage-directory';Progress $phase
  $stage=Join-Path $env:ProgramData ('HubRegistryRollbackCI-'+[Guid]::NewGuid().ToString('N'))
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
  $phase='stage-payload-copy';Progress $phase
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
  $phase='stage-source-copy';Progress $phase
  foreach($pair in @(@($driverSource,'driver.ps1'),@($pinsSource,'RegistryProofPins.cs'),@($tokenSource,'TargetToken.cs'))){
    $dest=Join-Path $stage $pair[1];Copy-Item -LiteralPath $pair[0] -Destination $dest
    if((Get-FileHash -LiteralPath $dest).Hash -cne (Get-FileHash -LiteralPath $pair[0]).Hash){throw 'Source copy'}
  }
  $phase='stage-config';Progress $phase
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
  $out=[RegistryProofDriverPipe]::new($child.StandardOutput.BaseStream)
  $err=[RegistryProofDriverPipe]::new($child.StandardError.BaseStream)
  $phase='driver-token';Progress $phase
  $actual=[HubHostedTargetToken]::Observe($child)
  if($actual.image -ine $pwsh -or $actual.token.userSid -cne $sid -or $actual.token.isElevated -or
     $actual.token.hasAdministratorsSid -or $actual.token.elevationType -ne 1 -or $actual.token.integrityRid -ne 8192){throw 'Driver token'}
  $phase='driver-go';Progress $phase
  $child.StandardInput.WriteLine('GO_HUB_REGISTRY_PREREQ_V1');$child.StandardInput.Close()
  $phase='driver-closure';Progress $phase
  $clock=[Diagnostics.Stopwatch]::StartNew()
  while($clock.Elapsed.TotalSeconds -lt 110 -and (-not $child.HasExited -or -not $out.IsComplete -or -not $err.IsComplete)){
    if(-not $observed -and -not $out.IsComplete){
      $mark=$out.ObservedRefusal()
      if($mark -cne 'none'){$openMark=$mark;Write-Output ('HUB_REGISTRY_PREREQ_ACTUAL_DRIVER_OBSERVED status='+$mark+' stream=open-at-observation');$observed=$true}
    }
    Start-Sleep -Milliseconds 100
  }
  if(-not $child.HasExited -or -not $out.IsComplete -or -not $err.IsComplete -or $clock.Elapsed.TotalSeconds -ge 110){throw 'Driver closure'}
  Diagnostic 'reached_driver_closure' 'yes'
  if($openMark -cne 'none'){Diagnostic 'driver_open' $openMark}
  $phase='driver-terminal';Progress $phase
  $child.WaitForExit()
  $o=$out.Result();$e=$err.Result();$code=$child.ExitCode
  if($e -cne 'empty' -or -not (($code -eq 0 -and $o -cin @('pass','pass-parent-missing')) -or ($code -eq 1 -and $o -ceq 'startup-crlf'))){
    if($o.StartsWith('refused-',[StringComparison]::Ordinal)){Diagnostic 'driver_closed' $o;Write-Output ('HUB_REGISTRY_PREREQ_ACTUAL_DRIVER_OBSERVED status='+$o+' stream=closed')}
    throw 'Driver proof'
  }
  $safeClosed=$true;$child.Dispose()
  $phase='account-close';Progress $phase
  Remove-LocalUser -SID $account.SID
  if($o -ceq 'startup-crlf'){Diagnostic 'terminal_startup_crlf' 'yes';Write-Output 'HUB_REGISTRY_PREREQ_ACTUAL_REFUSED phase=startup-crlf proofReceipt=yes normalClosure=yes';exit 1}
  if($o -ceq 'pass-parent-missing'){
    Diagnostic 'prerequisite_branch' 'missing-parent'
    Write-Output 'HUB_REGISTRY_PREREQ_ACTUAL_PASS registryReadOnly=true parentMissing=true transactionExecuted=false installerExecuted=false releaseAcceptance=false'
  }else{
    Diagnostic 'prerequisite_branch' 'existing-parent'
    Write-Output 'HUB_REGISTRY_PREREQ_ACTUAL_PASS registryReadOnly=true parentMissing=false transactionExecuted=false installerExecuted=false releaseAcceptance=false'
  }
}catch{
  if($phase -cnotin @('admission','admission-source','admission-helper','admission-pins-compile','admission-token-compile','admission-pwsh-process','admission-pwsh-item','admission-pwsh-version','admission-pwsh-container','admission-pwsh-reparse','admission-pwsh-basename','admission-pwsh-location','account','stage-directory','stage-acl','stage-payload-copy','stage-source-copy','stage-config','driver-start','driver-token','driver-go','driver-closure','driver-terminal','account-close')){$phase='admission'}
  if($phase -ceq 'driver-closure'){
    Diagnostic 'reached_driver_closure' 'yes'
    if($openMark -cne 'none'){Diagnostic 'driver_open' $openMark}
  }
  Diagnostic 'parent_refused' 'yes'
  Write-Output ('HUB_REGISTRY_PREREQ_ACTUAL_REFUSED phase='+$phase)
  if($null -ne $child -and -not $safeClosed){Diagnostic 'park_requested' 'yes';Park}
  exit 1
}
