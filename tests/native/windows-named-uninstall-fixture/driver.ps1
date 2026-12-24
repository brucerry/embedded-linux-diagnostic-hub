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
  $expectedKeys=@('run','commit','tree','pwsh','profile','nonce','deadline','files')
  if(@($cfg.PSObject.Properties).Count -ne $expectedKeys.Count -or @($cfg.PSObject.Properties.Name|Where-Object {$_ -cnotin $expectedKeys}).Count -ne 0){throw 'Config keys'}
  if($cfg.run -cnotmatch '^[1-9][0-9]{0,20}$' -or $cfg.commit -cnotmatch '^[a-f0-9]{40}$' -or $cfg.tree -cnotmatch '^[a-f0-9]{40}$'){throw 'Config'}
  if($cfg.nonce -isnot [string] -or $cfg.nonce -cnotmatch '^[a-f0-9]{32}$' -or
     ($cfg.deadline -isnot [long] -and $cfg.deadline -isnot [int]) -or $cfg.deadline -le 0){throw 'Config'}
  $names=[string[]]@('named-rollback.exe','named-witness.exe','driver.ps1','KtmCustody.cs','TargetToken.cs','sentinel.txt','config.json')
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
  if($PSVersionTable.PSVersion.Major -lt 7 -or -not [Environment]::UserInteractive -or -not [Console]::IsInputRedirected){throw 'Admission'}
  $go=[Text.Encoding]::ASCII.GetBytes('GO_HUB_NAMED_UNINSTALL_DRIVER_V1 '+[string]$cfg.nonce+"`n")
  $stdin=[Console]::OpenStandardInput()
  foreach($b in $go){if($stdin.ReadByte() -ne $b){throw 'Admission'}}
  if($stdin.ReadByte() -ne -1){throw 'Admission'}
  $local=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
  $profileHome=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
  $roaming=[Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)
  if(-not $profileHome -or -not (Same $profileHome $cfg.profile) -or -not (Same $local (Join-Path $profileHome 'AppData/Local')) -or -not (Same $roaming (Join-Path $profileHome 'AppData/Roaming'))){throw 'Profile'}
  $env:USERPROFILE=$profileHome;$env:LOCALAPPDATA=$local;$env:APPDATA=$roaming
  $env:TEMP=Join-Path $local 'Temp';$env:TMP=$env:TEMP
  [IO.Directory]::CreateDirectory($env:TEMP)|Out-Null
  $heldCustody=HeldSource (Join-Path $stage 'KtmCustody.cs') $cfg.files.'KtmCustody.cs'.hash '9201349a801bd615efead44240b471da41a1a71d'
  $heldToken=HeldSource (Join-Path $stage 'TargetToken.cs') $cfg.files.'TargetToken.cs'.hash 'd6c0664988e18ac96849bcdf5cac09a94a452c8b'
  Add-Type -TypeDefinition $heldCustody.Text
  Add-Type -TypeDefinition $heldToken.Text
  [KtmFixturePipe]::SelfTest()
  $current=[Diagnostics.Process]::GetCurrentProcess()
  $actual=[HubHostedTargetToken]::Observe($current);$current.Dispose()
  if($actual.token.userSid -cne $ExpectedSid -or $actual.token.isElevated -or $actual.token.hasAdministratorsSid -or
     $actual.token.elevationType -ne 1 -or $actual.token.integrityRid -ne 8192 -or -not (Same $actual.image $cfg.pwsh)){throw 'Token'}
  $pinAttempt=$true;$pin=[KtmFixturePins]::Admit($stage,$names,$sizes.ToArray(),$hashes.ToArray());$pin.AdmitProfile($profileHome)
  $phase='native';$now=[KtmFixtureClock]::Now();$wholeDeadline=[uint64]$cfg.deadline
  if($wholeDeadline -le $now){throw 'Driver budget'}
  $localLimit=$now+[uint64]90000;if($localLimit -lt $wholeDeadline){$wholeDeadline=$localLimit}
  function InvokeKnown([string]$mode,[string]$exe){
    $pin.Recheck()
    $now=[KtmFixtureClock]::Now();if($now -ge $wholeDeadline){throw 'Driver budget'}
    $deadline=$now+[uint64]15000;if($deadline -gt $wholeDeadline){$deadline=$wholeDeadline}
    $start=[Diagnostics.ProcessStartInfo]::new();$start.FileName=Join-Path $stage $exe;$start.WorkingDirectory=$stage
    $start.UseShellExecute=$false;$start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true;$start.RedirectStandardInput=$true
    $start.StandardInputEncoding=[Text.UTF8Encoding]::new($false,$true)
    foreach($arg in @([string]$PID,$ExpectedSid,[string]$cfg.pwsh,$profileHome,$mode,[string]$cfg.nonce,$deadline.ToString([Globalization.CultureInfo]::InvariantCulture))){$start.ArgumentList.Add($arg)}
    if([KtmFixtureClock]::Now() -ge $deadline){throw 'Child deadline'}
    $script:nativeClosed=$false # uncertain launch attempt is retained/parked
    $script:live=[Diagnostics.Process]::Start($start)
    if($null -eq $script:live){throw 'Launch'}
    $out=[KtmFixturePipe]::new($script:live.StandardOutput.BaseStream);$err=[KtmFixturePipe]::new($script:live.StandardError.BaseStream)
    $childToken=[HubHostedTargetToken]::Observe($script:live)
    if($childToken.token.userSid -cne $ExpectedSid -or $childToken.token.isElevated -or $childToken.token.hasAdministratorsSid -or
       $childToken.token.elevationType -ne 1 -or $childToken.token.integrityRid -ne 8192 -or -not (Same $childToken.image $start.FileName) -or $script:live.HasExited){throw 'Child token'}
    $pin.Recheck()
    if([KtmFixtureClock]::Now() -ge $deadline){throw 'Child deadline'}
    $go=[Text.Encoding]::ASCII.GetBytes('GO_HUB_NAMED_UNINSTALL_V1 '+[string]$cfg.nonce+"`n")
    $stdin=$script:live.StandardInput.BaseStream;$stdin.Write($go,0,$go.Length);$stdin.Flush();$script:live.StandardInput.Close()
    while([KtmFixtureClock]::Now() -lt $deadline -and
       (-not $script:live.HasExited -or -not $out.IsComplete -or -not $err.IsComplete)){Start-Sleep -Milliseconds 25}
    if([KtmFixtureClock]::Now() -ge $deadline -or -not $script:live.HasExited -or -not $out.IsComplete -or -not $err.IsComplete){throw 'Closure'}
    $script:live.WaitForExit()
    $o=$out.Result();$e=$err.Result();$code=$script:live.ExitCode
    if(-not [KtmFixturePipe]::NormalEof($o) -or -not [KtmFixturePipe]::NormalEof($e) -or [KtmFixtureClock]::Now() -ge $deadline){throw 'EOF'}
    $knownPositive=($mode -ceq 'before' -and $o -ceq 'before-named-absent') -or
      ($mode -ceq 'rollback' -and $o -ceq 'rollback-named-empty-absent') -or
      ($mode -ceq 'after' -and $o -ceq 'after-named-absent')
    $knownNegative=($mode -ceq 'before' -and $o -ceq 'before-present') -or
      ($mode -ceq 'rollback' -and $o -cin @('rollback-present','rollback-refused')) -or
      ($mode -ceq 'after' -and $o -ceq 'after-present')
    if($e -cne 'empty' -or -not (($code -eq 0 -and $knownPositive) -or ($code -eq 1 -and $knownNegative))){throw 'Unknown terminal'}
    $pin.Recheck();if([KtmFixtureClock]::Now() -ge $deadline){throw 'Child deadline'}
    $script:live.Dispose();$script:live=$null;$script:nativeClosed=$true
    if([KtmFixtureClock]::Now() -ge $deadline -or $code -ne 0){throw 'Native refusal'}
    return $o
  }
  if((InvokeKnown 'before' 'named-witness.exe') -cne 'before-named-absent'){throw 'Before'}
  if((InvokeKnown 'rollback' 'named-rollback.exe') -cne 'rollback-named-empty-absent'){throw 'Rollback'}
  if((InvokeKnown 'after' 'named-witness.exe') -cne 'after-named-absent'){throw 'After'}
  $releaseAttempt=$true;$pin.Release();$pin=$null;$pinAttempt=$false;$releaseAttempt=$false
  if([KtmFixtureClock]::Now() -ge $wholeDeadline){throw 'Driver budget'}
  [Console]::Write('driver-named-empty-rollback');exit 0
}catch{
  if(-not $nativeClosed -or $null -ne $live -or ($pinAttempt -and $null -eq $pin) -or $releaseAttempt){Park}
  if($null -ne $pin){$releaseAttempt=$true;try{$pin.Release()}catch{Park}}
  [Console]::Write('driver-refused');exit 1
}
