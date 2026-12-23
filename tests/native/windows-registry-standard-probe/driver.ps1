param([string]$ConfigPath,[string]$ConfigHash,[string]$ExpectedSid)
$ErrorActionPreference='Stop'
$phase='config'
try{
  $phase='config-args'
  if($ConfigHash -cnotmatch '^[a-f0-9]{64}$' -or $ExpectedSid -cnotmatch '^S-1-5-21-[0-9-]+$'){throw 'Config'}
  $phase='config-file'
  $file=Get-Item -LiteralPath $ConfigPath -Force
  if($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.Length -lt 2 -or $file.Length -gt 4096){throw 'Config'}
  $phase='config-hash'
  if((Get-FileHash -LiteralPath $ConfigPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $ConfigHash){throw 'Config'}
  $phase='config-parse'
  $config=Get-Content -LiteralPath $ConfigPath -Raw|ConvertFrom-Json
  $phase='config-fields'
  if($config.run -cnotmatch '^[1-9][0-9]{0,20}$' -or $config.commit -cnotmatch '^[a-f0-9]{40}$' -or $config.tree -cnotmatch '^[a-f0-9]{40}$' -or
     $config.pinsHash -cnotmatch '^[a-f0-9]{64}$' -or $config.tokenHash -cnotmatch '^[a-f0-9]{64}$' -or $config.sentinelHash -cnotmatch '^[a-f0-9]{64}$' -or $config.prereqHash -cnotmatch '^[a-f0-9]{64}$'){throw 'Config'}
  $phase='config-inputs'
  $stage=$file.DirectoryName
  foreach($pair in @(@('RegistryProofPins.cs','pinsHash'),@('TargetToken.cs','tokenHash'),@('sentinel.txt','sentinelHash'),@('RegistryAncestorPrereq.cs','prereqHash'))){
    $item=Get-Item -LiteralPath (Join-Path $stage $pair[0]) -Force
    if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
      (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash.ToLowerInvariant() -cne $config.($pair[1])){throw 'Config'}
  }
  $phase='token'
  $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
  if($identity.User.Value -cne $ExpectedSid -or ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Token'}
  if($PSVersionTable.PSVersion.Major -lt 7 -or -not [Environment]::UserInteractive){throw 'Token'}
  $phase='go'
  if([Console]::ReadLine() -cne 'GO_HUB_REGISTRY_ANCESTOR_PROBE_V1'){throw 'Parent admission'}
  $phase='profile'
  $local=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
  $profileHome=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
  $roaming=[Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)
  if(-not $profileHome -or $local -ine (Join-Path $profileHome 'AppData/Local') -or $roaming -ine (Join-Path $profileHome 'AppData/Roaming')){throw 'Profile'}
  $env:USERPROFILE=$profileHome;$env:LOCALAPPDATA=$local;$env:APPDATA=$roaming
  $env:TEMP=Join-Path $local 'Temp';$env:TMP=$env:TEMP
  [IO.Directory]::CreateDirectory($env:TEMP)|Out-Null
  $phase='pins-compile'
  Add-Type -LiteralPath (Join-Path $stage 'RegistryProofPins.cs')
  $phase='token-compile'
  Add-Type -LiteralPath (Join-Path $stage 'TargetToken.cs')
  $current=[Diagnostics.Process]::GetCurrentProcess()
  $actual=[HubHostedTargetToken]::Observe($current)
  $current.Dispose()
  if($actual.token.userSid -cne $ExpectedSid -or $actual.token.isElevated -or $actual.token.hasAdministratorsSid -or
     $actual.token.elevationType -ne 1 -or $actual.token.integrityRid -ne 8192 -or $actual.image -ine $config.pwsh){throw 'Token'}
  $phase='sentinel'
  $p=Join-Path $stage 'sentinel.txt';$item=Get-Item -LiteralPath $p -Force
  $wanted='HUB-STANDARD-USER-INERT-SENTINEL-V1'
  if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -ne $wanted.Length){throw 'Sentinel'}
  $fd=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  try{
    $b=New-Object byte[] ($wanted.Length+1);$n=0
    while($n -lt $b.Length){$got=$fd.Read($b,$n,$b.Length-$n);if($got -eq 0){break};$n+=$got}
    if($n -ne $wanted.Length -or [Text.Encoding]::ASCII.GetString($b,0,$n) -cne $wanted){throw 'Sentinel'}
  }finally{$fd.Dispose()}
  if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant() -cne $config.sentinelHash){throw 'Sentinel'}
  $phase='registry-compile'
  Add-Type -LiteralPath (Join-Path $stage 'RegistryAncestorPrereq.cs')
  [RegistryAncestorPrereq]::SelfTest()
  $phase='registry-probe'
  $observedCategory=[RegistryAncestorPrereq]::Probe()
  if($observedCategory -cne 'present'){
    if($observedCategory -cin @('hkcu-open-missing','hkcu-open-denied','hkcu-open-other','ancestor1-open-missing','ancestor1-open-denied','ancestor1-open-other','ancestor1-link-present','ancestor1-link-denied','ancestor1-link-other','ancestor2-open-missing','ancestor2-open-denied','ancestor2-open-other','ancestor2-link-present','ancestor2-link-denied','ancestor2-link-other','ancestor3-open-missing','ancestor3-open-denied','ancestor3-open-other','ancestor3-link-present','ancestor3-link-denied','ancestor3-link-other','ancestor4-open-missing','ancestor4-open-denied','ancestor4-open-other','ancestor4-link-present','ancestor4-link-denied','ancestor4-link-other','ancestor5-open-missing','ancestor5-open-denied','ancestor5-open-other','ancestor5-link-present','ancestor5-link-denied','ancestor5-link-other','close','transport','repeat')){$phase='registry-'+$observedCategory}
    throw 'Read-only prerequisite'
  }
  Write-Output 'HUB_REGISTRY_ANCESTOR_PROBE_PASS noApp=true registryReadOnly=true registryMutation=false'
  exit 0
}catch{
  if($phase -cnotin @('config','config-args','config-file','config-hash','config-parse','config-fields','config-inputs','token','go','profile','pins-compile','token-compile','sentinel','registry-compile','registry-probe','registry-hkcu-open-missing','registry-hkcu-open-denied','registry-hkcu-open-other','registry-ancestor1-open-missing','registry-ancestor1-open-denied','registry-ancestor1-open-other','registry-ancestor1-link-present','registry-ancestor1-link-denied','registry-ancestor1-link-other','registry-ancestor2-open-missing','registry-ancestor2-open-denied','registry-ancestor2-open-other','registry-ancestor2-link-present','registry-ancestor2-link-denied','registry-ancestor2-link-other','registry-ancestor3-open-missing','registry-ancestor3-open-denied','registry-ancestor3-open-other','registry-ancestor3-link-present','registry-ancestor3-link-denied','registry-ancestor3-link-other','registry-ancestor4-open-missing','registry-ancestor4-open-denied','registry-ancestor4-open-other','registry-ancestor4-link-present','registry-ancestor4-link-denied','registry-ancestor4-link-other','registry-ancestor5-open-missing','registry-ancestor5-open-denied','registry-ancestor5-open-other','registry-ancestor5-link-present','registry-ancestor5-link-denied','registry-ancestor5-link-other','registry-close','registry-transport','registry-repeat')){$phase='config'}
  Write-Output ('HUB_REGISTRY_ANCESTOR_PROBE_REFUSED phase='+$phase)
  exit 1
}
