param([string]$ConfigPath,[string]$ConfigHash,[string]$ExpectedSid)
$ErrorActionPreference='Stop'
$phase='admission'
$pins=$null; $child=$null; $released=$false
function Park { while($true){ Start-Sleep -Seconds 10 } }
try {
  if($ConfigHash -cnotmatch '^[a-f0-9]{64}$' -or $ExpectedSid -cnotmatch '^S-1-5-21-[0-9-]+$'){throw 'Config'}
  $file=Get-Item -LiteralPath $ConfigPath -Force
  if($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.Length -lt 2 -or $file.Length -gt 4096 -or
     (Get-FileHash -LiteralPath $ConfigPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $ConfigHash){throw 'Config'}
  $config=Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
  if($config.run -cnotmatch '^[1-9][0-9]{0,20}$' -or $config.commit -cnotmatch '^[a-f0-9]{40}$' -or
     $config.tree -cnotmatch '^[a-f0-9]{40}$' -or $config.version -cne '0.6.0'){throw 'Config'}
  foreach($k in @('exeHash','asarHash','helperHash','driverHash','pinsHash','tokenHash')){
    if([string]$config.$k -cnotmatch '^[a-f0-9]{64}$'){throw 'Config'}
  }
  $stage=$file.DirectoryName
  foreach($pair in @(@('driver.ps1','driverHash'),@('RegistryProofPins.cs','pinsHash'),@('TargetToken.cs','tokenHash'))){
    $item=Get-Item -LiteralPath (Join-Path $stage $pair[0]) -Force
    if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
       (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash.ToLowerInvariant() -cne $config.($pair[1])){throw 'Input'}
  }
  foreach($name in @('ELECTRON_RUN_AS_NODE','NODE_OPTIONS','NODE_PATH','ELECTRON_ENABLE_LOGGING','ELECTRON_LOG_FILE')){
    if(Test-Path ('Env:'+$name)){throw 'Override'}
  }
  $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
  if($identity.User.Value -cne $ExpectedSid -or ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Token'}
  if(-not [Environment]::UserInteractive -or [Console]::ReadLine() -cne 'GO_HUB_REGISTRY_PREREQ_V1'){throw 'Parent admission'}
  $local=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
  $profileHome=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
  $roaming=[Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)
  if(-not $profileHome -or $local -ine (Join-Path $profileHome 'AppData/Local') -or $roaming -ine (Join-Path $profileHome 'AppData/Roaming')){throw 'Profile'}
  $env:USERPROFILE=$profileHome; $env:LOCALAPPDATA=$local; $env:APPDATA=$roaming
  $env:TEMP=Join-Path $local 'Temp';$env:TMP=$env:TEMP
  [IO.Directory]::CreateDirectory($env:TEMP)|Out-Null
  Add-Type -LiteralPath (Join-Path $stage 'RegistryProofPins.cs')
  Add-Type -LiteralPath (Join-Path $stage 'TargetToken.cs')
  $current=[Diagnostics.Process]::GetCurrentProcess()
  $token=[HubHostedTargetToken]::Observe($current).token
  if($token.userSid -cne $ExpectedSid -or $token.isElevated -or $token.hasAdministratorsSid -or $token.elevationType -ne 1 -or $token.integrityRid -ne 8192){throw 'Token'}
  $root=Join-Path $stage 'app'
  $phase='pins'
  $pins=[RegistryProofPins]::Admit($root,[long]$config.exeSize,$config.exeHash,[long]$config.asarSize,$config.asarHash,[long]$config.helperSize,$config.helperHash)
  $nonce=[Guid]::NewGuid().ToString('N')
  $channel=Join-Path $local ('HubRegistryProof-'+$config.run+'-'+$nonce)
  if(Test-Path -LiteralPath $channel){throw 'Channel exists'}
  $created=New-Item -ItemType Directory -Path $channel
  if($created.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Channel alias'}
  $profileDirectory=New-Item -ItemType Directory -Path (Join-Path $channel 'profile')
  if($profileDirectory.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Profile alias'}
  $pins.AdmitChannel([string]$config.run,$nonce)
  $phase='launch'
  $pins.Recheck()
  $start=New-Object Diagnostics.ProcessStartInfo
  $start.FileName=Join-Path $root 'Diagnostic Hub.exe'
  $start.WorkingDirectory=$root
  $start.Arguments='--hub-registry-prereq-proof --hub-registry-proof-nonce='+$nonce
  $start.UseShellExecute=$false
  $start.RedirectStandardInput=$true; $start.RedirectStandardOutput=$true; $start.RedirectStandardError=$true
  $child=[Diagnostics.Process]::Start($start)
  if($null -eq $child){throw 'Launch'}
  $out=[RegistryProofPipe]::new($child.StandardOutput.BaseStream)
  $err=[RegistryProofPipe]::new($child.StandardError.BaseStream)
  $child.StandardInput.Close()
  $id=[uint32]$child.Id
  $handle=$child.Handle
  $base='HUB_REGISTRY_PROOF_V1 '
  $tail=' '+$config.run+' '+$nonce+' '+$id
  $clock=[Diagnostics.Stopwatch]::StartNew()
  $phase='ready'
  $ready=$false
  while($clock.Elapsed.TotalSeconds -lt 35 -and -not $child.HasExited){
    if($pins.ReadWitness('ready.txt',$id)){$ready=$true;break}
    Start-Sleep -Milliseconds 50
  }
  if($clock.Elapsed.TotalSeconds -ge 35 -or $child.HasExited -or
     -not $ready){throw 'Ready'}
  $phase='parent'
  $pins.ObserveLiveParent($handle,$id)
  $actual=[HubHostedTargetToken]::Observe($child)
  if($actual.pid -ne $id -or $actual.image -ine $start.FileName -or $actual.token.userSid -cne $ExpectedSid -or
     $actual.token.isElevated -or $actual.token.hasAdministratorsSid -or $actual.token.elevationType -ne 1 -or $actual.token.integrityRid -ne 8192){throw 'Parent'}
  if($child.HasExited){throw 'Parent exited'}
  $phase='ack'
  $pins.PublishAck($id)
  $phase='closure'
  while($clock.Elapsed.TotalSeconds -lt 65 -and (-not $child.HasExited -or -not $out.IsComplete -or -not $err.IsComplete)){Start-Sleep -Milliseconds 50}
  if(-not $child.HasExited -or -not $out.IsComplete -or -not $err.IsComplete -or $clock.Elapsed.TotalSeconds -ge 65 -or $child.ExitCode -ne 0){throw 'Closure'}
  $child.WaitForExit()
  $phase='result-read'
  if(-not ($pins.ReadWitness('result.txt',$id))){
    $phase='result-refusal-streams'
    if(-not [RegistryProofPipe]::NormalEofResult($out.Result()) -or -not [RegistryProofPipe]::NormalEofResult($err.Result())){throw 'Refusal EOF'}
    $phase='result-refusal-read'
    $why=$pins.ReadRefusal($handle,$id)
    if($why -ceq 'none'){$phase='result-unobserved'}else{$phase='result-refusal-'+$why}
    throw 'Result'
  }
  $phase='result-streams'
  $resultKind=$pins.ResultKind()
  $stdout=$out.Result();$stderr=$err.Result()
  $phase='result-release'
  $pins.ReleaseAfterNormalClose($handle,$id);$released=$true
  $child.Dispose()
  if($stderr -cne 'empty' -or $stdout -cne 'empty'){
    if($stderr -ceq 'empty' -and $stdout -ceq 'startup-crlf'){
      Write-Output 'HUB_REGISTRY_PREREQ_ACTUAL_REFUSED phase=startup-crlf proofReceipt=yes normalClosure=yes'
    }else{Write-Output 'HUB_REGISTRY_PREREQ_ACTUAL_REFUSED phase=output'}
    exit 1
  }
  if($resultKind -ceq 'admit-missing'){
    Write-Output 'HUB_REGISTRY_PREREQ_ACTUAL_PASS registryReadOnly=true parentMissing=true transactionExecuted=false installerExecuted=false releaseAcceptance=false'
  }else{Write-Output 'HUB_REGISTRY_PREREQ_ACTUAL_PASS registryReadOnly=true parentMissing=false transactionExecuted=false installerExecuted=false releaseAcceptance=false'}
  exit 0
}catch {
  if($phase -cnotin @('admission','pins','launch','ready','parent','ack','closure','result','result-read','result-refusal-read','result-unobserved','result-streams','result-release','result-refusal-helper-admission','result-refusal-helper-prepin','result-refusal-helper-transport','result-refusal-helper-postpin','result-refusal-native-arg-count','result-refusal-native-arg-pid','result-refusal-native-arg-root','result-refusal-native-arg-folder','result-refusal-native-arg-uuid','result-refusal-native-parent-open','result-refusal-native-pp-alive','result-refusal-native-pp-snapshot','result-refusal-native-pp-first','result-refusal-native-pp-relation','result-refusal-native-pp-enum','result-refusal-native-pp-image','result-refusal-native-pp-late','result-refusal-native-self-path','result-refusal-native-self-open','result-refusal-native-self-info','result-refusal-native-self-module','result-refusal-native-self-mapped','result-refusal-native-self-final','result-refusal-native-self-name','result-refusal-native-self-size','result-refusal-native-hkcu-open','result-refusal-native-anc1-open','result-refusal-native-anc2-open','result-refusal-native-anc3-open','result-refusal-native-anc4-open','result-refusal-native-anc5-open','result-refusal-native-anc1-link','result-refusal-native-anc2-link','result-refusal-native-anc3-link','result-refusal-native-anc4-link','result-refusal-native-anc5-link','result-refusal-native-parent-reopen','result-refusal-native-parent-alias','result-refusal-native-parent-link','result-refusal-native-close-hkcu','result-refusal-native-close-anc','result-refusal-native-parent-absent','result-refusal-native-parent-late','result-refusal-native-close-user','result-refusal-native-self-recheck','result-refusal-native-self-close','result-refusal-native-parent-close','result-refusal-native-ou-size-api','result-refusal-native-pu-size-api','result-refusal-native-ou-size-len','result-refusal-native-pu-size-len','result-refusal-native-ou-read-api','result-refusal-native-pu-read-api','result-refusal-native-ou-read-len','result-refusal-native-pu-read-len','result-refusal-native-oe-read-api','result-refusal-native-pe-read-api','result-refusal-native-oe-read-len','result-refusal-native-pe-read-len','result-refusal-native-ou-meta-len','result-refusal-native-pu-meta-len','result-refusal-native-ou-sid-range','result-refusal-native-pu-sid-range','result-refusal-native-ou-sid-valid','result-refusal-native-pu-sid-valid','result-refusal-native-ou-sid-size','result-refusal-native-pu-sid-size','result-refusal-native-own-token-open','result-refusal-native-par-token-open','result-refusal-native-sid-not-equal','result-refusal-native-own-elevated','result-refusal-native-par-elevated','result-refusal-native-own-token-close','result-refusal-native-par-token-close','result-refusal-native-other','result-refusal-streams')){$phase='admission'}
  Write-Output ('HUB_REGISTRY_PREREQ_ACTUAL_REFUSED phase='+$phase)
  if(-not $released -and $phase -cne 'admission'){Park}
  exit 1
}
