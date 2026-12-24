param([string]$ConfigPath,[string]$ConfigHash,[string]$ExpectedSid)
$ErrorActionPreference='Stop'
$phase='admission';$pin=$null;$pinAttempt=$false;$releaseAttempt=$false;$fixture=$null;$witness=$null;$fixtureAttempt=$false;$witnessAttempt=$false;$fixtureClosed=$false;$witnessClosed=$false;$pendingRead=$null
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
  $expectedKeys=@('run','commit','tree','pwsh','profile','nonce','files')
  if(@($cfg.PSObject.Properties).Count -ne $expectedKeys.Count -or @($cfg.PSObject.Properties.Name|Where-Object {$_ -cnotin $expectedKeys}).Count -ne 0){throw 'Config keys'}
  if($cfg.run -cnotmatch '^[1-9][0-9]{0,20}$' -or $cfg.commit -cnotmatch '^[a-f0-9]{40}$' -or $cfg.tree -cnotmatch '^[a-f0-9]{40}$'){throw 'Config'}
  if($cfg.nonce -isnot [string] -or $cfg.nonce -cnotmatch '^[a-f0-9]{32}$'){throw 'Config'}
  $names=[string[]]@('fs-fixture.exe','fs-witness.exe','driver.ps1','FsCustody.cs','TargetToken.cs','sentinel.txt','config.json')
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
  if($PSVersionTable.PSVersion.Major -lt 7 -or -not [Environment]::UserInteractive -or [Console]::ReadLine() -cne 'GO_HUB_FS_DRIVER_V1'){throw 'Admission'}
  $local=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
  $profileHome=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
  $roaming=[Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)
  if(-not $profileHome -or -not (Same $profileHome $cfg.profile) -or -not (Same $local (Join-Path $profileHome 'AppData/Local')) -or -not (Same $roaming (Join-Path $profileHome 'AppData/Roaming'))){throw 'Profile'}
  $env:USERPROFILE=$profileHome;$env:LOCALAPPDATA=$local;$env:APPDATA=$roaming
  $env:TEMP=Join-Path $local 'Temp';$env:TMP=$env:TEMP
  [IO.Directory]::CreateDirectory($env:TEMP)|Out-Null
  $heldCustody=HeldSource (Join-Path $stage 'FsCustody.cs') $cfg.files.'FsCustody.cs'.hash '898b7b561ec799b3162b0ac16b3b11ba5148a3ba'
  $heldToken=HeldSource (Join-Path $stage 'TargetToken.cs') $cfg.files.'TargetToken.cs'.hash 'd6c0664988e18ac96849bcdf5cac09a94a452c8b'
  Add-Type -TypeDefinition $heldCustody.Text
  Add-Type -TypeDefinition $heldToken.Text
  [FsFixturePipe]::SelfTest()
  $current=[Diagnostics.Process]::GetCurrentProcess()
  $actual=[HubHostedTargetToken]::Observe($current);$current.Dispose()
  if($actual.token.userSid -cne $ExpectedSid -or $actual.token.isElevated -or $actual.token.hasAdministratorsSid -or
     $actual.token.elevationType -ne 1 -or $actual.token.integrityRid -ne 8192 -or -not (Same $actual.image $cfg.pwsh)){throw 'Token'}
  $pinAttempt=$true;$pin=[FsFixturePins]::Admit($stage,$names,$sizes.ToArray(),$hashes.ToArray());$pin.AdmitProfile($profileHome)
  $phase='native';$whole=[Diagnostics.Stopwatch]::StartNew()
  function StartKnown([string]$kind,[string]$exe,[string[]]$av){
    $pin.Recheck()
    if($whole.Elapsed.TotalSeconds -ge 90){throw 'Driver budget'}
    $start=[Diagnostics.ProcessStartInfo]::new();$start.FileName=Join-Path $stage $exe;$start.WorkingDirectory=$stage
    $start.UseShellExecute=$false;$start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true;$start.RedirectStandardInput=$true
    foreach($arg in $av){$start.ArgumentList.Add($arg)}
    if($kind -ceq 'fixture'){
      if($script:fixtureAttempt){throw 'Repeated fixture'}
      $script:fixtureAttempt=$true;$script:fixture=[Diagnostics.Process]::Start($start);$proc=$script:fixture
    }elseif($kind -ceq 'witness'){
      if($script:witnessAttempt -and -not $script:witnessClosed){throw 'Live witness'}
      $script:witnessClosed=$false;$script:witnessAttempt=$true
      $script:witness=[Diagnostics.Process]::Start($start);$proc=$script:witness
    }else{throw 'Kind'}
    if($null -eq $proc){throw 'Launch'}
    $childToken=[HubHostedTargetToken]::Observe($proc)
    if($childToken.token.userSid -cne $ExpectedSid -or $childToken.token.isElevated -or $childToken.token.hasAdministratorsSid -or
       $childToken.token.elevationType -ne 1 -or $childToken.token.integrityRid -ne 8192 -or
       -not (Same $childToken.image $start.FileName) -or $proc.HasExited){throw 'Child token'}
    $pin.Recheck()
    return $proc
  }
  function SendBytes($proc,[byte[]]$bytes){
    if($proc.HasExited -or $whole.Elapsed.TotalSeconds -ge 90){throw 'Child input'}
    $proc.StandardInput.BaseStream.Write($bytes,0,$bytes.Length);$proc.StandardInput.BaseStream.Flush()
  }
  function ReadFrame($proc,[byte]$phaseByte){
    $bytes=[byte[]]::new(73);$done=0;$clock=[Diagnostics.Stopwatch]::StartNew()
    while($done -lt $bytes.Length){
      $ms=[Math]::Min(15000-$clock.Elapsed.TotalMilliseconds,90000-$whole.Elapsed.TotalMilliseconds)
      if($ms -le 0){throw 'Frame budget'}
      $script:pendingRead=$proc.StandardOutput.BaseStream.ReadAsync($bytes,$done,$bytes.Length-$done)
      if(-not $script:pendingRead.Wait([int][Math]::Ceiling($ms))){throw 'Frame timeout'}
      $got=$script:pendingRead.GetAwaiter().GetResult();$script:pendingRead=$null
      if($got -le 0 -or $got -gt $bytes.Length-$done){throw 'Frame EOF'}
      $done+=$got
    }
    if($bytes[0] -ne $phaseByte -or $clock.Elapsed.TotalSeconds -ge 15 -or $whole.Elapsed.TotalSeconds -ge 90 -or $proc.HasExited){throw 'Frame'}
    return ,$bytes
  }
  function FinishKnown($proc,$out,$err,[string]$expected,[string]$kind){
    $clock=[Diagnostics.Stopwatch]::StartNew()
    while($clock.Elapsed.TotalSeconds -lt 15 -and $whole.Elapsed.TotalSeconds -lt 90 -and
       (-not $proc.HasExited -or -not $out.IsComplete -or -not $err.IsComplete)){Start-Sleep -Milliseconds 25}
    if($clock.Elapsed.TotalSeconds -ge 15 -or $whole.Elapsed.TotalSeconds -ge 90 -or -not $proc.HasExited -or -not $out.IsComplete -or -not $err.IsComplete){throw 'Closure'}
    $proc.WaitForExit();$o=$out.Result();$e=$err.Result()
    if($proc.ExitCode -ne 0 -or $o -cne $expected -or $e -cne 'empty'){throw 'Unknown terminal'}
    $pin.Recheck();$proc.Dispose()
    if($kind -ceq 'fixture'){$script:fixtureClosed=$true;$script:fixture=$null}
    elseif($kind -ceq 'witness'){$script:witnessClosed=$true;$script:witness=$null}
    else{throw 'Kind'}
  }
  $arguments=[string[]]@($profileHome,$ExpectedSid,[string]$cfg.nonce,[string]$cfg.run)
  $fixture=StartKnown 'fixture' 'fs-fixture.exe' $arguments
  $fixtureErr=[FsFixturePipe]::new($fixture.StandardError.BaseStream)
  $fixtureId=[string]$fixture.Id
  SendBytes $fixture ([byte[]]@(71))
  $first=ReadFrame $fixture 72  # H, then three full 24-byte identity projections
  function Witness([byte[]]$frame,[string]$mode){
    $w=StartKnown 'witness' 'fs-witness.exe' ([string[]]($arguments+@($fixtureId,$mode)))
    $out=[FsFixturePipe]::new($w.StandardOutput.BaseStream);$err=[FsFixturePipe]::new($w.StandardError.BaseStream)
    SendBytes $w ([byte[]](@(71)+$frame));$w.StandardInput.Close()
    FinishKnown $w $out $err 'V' 'witness'
  }
  Witness $first 'H'
  SendBytes $fixture ([byte[]]@(65))
  $second=ReadFrame $fixture 87 # W, same IDs, earlier reader normal close acknowledged by child
  for($i=1;$i -lt $first.Length;$i++){if($first[$i] -ne $second[$i]){throw 'Identity drift'}}
  Witness $second 'W'
  SendBytes $fixture ([byte[]]@(66));$fixture.StandardInput.Close()
  $fixtureOut=[FsFixturePipe]::new($fixture.StandardOutput.BaseStream)
  FinishKnown $fixture $fixtureOut $fixtureErr 'D' 'fixture'
  if(-not $fixtureClosed -or -not $witnessClosed -or $pendingRead){throw 'Custody'}
  $releaseAttempt=$true;$pin.Release();$pin=$null;$pinAttempt=$false;$releaseAttempt=$false
  [Console]::Write('driver-fs-exact');exit 0
}catch{
  if(($fixtureAttempt -and -not $fixtureClosed) -or ($witnessAttempt -and -not $witnessClosed) -or
     $null -ne $fixture -or $null -ne $witness -or $pendingRead -or ($pinAttempt -and $null -eq $pin) -or $releaseAttempt){Park}
  if($null -ne $pin){$releaseAttempt=$true;try{$pin.Release()}catch{Park}}
  [Console]::Write('driver-refused');exit 1
}
