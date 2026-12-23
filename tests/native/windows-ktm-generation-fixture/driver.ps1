param([string]$ConfigPath,[string]$ConfigHash,[string]$ExpectedSid)
$ErrorActionPreference='Stop'
$phase='admission';$pin=$null;$pinAttempt=$false;$releaseAttempt=$false;$live=$null;$nativeClosed=$true
function Park {while($true){Start-Sleep -Seconds 10}}
function Hash([string]$p){return (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}
function HeldSource([string]$path,[string]$expectedSha,[string]$expectedBlob){
  $item=Get-Item -LiteralPath $path -Force
  if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -lt 1 -or $item.Length -gt 65536){throw 'Held source'}
  $stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  try{
    if($stream.Length -ne $item.Length){throw 'Held size'}
    $mem=[IO.MemoryStream]::new()
    try{$stream.CopyTo($mem);$data=$mem.ToArray()}finally{$mem.Dispose()}
    if($data.Length -ne $item.Length -or $stream.Length -ne $item.Length){throw 'Held read'}
    $sha=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($data)).ToLowerInvariant()
    if($expectedSha -and $sha -cne $expectedSha){throw 'Held hash'}
    if($expectedBlob){
      $prefix=[Text.Encoding]::ASCII.GetBytes("blob "+$data.Length+[char]0)
      $blob=[Convert]::ToHexString([Security.Cryptography.SHA1]::HashData([byte[]]($prefix+$data))).ToLowerInvariant()
      if($blob -cne $expectedBlob){throw 'Held blob'}
    }
    return [pscustomobject]@{Text=[Text.UTF8Encoding]::new($false,$true).GetString($data);Hash=$sha;Size=$data.Length}
  }finally{$stream.Dispose()}
}
function Same([string]$a,[string]$b){return [string]::Equals($a,$b,[StringComparison]::OrdinalIgnoreCase)}
try{
  if($ConfigHash -cnotmatch '^[a-f0-9]{64}$' -or $ExpectedSid -cnotmatch '^S-1-5-21-[0-9-]+$'){throw 'Config'}
  $file=Get-Item -LiteralPath $ConfigPath -Force
  if($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.Length -lt 2 -or $file.Length -gt 8192 -or (Hash $ConfigPath) -cne $ConfigHash){throw 'Config'}
  $cfg=Get-Content -LiteralPath $ConfigPath -Raw|ConvertFrom-Json
  $stage=$file.DirectoryName
  $expectedKeys=@('run','commit','tree','pwsh','profile','nonce','install','seed','a','b','files')
  if(@($cfg.PSObject.Properties).Count -ne $expectedKeys.Count -or @($cfg.PSObject.Properties.Name|Where-Object {$_ -cnotin $expectedKeys}).Count -ne 0){throw 'Config keys'}
  if($cfg.run -cnotmatch '^[1-9][0-9]{0,20}$' -or $cfg.commit -cnotmatch '^[a-f0-9]{40}$' -or $cfg.tree -cnotmatch '^[a-f0-9]{40}$'){throw 'Config'}
  $ids=@($cfg.nonce,$cfg.install,$cfg.seed,$cfg.a,$cfg.b)
  if($ids.Count -ne 5 -or @($ids|Where-Object {$_ -cnotmatch '^[a-f0-9]{32}$'}).Count -ne 0 -or @($ids|Select-Object -Unique).Count -ne 5){throw 'Config'}
  $names=[string[]]@('ktm-fixture.exe','ktm-witness.exe','driver.ps1','KtmCustody.cs','TargetToken.cs','sentinel.txt','config.json')
  $sizes=[Collections.Generic.List[long]]::new();$hashes=[Collections.Generic.List[string]]::new()
  if(@($cfg.files.PSObject.Properties).Count -ne 6 -or @($cfg.files.PSObject.Properties.Name|Where-Object {$_ -cnotin $names[0..5]}).Count -ne 0){throw 'File keys'}
  foreach($name in $names){
    $item=Get-Item -LiteralPath (Join-Path $stage $name) -Force
    if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -lt 1 -or $item.Length -gt 1048576){throw 'Input'}
    $entry=$cfg.files.PSObject.Properties[$name]
    $want=if($name -ceq 'config.json'){$ConfigHash}else{$entry.Value.hash}
    $size=if($name -ceq 'config.json'){$file.Length}else{$entry.Value.size}
    if($want -cnotmatch '^[a-f0-9]{64}$' -or $item.Length -ne $size -or (Hash $item.FullName) -cne $want){throw 'Input'}
    $sizes.Add($item.Length);$hashes.Add($want)
  }
  $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
  if($identity.User.Value -cne $ExpectedSid -or ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Token'}
  if($PSVersionTable.PSVersion.Major -lt 7 -or -not [Environment]::UserInteractive -or [Console]::ReadLine() -cne 'GO_HUB_KTM_DRIVER_V1'){throw 'Admission'}
  $local=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
  $profileHome=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
  $roaming=[Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)
  if(-not $profileHome -or -not (Same $profileHome $cfg.profile) -or -not (Same $local (Join-Path $profileHome 'AppData/Local')) -or -not (Same $roaming (Join-Path $profileHome 'AppData/Roaming'))){throw 'Profile'}
  $env:USERPROFILE=$profileHome;$env:LOCALAPPDATA=$local;$env:APPDATA=$roaming
  $env:TEMP=Join-Path $local 'Temp';$env:TMP=$env:TEMP
  [IO.Directory]::CreateDirectory($env:TEMP)|Out-Null
  $heldCustody=HeldSource (Join-Path $stage 'KtmCustody.cs') $cfg.files.'KtmCustody.cs'.hash '9e3e3233feb618517943c24e59d0b05ace5770c0'
  $heldToken=HeldSource (Join-Path $stage 'TargetToken.cs') $cfg.files.'TargetToken.cs'.hash 'd6c0664988e18ac96849bcdf5cac09a94a452c8b'
  Add-Type -TypeDefinition $heldCustody.Text
  Add-Type -TypeDefinition $heldToken.Text
  [KtmFixturePipe]::SelfTest()
  $current=[Diagnostics.Process]::GetCurrentProcess()
  $actual=[HubHostedTargetToken]::Observe($current);$current.Dispose()
  if($actual.token.userSid -cne $ExpectedSid -or $actual.token.isElevated -or $actual.token.hasAdministratorsSid -or
     $actual.token.elevationType -ne 1 -or $actual.token.integrityRid -ne 8192 -or -not (Same $actual.image $cfg.pwsh)){throw 'Token'}
  $pinAttempt=$true;$pin=[KtmFixturePins]::Admit($stage,$names,$sizes.ToArray(),$hashes.ToArray());$pin.AdmitProfile($profileHome)
  $phase='native';$whole=[Diagnostics.Stopwatch]::StartNew()
  function InvokeKnown([string]$mode,[string]$exe){
    $script:nativeClosed=$false
    $pin.Recheck()
    if($whole.Elapsed.TotalSeconds -ge 90){throw 'Driver budget'}
    $start=[Diagnostics.ProcessStartInfo]::new();$start.FileName=Join-Path $stage $exe;$start.WorkingDirectory=$stage
    $start.UseShellExecute=$false;$start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true;$start.RedirectStandardInput=$true
    foreach($arg in (@([string]$PID,$ExpectedSid,[string]$cfg.pwsh,$profileHome,$mode)+$ids)){$start.ArgumentList.Add($arg)}
    $script:live=[Diagnostics.Process]::Start($start)
    if($null -eq $script:live){throw 'Launch'}
    $out=[KtmFixturePipe]::new($script:live.StandardOutput.BaseStream);$err=[KtmFixturePipe]::new($script:live.StandardError.BaseStream)
    $childToken=[HubHostedTargetToken]::Observe($script:live)
    if($childToken.token.userSid -cne $ExpectedSid -or $childToken.token.isElevated -or $childToken.token.hasAdministratorsSid -or
       $childToken.token.elevationType -ne 1 -or $childToken.token.integrityRid -ne 8192 -or -not (Same $childToken.image $start.FileName) -or $script:live.HasExited){throw 'Child token'}
    $pin.Recheck()
    $script:live.StandardInput.WriteLine('GO_HUB_KTM_FIXTURE_V1');$script:live.StandardInput.Close()
    $clock=[Diagnostics.Stopwatch]::StartNew()
    while($clock.Elapsed.TotalSeconds -lt 15 -and $whole.Elapsed.TotalSeconds -lt 90 -and
      (-not $script:live.HasExited -or -not $out.IsComplete -or -not $err.IsComplete)){Start-Sleep -Milliseconds 25}
    if($clock.Elapsed.TotalSeconds -ge 15 -or $whole.Elapsed.TotalSeconds -ge 90 -or -not $script:live.HasExited -or -not $out.IsComplete -or -not $err.IsComplete){throw 'Closure'}
    $script:live.WaitForExit()
    $o=$out.Result();$e=$err.Result();$code=$script:live.ExitCode
    if(-not [KtmFixturePipe]::NormalEof($o) -or -not [KtmFixturePipe]::NormalEof($e)){throw 'EOF'}
    $knownPositive=($mode -ceq 'seed' -and $o -ceq 'seed-committed') -or
      ($mode -ceq 'seed-check' -and $o -ceq 'seed-exact') -or
      ($mode -ceq 'pair' -and [KtmFixturePipe]::IsPair($o)) -or
      ($mode -ceq 'post-check' -and $o -cin @('a-exact','b-exact'))
    $knownNegative=($mode -ceq 'seed' -and $o -ceq 'seed-refused') -or
      ($mode -ceq 'pair' -and $o -cin @('pair-admission-refused','pair-both-committed','pair-no-winner','pair-unqualified')) -or
      ($mode -cin @('seed-check','post-check') -and $o -ceq 'witness-refused')
    if($e -cne 'empty' -or -not (($code -eq 0 -and $knownPositive) -or ($code -eq 1 -and $knownNegative))){throw 'Unknown terminal'}
    $pin.Recheck();$script:live.Dispose();$script:live=$null;$script:nativeClosed=$true
    if($code -ne 0){throw 'Native refusal'}
    return $o
  }
  if((InvokeKnown 'seed' 'ktm-fixture.exe') -cne 'seed-committed'){throw 'Seed'}
  if((InvokeKnown 'seed-check' 'ktm-witness.exe') -cne 'seed-exact'){throw 'Seed witness'}
  $pair=InvokeKnown 'pair' 'ktm-fixture.exe'
  if(-not [KtmFixturePipe]::IsPair($pair)){throw 'Pair'}
  $witness=InvokeKnown 'post-check' 'ktm-witness.exe'
  if($witness -cne ($pair.Substring(0,1)+'-exact')){throw 'Postimage'}
  $releaseAttempt=$true;$pin.Release();$pin=$null;$pinAttempt=$false;$releaseAttempt=$false
  [Console]::Write('driver-'+$pair);exit 0
}catch{
  if(-not $nativeClosed -or $null -ne $live -or ($pinAttempt -and $null -eq $pin) -or $releaseAttempt){Park}
  if($null -ne $pin){$releaseAttempt=$true;try{$pin.Release()}catch{Park}}
  [Console]::Write('driver-refused');exit 1
}
